import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createWorkspaceMonitor } from '../monitor/workspace-monitor.mjs';
import { createNativeRuntime } from '../runtime/native-runtime.mjs';
import { createRuntimeRetirement } from '../runtime/runtime-retirement.mjs';
import { scanWindowsProcesses } from './probe.mjs';
import { normalizeSnapshot } from './normalize-snapshot.mjs';
import { contactKind } from './contact-scope.mjs';
import { createSendJournal } from './send-journal.mjs';
import { stageImageUpload } from './image-upload.mjs';
import { createEmoticonService } from './emoticon-service.mjs';
import { createWorkspacePauses } from './workspace-pauses.mjs';

/**
 * Boundary: selected account, explicitly bound send recipient, and native action lifecycle.
 * Native operations are serialized; saved display data reads independently.
 * Monitoring remains independent and revokes sends
 * after identity loss. A durable request reservation precedes each native send.
 */
export function createWorkspaceService({ scan = async () => normalizeSnapshot(await scanWindowsProcesses()),
  runtimeFactory = createNativeRuntime,
  testContactId = null,
  directory = fileURLToPath(new URL('../../../.local/wechat/', import.meta.url)),
} = {}) {
  let binding = null, runtime = null, contacts = [], target = null, targetKey = null, blocked = false, lastReceipt = null;
  let conversationList, authorizedRecipients = new Map();
  let runtimeCapabilities = {};
  const runtimeScopes = new WeakMap();
  const pauses = createWorkspacePauses();
  let queue = Promise.resolve(), runtimeRevision = 0, disposed = false;
  const journal = createSendJournal({ directory });
  const monitor = createWorkspaceMonitor({ scan, directory, onState: state => { if (!state.canSend) clearTarget(); } });
  const retiredRuntimes = createRuntimeRetirement({ onEvent: (event, scope) => {
    void monitor.recordEvent(event.type, event, scope).catch(() => {});
  } });
  const emoticons = createEmoticonService({ getBinding: () => binding, sendToken: input => send('text', input),
    readStickers: scope => exclusive(async () => {
      if (scope.pid !== binding?.pid || scope.startedAt !== binding?.startedAt || scope.accountId !== binding?.accountId) throw noSend('工作微信已变化。');
      return (await ensureRuntime()).stickers();
    }) });
  const exclusive = operation => { const result = queue.then(operation); queue = result.catch(() => {}); return result; };
  const noSend = (message, code = 'WORKSPACE_NOT_READY') => Object.assign(new Error(message), { code, statusCode: 409, outcome: 'not-sent' });
  function clearTarget() { target = null; targetKey = null; }
  function requireBindingKey(input) {
    const expected = `${binding.pid}:${binding.startedAt}:${binding.accountId}`;
    if (input?.bindingKey !== expected) throw noSend('工作微信已变化，请重新选择会话。', 'WORKSPACE_BINDING_CHANGED');
  }
  function requireSendTarget(input) {
    requireBindingKey(input);
    if (!target || !runtime || input.contactId !== target.id || input.targetKey !== targetKey || !authorizedRecipients.has(target.id)) {
      throw noSend('发送会话已变化，请核对当前收件人。', 'CONTACT_SCOPE');
    }
  }
  function requireActive(state = monitor.getState()) {
    if (disposed) throw noSend('工作会话已停止。', 'WORKSPACE_DISPOSED');
    if (!binding || state.status !== 'active' || !state.canSend) throw noSend(state.reason?.message || '请重新选择工作微信。');
    if (blocked) throw noSend('上次操作结果未确认，发送已暂停。', 'SEND_OUTCOME_UNKNOWN');
  }
  async function active() { requireActive(await monitor.checkNow()); }
  async function ensureRuntime() {
    requireActive();
    if (!runtime) {
      const revision = runtimeRevision;
      const eventScope = monitor.captureEventScope();
      const created = await runtimeFactory({ binding, allowValidation: process.env.SOMEN_WECHAT_VALIDATION === binding.version, onEvent(event) {
        void monitor.recordEvent(event.type, { ...event, ...(typeof event.code === 'number' ? { exitCode: event.code } : {}) }, eventScope).catch(() => {});
        if (revision === runtimeRevision && ['native.worker-error', 'native.worker-exit', 'native.operation-timeout', 'native.detached',
          'native.agent-error', 'native.sticker-error', 'native.action-error', 'native.initialization-retained', 'native.initialization-failed',
          'native.worker-unhandled-error', 'native.worker-unhandled-rejection'].includes(event.type)) blocked = true;
      } });
      runtimeScopes.set(created, eventScope);
      if (disposed || revision !== runtimeRevision) {
        retiredRuntimes.retire(created, eventScope);
        throw noSend('工作会话已停止。', 'WORKSPACE_DISPOSED');
      }
      runtime = created;
    }
    return runtime;
  }
  async function collectContacts() {
    const result = await (await ensureRuntime()).contacts();
    requireActive();
    const rows = result.contacts.map(row => ({ row, kind: contactKind(row, binding.accountId) }));
    contacts = rows.filter(({ kind }) => kind === 'friend').map(({ row }) => row);
    const counts = new Map();
    for (const { row } of rows) counts.set(row.id, (counts.get(row.id) || 0) + 1);
    const manual = result.capabilities?.manualFriendTarget === true;
    const candidates = contacts.filter(row => counts.get(row.id) === 1 && (manual ? row.isFriend === true : row.id === testContactId));
    authorizedRecipients = new Map(candidates.map(row => [row.id, row]));
    conversationList = { accountId: binding.accountId, selfAvatarUrl: result.selfAvatarUrl || '',
      items: rows.map(({ row, kind }) => ({ ...row, kind, isFriend: kind === 'friend', isSendTarget: authorizedRecipients.has(row.id) })),
      complete: result.complete === true };
    const current = target && authorizedRecipients.get(target.id);
    if (current && current.displayName === target.displayName) {
      runtimeCapabilities = { ...runtimeCapabilities, ...result.capabilities };
      target = current;
    } else {
      runtimeCapabilities = result.capabilities || {};
      clearTarget();
    }
    return conversationList;
  }
  function getState() {
    const state = monitor.getState();
    return {
      binding, status: state.status === 'interrupted' ? 'lost' : state.status === 'stopped' ? 'idle' : blocked ? 'error' : state.status,
      reason: state.reason || (blocked ? { code: 'NATIVE_BLOCKED', message: '原生操作已暂停。' } : null), contacts, target, targetKey, lastCheckedAt: state.lastCheckedAt,
      diagnostics: { logStatus: state.logStatus, retainedRuntimeCount: retiredRuntimes.count }, lastReceipt,
      capabilities: { text: Boolean(target && runtime && runtimeCapabilities.text === true && !blocked && state.canSend), image: Boolean(target && runtime && runtimeCapabilities.image === true && !blocked && state.canSend),
        emoticon: Boolean(target && runtime && runtimeCapabilities.text === true && !blocked && state.canSend && emoticons.available(binding?.version)),
        sticker: Boolean(target && runtime && runtimeCapabilities.sticker === true && !blocked && state.canSend),
        emojiSearch: emoticons.available(binding?.version), emojiAdd: Boolean(runtime && runtimeCapabilities.emojiAdd && !blocked && state.canSend),
        contactProfile: Boolean(runtime && runtimeCapabilities.contactProfile && !blocked && state.canSend),
        receivedStickers: Boolean(runtime && runtimeCapabilities.receivedStickers && !blocked && state.canSend),
        momentsRead: Boolean(runtime && runtimeCapabilities.momentsRead && !blocked && state.canSend),
        momentsImage: Boolean(runtime && runtimeCapabilities.momentsImage && !blocked && state.canSend),
        momentsDownload: Boolean(runtime && runtimeCapabilities.momentsDownload && !blocked && state.canSend),
        momentsLike: Boolean(runtime && runtimeCapabilities.momentsLike && !blocked && state.canSend),
        momentsComment: Boolean(runtime && runtimeCapabilities.momentsComment && !blocked && state.canSend) },
    };
  }
  async function send(kind, input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw noSend('发送内容无效。', 'INVALID_SEND');
    // Validate current state before preparation; perform the fresh OS identity
    // check once, immediately before native submission after durable reservation.
    requireActive();
    requireSendTarget(input);
    if (runtimeCapabilities[kind] !== true) throw noSend('当前版本尚未验证此发送能力。', 'CAPABILITY_UNAVAILABLE');
    if (kind === 'text' && (typeof input.content !== 'string' || !input.content.trim() || input.content.includes('\0')
      || !input.content.isWellFormed() || Buffer.byteLength(input.content, 'utf8') > 1024)) throw noSend('文字须为 1–1024 UTF-8 字节。', 'INVALID_TEXT');
    if (kind === 'sticker' && (typeof input.emoticonId !== 'string' || !input.emoticonId)) throw noSend('请选择表情包。', 'INVALID_STICKER');
    let image, reserved;
    try {
      image = kind === 'image' ? await stageImageUpload(input, join(directory, 'media')) : null;
      reserved = await journal.reserve({ requestId: input.requestId, kind,
        scope: { pid: binding.pid, startedAt: binding.startedAt, accountId: binding.accountId, target: input.contactId },
        payload: kind === 'text' ? input.content : kind === 'sticker' ? input.emoticonId : image.digest });
    } catch (error) { error.outcome = 'not-sent'; throw error; }
    if (!reserved.fresh) return { ...reserved.record, status: reserved.record.status, requestId: input.requestId };
    await monitor.recordEvent('send.started', { operation: kind });
    let nativeAttempted = false;
    try {
      await active();
      requireSendTarget(input);
      const request = { requestId: input.requestId, contactId: target.id };
      nativeAttempted = true;
      const receipt = kind === 'text' ? await runtime.sendText({ ...request, content: input.content })
        : kind === 'sticker' ? await runtime.sendSticker({ ...request, emoticonId: input.emoticonId })
          : await runtime.sendImage({ ...request, path: image.path });
      const status = receipt.deliveryConfirmed === true ? 'sent' : ['accepted', 'submitted'].includes(receipt.status) ? 'submitted'
        : receipt.status === 'failed' && receipt.nativeEntryCalled === false ? 'failed' : 'unknown';
      lastReceipt = { requestId: input.requestId, status, localId: receipt.localId, deliveryConfirmed: receipt.deliveryConfirmed === true };
      if (status === 'unknown') blocked = true;
      await journal.finish(input.requestId, lastReceipt);
      await monitor.recordEvent('send.completed', { operation: kind, code: status.toUpperCase() });
      return lastReceipt;
    } catch (error) {
      // The worker also performs checks before entering the native send RPC.
      const unknown = nativeAttempted && error?.outcome !== 'not-sent';
      if (unknown) blocked = true;
      lastReceipt = { requestId: input.requestId, status: unknown ? 'unknown' : 'failed', deliveryConfirmed: false };
      await journal.finish(input.requestId, lastReceipt).catch(() => {});
      await monitor.recordEvent('send.failed', { operation: kind, error });
      throw error;
    }
  }
  return {
    getState,
    // Saved data needs only its selected account scope, not a native attach or OS scan.
    readSnapshot(operation) {
      if (!binding) throw noSend('请先选择工作微信。');
      return operation({ binding: { ...binding }, contacts: [...contacts], conversations: conversationList?.items ?? [],
        selfAvatarUrl: conversationList?.selfAvatarUrl, target, runtime });
    },
    readNative: (operation, { attach = true } = {}) => exclusive(async () => {
      requireActive();
      const current = attach ? await ensureRuntime() : runtime;
      if (!current) throw noSend('请先打开聊天记录。', 'WORKSPACE_RUNTIME_REQUIRED');
      const result = await operation({ runtime: current, binding: { ...binding }, contacts: [...contacts], target });
      requireActive();
      return result;
    }),
    async readConversations({ refresh = false } = {}) {
      if (!refresh && conversationList) {
        requireActive();
        return conversationList;
      }
      return exclusive(() => {
        requireActive();
        return !refresh && conversationList ? conversationList : collectContacts();
      });
    },
    nativeAction: (input, operation) => exclusive(async () => {
      const current = await ensureRuntime();
      if (!contacts.some(row => row.id === input.contactId)) throw noSend('请选择已读取的好友。', 'CONTACT_REQUIRED');
      const state = await current.status();
      if (state.capabilities?.[input.kind] !== true) throw noSend('当前版本尚未验证此操作。', 'CAPABILITY_UNAVAILABLE');
      let reserved;
      try {
        reserved = await journal.reserve({ requestId: input.requestId, kind: input.kind,
          scope: { pid: binding.pid, startedAt: binding.startedAt, accountId: binding.accountId, target: input.contactId }, payload: input.payload });
      } catch (error) { error.outcome = 'not-sent'; throw error; }
      if (!reserved.fresh) return reserved.record;
      await monitor.recordEvent('action.started', { operation: input.kind });
      let entered = false;
      try {
        await active(); entered = true;
        const result = await operation({ runtime: current, binding: { ...binding } });
        if (input.kind === 'emojiAdd') emoticons.invalidate();
        const status = result.status === 'submitted' ? 'submitted'
          : result.status === 'failed' && result.nativeEntryCalled === false ? 'failed' : 'unknown';
        if (status === 'unknown') blocked = true;
        const receipt = { requestId: input.requestId, status, deliveryConfirmed: false,
          ...(result.nativeCode === undefined ? {} : { nativeCode: result.nativeCode }),
          ...(result.phase ? { phase: result.phase, finishReason: result.finishReason, counts: result.counts,
            errorClass: result.errorClass, stackLines: result.stackLines } : {}) };
        await journal.finish(input.requestId, receipt);
        await monitor.recordEvent('action.completed', { operation: input.kind, status });
        return receipt;
      } catch (error) {
        const unknown = entered && error.outcome !== 'not-sent';
        if (unknown) blocked = true;
        await journal.finish(input.requestId, { status: unknown ? 'unknown' : 'failed' }).catch(() => {});
        await monitor.recordEvent('action.failed', { operation: input.kind, error });
        throw error;
      }
    }),
    getDiagnostics: () => monitor.getDiagnostics(),
    select: input => exclusive(async () => {
      if (disposed) throw noSend('工作会话已停止。', 'WORKSPACE_DISPOSED');
      if (!input || !Number.isSafeInteger(input.pid) || typeof input.startedAt !== 'string') throw noSend('请选择有效微信实例。');
      const snapshot = await scan();
      if (disposed) throw noSend('工作会话已停止。', 'WORKSPACE_DISPOSED');
      const instance = snapshot.instances.find(row => row.pid === input.pid && row.startedAt === input.startedAt && row.account?.verified === true && row.role === 'main');
      if (!instance) throw noSend('微信身份已变化，请刷新列表。');
      const next = { pid: instance.pid, startedAt: instance.startedAt, accountId: instance.account.id, version: instance.version, executablePath: instance.executablePath };
      if (binding?.pid === instance.pid && binding.startedAt === instance.startedAt && binding.accountId === instance.account.id) {
        // Selecting an existing binding is navigation, not native teardown or a send-error reset.
        if (monitor.getState().status !== 'active') await monitor.select(binding, snapshot);
        binding = next;
        return getState();
      }
      // Fence the previous runtime locally; its independent native owner may outlive this selection.
      const previous = runtime;
      pauses.remember(binding, { blocked, lastReceipt });
      runtimeRevision++;
      emoticons.invalidate();
      runtime = null; runtimeCapabilities = {}; contacts = []; clearTarget(); conversationList = undefined; authorizedRecipients.clear();
      retiredRuntimes.retire(previous, previous ? runtimeScopes.get(previous) : undefined);
      binding = next;
      ({ blocked, lastReceipt } = pauses.restore(binding));
      await monitor.select(binding, snapshot);
      return getState();
    }),
    readContacts: () => exclusive(async () => {
      const result = await collectContacts();
      await monitor.recordEvent('contacts.loaded', { count: contacts.length });
      return { ...getState(), contactsComplete: result.complete === true };
    }),
    bindTarget: input => exclusive(async () => {
      requireActive();
      requireBindingKey(input);
      const recipient = authorizedRecipients.get(input.contactId);
      if (!recipient) throw noSend('当前会话不支持发送。', 'CONTACT_SCOPE');
      await active();
      clearTarget();
      const prepared = await (await ensureRuntime()).bindTarget(recipient);
      if (prepared?.bound !== true) throw noSend('未能启用此会话的发送。', 'CONTACT_SCOPE');
      await active();
      runtimeCapabilities = prepared.capabilities || {};
      target = recipient;
      targetKey = randomUUID();
      return getState();
    }),
    sendText: input => exclusive(() => send('text', input)),
    sendImage: input => exclusive(() => send('image', input)),
    sendSticker: input => exclusive(() => send('sticker', input)),
    listEmoticons: (query, options) => emoticons.list(query, options),
    sendEmoticon: input => exclusive(() => {
      requireActive();
      requireSendTarget(input);
      return emoticons.send(input);
    }),
    restore: () => exclusive(async () => {
      const state = await monitor.restore();
      if (state.selected) {
        binding = { ...state.selected, ...monitor.getProcessDetails() };
      }
      // Restored monitoring never restores a sending target or attaches automatically.
      return getState();
    }),
    async dispose() {
      if (disposed) return;
      disposed = true; runtimeRevision++;
      blocked = true;
      clearTarget();
      emoticons.invalidate();
      retiredRuntimes.retire(runtime, runtime ? runtimeScopes.get(runtime) : undefined);
      runtime = null;
      await monitor.dispose();
    },
  };
}
