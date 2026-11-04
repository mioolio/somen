import { randomUUID } from 'node:crypto';
import { requireBinding } from './binding-proof.mjs';
import { agentBundle, versionDefinition } from './agent-sources.mjs';
import { createImageSender } from './image-send-operation.mjs';
import { waitForNativeIdle } from './native-idle.mjs';
import { retainNativeOwner } from './resident-owner.mjs';
import { createTargetLifetime } from './target-lifetime.mjs';

const residentOwners = new Set();

/**
 * Boundary: one selected PID, one validated account and at most one recipient per runtime.
 * Attached scripts stay resident until the selected Weixin process exits.
 * Queue counters cannot prove that all native callback/vtable references are gone.
 * Unknown submission outcomes block further sends and are never automatically retried.
 */
export async function openNativeSession({ binding: requested, onEvent = () => {}, allowValidation = false }) {
  const binding = await requireBinding(requested, { allowValidation });
  const definition = await versionDefinition(binding.version);
  const allowed = kind => definition.nativeValidation?.[kind] === true
    || (allowValidation === true && definition.staticAbiVerified?.[kind] === true);
  if (allowValidation) onEvent({ type: 'native.validation-mode', version: binding.version,
    contacts: allowed('contacts'), text: allowed('text'), image: allowed('image') });
  const frida = await import('frida');
  const device = await frida.getLocalDevice();
  const session = await device.attach(binding.pid);
  const owner = retainNativeOwner(residentOwners, session);
  const targetLifetime = createTargetLifetime();
  try {
  let detached = false, blocked = false, quiesced = false, recipient = null, contactsSnapshot;
  const generation = randomUUID();
  const scripts = new Map();
  const stickerIds = new Map(), stickerKeys = new Map();
  const sendingCapabilities = () => ({ text: Boolean(recipient) && allowed('text'), image: Boolean(recipient) && allowed('image'),
    sticker: Boolean(recipient) && allowed('sticker'), emojiSearch: false, emojiAdd: false });
  session.detached.connect((reason, crash) => {
    targetLifetime.observeDetached(String(reason));
    detached = true; blocked = true;
    onEvent({ type: 'native.detached', reason: String(reason), crashed: Boolean(crash) });
  });
  async function load(kind) {
    if (scripts.has(kind)) return scripts.get(kind);
    if (detached) throw new Error('工作微信已断开。');
    const bundle = await agentBundle(kind, binding.version);
    const script = await session.createScript(bundle.source, { name: `somen-${kind}` });
    owner.scripts.add(script);
    script.message.connect(message => {
      if (message.type === 'error') {
        blocked = true;
        const location = bundle.locations.find(file => message.lineNumber >= file.firstLine && message.lineNumber <= file.lastLine);
        onEvent({ type: 'native.agent-error', agent: location?.file || kind, version: binding.version,
          lineNumber: location ? message.lineNumber - location.firstLine + 1 : message.lineNumber, columnNumber: message.columnNumber });
      } else if (message.type === 'send' && ['native.sticker-phase', 'native.sticker-error'].includes(message.payload?.type)) {
        const event = message.payload;
        if (event.type === 'native.sticker-error') blocked = true;
        const location = bundle.locations.find(file => event.lineNumber >= file.firstLine && event.lineNumber <= file.lastLine);
        onEvent({ type: event.type, phase: event.phase, code: event.code, agent: location?.file || 'send-sticker.js', version: binding.version,
          lineNumber: location ? event.lineNumber - location.firstLine + 1 : event.lineNumber, columnNumber: event.columnNumber });
      }
    });
    scripts.set(kind, script);
    await script.load();
    return script;
  }
  async function requireLive() {
    if (detached || blocked) throw Object.assign(new Error('原生运行已停止，需重新选择工作微信。'), { code: 'NATIVE_RUNTIME_BLOCKED' });
    const current = await (await load('contacts')).exports.account();
    if (current.pid !== binding.pid || current.self !== binding.accountId || current.generation !== generation || !current.accountVerified) {
      blocked = true;
      throw Object.assign(new Error('工作微信账号已变化。'), { code: 'WORK_ACCOUNT_CHANGED' });
    }
    return current;
  }
  const waitIdle = () => waitForNativeIdle(scripts);
  let read;
  try {
    read = await load('contacts');
    const ready = await read.exports.prepare({ pid: binding.pid, generation, dllSha256: binding.dllSha256 });
    if (ready.self !== binding.accountId || ready.generation !== generation || !ready.accountVerified) {
      throw Object.assign(new Error('当前账号与所选工作微信不一致。'), { code: 'WORK_ACCOUNT_CHANGED' });
    }
    // Recheck the process creation time after attach, closing the PID reuse gap.
    await requireBinding(binding, { allowValidation });
  } catch (error) {
    blocked = true;
    // Even a failed initialization can have registered native function objects.
    // The observed post-unload crash forbids using task counters as teardown proof.
    error.safeToExit = false;
    onEvent({ type: 'native.initialization-retained' });
    throw error;
  }
  onEvent({ type: 'native.ready', version: binding.version });
  async function send(method, input, { idleChecked = false } = {}) {
    const kind = { sendText: 'text', sendImage: 'image', sendSticker: 'sticker' }[method];
    if (!allowed(kind)) throw Object.assign(new Error('当前版本此发送能力尚未验证。'), { code: 'NATIVE_SEND_UNVERIFIED' });
    await requireLive();
    if (!recipient) throw Object.assign(new Error('尚未绑定测试联系人。'), { code: 'TEST_TARGET_REQUIRED' });
    if (!idleChecked && !await waitIdle()) throw Object.assign(new Error('微信仍在处理上一项操作。'), { code: 'NATIVE_BUSY' });
    onEvent({ type: 'native.send-start', kind, requestId: input.requestId });
    const result = await scripts.get('send').exports[method]({ ...input, to: recipient.id });
    if (result.status === 'unknown') blocked = true;
    onEvent({ type: 'native.send-result', kind, requestId: input.requestId, status: result.status });
    return { ...result, deliveryConfirmed: false };
  }
  const sendPreparedImage = createImageSender({ accountId: binding.accountId, requireLive,
    recipientId: () => recipient?.id, waitIdle,
    prepare: input => scripts.get('send').exports.prepareImage(input),
    // Only this serialized preparation path skips a second host idle poll.
    // send() repeats account/target checks; the agent repeats active-work checks.
    submit: input => send('sendImage', input, { idleChecked: true }),
  });
  return {
    async contacts() {
      await requireLive();
      const result = await read.exports.contacts();
      if (result.pid !== binding.pid || result.self !== binding.accountId || result.generation !== generation
        || !result.cacheSnapshotComplete || !Array.isArray(result.contacts) || result.contacts.length !== result.count || result.count > 4096) {
        blocked = true;
        throw Object.assign(new Error('联系人快照未通过校验。'), { code: 'CONTACT_SNAPSHOT_INVALID' });
      }
      contactsSnapshot = result.contacts.map(row => ({ id: row.username, displayName: row.displayName, nickname: row.nickname, remark: row.remark, alias: row.alias, type: row.type }));
      onEvent({ type: 'native.contacts-read', count: contactsSnapshot.length });
      return { contacts: contactsSnapshot, complete: false, source: 'loaded-contact-cache', scannedAt: new Date().toISOString() };
    },
    async stickers() {
      await requireLive();
      if (definition.capabilities?.stickerCatalog !== true) return { items: [] };
      const result = await read.exports.stickers();
      return { items: result.items.map(({ key, title, kind, groupId, defaultId }) => {
        let id = stickerIds.get(key);
        if (!id) { id = `sticker:${randomUUID()}`; stickerIds.set(key, id); stickerKeys.set(id, key); }
        return { id, title, kind, groupId, ...(defaultId ? { defaultId } : {}) };
      }) };
    },
    async bindTarget(target) {
      await requireLive();
      if (recipient && (recipient.id !== target.id || recipient.displayName !== target.displayName)) throw new Error('本运行只允许绑定一个测试联系人。');
      if (!contactsSnapshot) throw new Error('请先读取联系人。');
      const contact = contactsSnapshot.find(row => row.id === target.id && row.displayName === target.displayName);
      if (!contact || contact.id === binding.accountId || /@chatroom$/.test(contact.id) || /^gh_/.test(contact.id)
        || ['weixin', 'newsapp', 'filehelper'].includes(contact.id)) throw new Error('测试联系人不在当前个人联系人快照中。');
      if (recipient) return { bound: true, capabilities: sendingCapabilities() };
      if (!allowed('text') && !allowed('image') && !allowed('sticker')) throw Object.assign(new Error('当前版本发送适配尚未验证。'), { code: 'NATIVE_SEND_UNVERIFIED' });
      if (!await waitIdle()) throw new Error('微信读取尚未完成。');
      const sender = await load('send');
      const state = await sender.exports.prepare({ pid: binding.pid, generation, self: binding.accountId,
        chatId: contact.id, sessionId: contact.id, displayName: contact.displayName,
        validatedBinarySha256: allowed('text') || allowed('image') || allowed('sticker') ? binding.dllSha256 : null,
        validatedImageBinarySha256: allowed('image') ? binding.dllSha256 : null });
      if (!state.ready || !state.accountVerified || state.self !== binding.accountId || state.chatId !== contact.id) throw new Error('发送联系人绑定校验失败。');
      recipient = { id: contact.id, displayName: contact.displayName };
      onEvent({ type: 'native.target-bound' });
      return { bound: true, capabilities: sendingCapabilities() };
    },
    sendText({ requestId, content }) { return send('sendText', { requestId, text: content }); },
    async sendImage({ requestId, path }) {
      if (!allowed('image')) throw Object.assign(new Error('当前版本图片发送尚未验证。'), { code: 'NATIVE_SEND_UNVERIFIED' });
      return sendPreparedImage({ requestId, path });
    },
    sendSticker({ requestId, emoticonId }) {
      const key = stickerKeys.get(emoticonId);
      if (!key) return Promise.resolve({ status: 'failed', nativeEntryCalled: false, deliveryConfirmed: false, messageType: 47 });
      return send('sendSticker', { requestId, key });
    },
    async status() {
      return { ready: !detached && !blocked && !quiesced, detached, blocked, quiesced, targetBound: Boolean(recipient),
        capabilities: { contacts: allowed('contacts'), ...sendingCapabilities() } };
    },
    async dispose() {
      const proof = targetLifetime.disposalProof();
      if (proof.disposed) return proof;
      // Stop business operations without unloading executable callback memory.
      // This independent worker remains alive until the selected client exits.
      quiesced = true; blocked = true;
      onEvent({ type: 'native.retained-until-client-exit' });
      return { ...proof, quiesced: true };
    },
  };
  } catch (error) {
    // Every failure after attach has potentially created executable native owners.
    error.safeToExit = false;
    throw error;
  }
}
