import { randomUUID, createHash } from 'node:crypto';
import { requireBinding } from './binding-proof.mjs';
import { agentBundle, versionDefinition } from './agent-sources.mjs';
import { createImageSender } from './image-send-operation.mjs';
import { waitForNativeIdle } from './native-idle.mjs';
import { retainNativeOwner } from './resident-owner.mjs';
import { createTargetLifetime } from './target-lifetime.mjs';
import { readStickerPreview } from './sticker-preview.mjs';
import { createChatStickerPreviews } from './chat-sticker-previews.mjs';
import { createChatImagePreviews, unavailableChatImage } from './chat-image-previews.mjs';
import { readNativeChatImage } from './native-chat-image.mjs';
import { acquireMomentsMedia } from './moments-image.mjs';
import { publicWechatAlias } from './contact-alias.mjs';

const residentOwners = new Set();

/**
 * Boundary: one selected PID, one validated account and one active send recipient at a time.
 * Attached scripts stay resident until the selected Weixin process exits.
 * Queue counters cannot prove that all native callback/vtable references are gone.
 * Unknown submission outcomes block further sends and are never automatically retried.
 */
export async function openNativeSession({ binding: requested, onEvent = () => {}, allowValidation = false }) {
  const binding = await requireBinding(requested, { allowValidation });
  const definition = await versionDefinition(binding.version);
  const manualFriendTarget = definition.capabilities?.manualFriendTarget === true;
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
  const scripts = new Map(), sourceLocations = new Map();
  const stickerIds = new Map(), stickerKeys = new Map(), stickerSources = new Map(), stickerSourceIds = new Map(), stickerPreviews = new Map();
  const sendingCapabilities = () => ({ manualFriendTarget, text: Boolean(recipient) && allowed('text'), image: Boolean(recipient) && allowed('image'),
    sticker: Boolean(recipient) && allowed('sticker'), emojiSearch: false, emojiAdd: allowed('emojiAdd'),
    contactProfile: allowed('contactProfile'), receivedStickers: allowed('receivedStickers'), momentsRead: allowed('momentsRead'),
    momentsLike: allowed('momentsLike'), momentsComment: allowed('momentsComment'), momentsImage: allowed('momentsImage'),
    momentsDownload: allowed('momentsDownload') });
  session.detached.connect((reason, crash) => {
    targetLifetime.observeDetached(String(reason));
    detached = true; blocked = true;
    onEvent({ type: 'native.detached', reason: String(reason), crashed: Boolean(crash) });
  });
  async function load(kind) {
    if (scripts.has(kind)) return scripts.get(kind);
    if (detached) throw new Error('工作微信已断开。');
    const bundle = await agentBundle(kind, binding.version);
    sourceLocations.set(kind, bundle.locations);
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
    onEvent({ type: 'native.agent-loaded', agent: kind, agentSha256: createHash('sha256').update(bundle.source).digest('hex') });
    return script;
  }
  async function requireLive() {
    if (detached || blocked) throw Object.assign(new Error('原生运行已停止，需重新选择工作微信。'), { code: 'NATIVE_RUNTIME_BLOCKED' });
    const api = (await load('contacts')).exports;
    const current = await (definition.capabilities?.verifyBinding ? api.verifyBinding() : api.account());
    if (current.pid !== binding.pid || current.self !== binding.accountId || current.generation !== generation || !current.accountVerified) {
      blocked = true;
      throw Object.assign(new Error('工作微信账号已变化。'), { code: 'WORK_ACCOUNT_CHANGED' });
    }
    return current;
  }
  const waitIdle = () => waitForNativeIdle(scripts);
  let read, selfAvatarUrl;
  const hasNativeChatImage = definition.capabilities?.chatImageNative === true;
  const decodeSticker = async bytes => Buffer.from(await read.exports.decodeStickerPreview(Array.from(bytes)));
  const chatStickerPreviews = createChatStickerPreviews({ binding, generation, decode: decodeSticker,
    async acquire(source) {
      await requireLive();
      return read.exports.acquireChatSticker(source);
    } });
  let imageCacheReader;
  const chatImagePreviews = createChatImagePreviews({ generation, async read(source) {
    if (hasNativeChatImage) {
      await requireLive();
      return readNativeChatImage(await read.exports.chatImageResource(source));
    }
    imageCacheReader ||= import(`../versions/${binding.version}/chat-image-cache.mjs`).then(({ createChatImageCacheReader }) =>
      createChatImageCacheReader(async () => {
        await requireLive();
        return read.exports.chatImageCredentials();
      }));
    return (await imageCacheReader)(source);
  } });
  try {
    read = await load('contacts');
    const ready = await read.exports.prepare({ pid: binding.pid, generation, dllSha256: binding.dllSha256 });
    if (ready.self !== binding.accountId || ready.generation !== generation || !ready.accountVerified) {
      throw Object.assign(new Error('当前账号与所选工作微信不一致。'), { code: 'WORK_ACCOUNT_CHANGED' });
    }
    selfAvatarUrl = ready.selfAvatarUrl;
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
  function requireRecipient(contactId) {
    if (!recipient || ((manualFriendTarget || contactId !== undefined) && recipient.id !== contactId)) {
      throw Object.assign(new Error('发送联系人已变化，请重新打开并启用发送。'), { code: 'CONTACT_SCOPE', statusCode: 409, outcome: 'not-sent' });
    }
  }
  async function send(method, input, { idleChecked = false } = {}) {
    const kind = { sendText: 'text', sendImage: 'image', sendSticker: 'sticker' }[method];
    if (!allowed(kind)) throw Object.assign(new Error('当前版本此发送能力尚未验证。'), { code: 'NATIVE_SEND_UNVERIFIED', statusCode: 409, outcome: 'not-sent' });
    await requireLive();
    if (!recipient) throw Object.assign(new Error('尚未启用发送。'), { code: 'CONTACT_SCOPE', statusCode: 409, outcome: 'not-sent' });
    if (!idleChecked && !await waitIdle()) throw Object.assign(new Error('微信仍在处理上一项操作。'), { code: 'NATIVE_BUSY', statusCode: 409, outcome: 'not-sent' });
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
  async function action(method, kind, input) {
    if (!allowed(kind)) throw Object.assign(new Error('当前版本尚未验证此操作。'), { code: 'NATIVE_ACTION_UNVERIFIED', outcome: 'not-sent' });
    await requireLive();
    if (!contactsSnapshot?.some(row => row.id === input.contactId)) throw Object.assign(new Error('请先读取并选择好友。'), { code: 'CONTACT_REQUIRED', outcome: 'not-sent' });
    if (!await waitIdle()) throw Object.assign(new Error('微信仍在处理上一项操作。'), { code: 'NATIVE_BUSY', outcome: 'not-sent' });
    onEvent({ type: 'native.action-start', kind });
    try {
      const result = await read.exports[method](input);
      if (result.status === 'unknown') blocked = true;
      const line = result.stackLines?.[0], location = sourceLocations.get('contacts')?.find(file => line >= file.firstLine && line <= file.lastLine);
      onEvent({ type: 'native.action-result', kind, status: result.status, nativeCode: result.nativeCode, phase: result.phase,
        code: result.errorClass?.replaceAll(' ', '_') || result.finishReason,
        ...(line ? { agent: location?.file || 'contacts', lineNumber: location ? line - location.firstLine + 1 : line } : {}) });
      return result;
    } catch (error) {
      blocked = true; onEvent({ type: 'native.action-error', kind });
      throw error;
    }
  }
  return {
    async contacts() {
      if (detached || blocked || quiesced) throw Object.assign(new Error('原生运行已停止，需重新选择工作微信。'), { code: 'NATIVE_RUNTIME_BLOCKED' });
      if (!definition.capabilities?.verifyBinding) await requireLive();
      const result = await read.exports.contacts();
      if (result.pid !== binding.pid || result.self !== binding.accountId || result.generation !== generation
        || !result.cacheSnapshotComplete || !Array.isArray(result.contacts) || result.contacts.length !== result.count || result.count > 4096) {
        blocked = true;
        throw Object.assign(new Error('联系人快照未通过校验。'), { code: 'CONTACT_SNAPSHOT_INVALID' });
      }
      contactsSnapshot = result.contacts.map(row => ({ id: row.username, displayName: row.displayName, nickname: row.nickname, remark: row.remark,
        alias: publicWechatAlias(row.alias), avatarUrl: row.avatarUrl || '', isFriend: row.isFriend, type: row.type }));
      onEvent({ type: 'native.contacts-read', count: contactsSnapshot.length });
      return { contacts: contactsSnapshot, selfAvatarUrl, complete: false, source: 'loaded-contact-cache', scannedAt: new Date().toISOString(), capabilities: sendingCapabilities() };
    },
    async chatHistory({ contactId, limit, endTime }) {
      await requireLive();
      if (definition.capabilities?.chatHistory !== true) throw Object.assign(new Error('当前版本尚未适配聊天记录读取。'), { code: 'NATIVE_READ_UNVERIFIED', statusCode: 409 });
      if (contactId !== binding.accountId && !contactsSnapshot?.some(row => row.id === contactId)) {
        throw Object.assign(new Error('请选择已读取的聊天。'), { code: 'CHAT_REQUIRED', statusCode: 400 });
      }
      const result = await read.exports.chatHistory({ contactId, limit, endTime });
      if (result.pid !== binding.pid || result.self !== binding.accountId || result.generation !== generation || result.chatId !== contactId) {
        throw Object.assign(new Error('聊天记录归属校验失败。'), { code: 'CHAT_SCOPE_MISMATCH' });
      }
      const canAcquire = allowed('chatStickerAcquire') && contactsSnapshot?.some(row => row.id === contactId && row.isFriend === true);
      return result.messages.map(({ stickerMd5, stickerPaths, stickerGame, imageMd5, imageThumbMd5, imageSize, imageThumbSize, ...row }) => {
        const nativeImage = hasNativeChatImage && Boolean(row.senderUsername) && /^[1-9]\d{0,19}$/.test(row.serverId);
        const cachedImage = !hasNativeChatImage && definition.capabilities?.chatImageCache && (imageMd5 || imageThumbMd5);
        if (String(row.type) === '3' && (nativeImage || cachedImage)) {
          const imagePreviewUrl = chatImagePreviews.register({ contactId, serverId: row.serverId, createTime: Number(row.createTime),
            senderUsername: row.senderUsername, imageMd5, imageThumbMd5, imageSize, imageThumbSize });
          return { ...row, imagePreviewUrl };
        }
        if (String(row.type) !== '47') return row;
        if (stickerGame) {
          const content = stickerGame.id === 'dice' ? '骰子' : '剪刀石头布';
          if (stickerGame.result === null) return { ...row, content };
          return { ...row, content, ...chatStickerPreviews.register({ game: stickerGame }) };
        }
        const isSelf = row.senderUsername === binding.accountId;
        const source = canAcquire && row.serverId !== '0' && (isSelf || row.senderUsername === contactId)
          ? { contactId, serverId: row.serverId, createTime: Number(row.createTime), isSelf } : undefined;
        if (!stickerMd5 && !source) return row;
        return { ...row, ...chatStickerPreviews.register({ md5: stickerMd5, paths: stickerPaths, cacheRoot: result.stickerCacheRoot, source }) };
      });
    },
    async chatImage({ id }) {
      if (detached || blocked || quiesced) throw unavailableChatImage();
      const media = await chatImagePreviews.read(id);
      if (detached || blocked || quiesced) throw unavailableChatImage();
      return media;
    },
    async stickers() {
      await requireLive();
      if (definition.capabilities?.stickerCatalog !== true) return { items: [] };
      const result = await read.exports.stickers();
      return { items: [...new Map(result.items.map(item => [item.key, item])).values()].map(({ key, title, kind, groupId, defaultId, previewPaths }) => {
        let id = stickerIds.get(key);
        if (!id) { id = `sticker:${randomUUID()}`; stickerIds.set(key, id); stickerKeys.set(id, key); }
        if (previewPaths?.length) stickerPreviews.set(id, { paths: previewPaths });
        return { id, title, kind, groupId, ...(defaultId ? { defaultId } : {}),
          ...(groupId === 'favorites' && previewPaths?.length ? { previewUrl: `/api/wechat/emoticons/preview?id=${encodeURIComponent(id)}` } : {}) };
      }) };
    },
    stickerPreview({ id }) {
      if (detached || blocked || quiesced) throw Object.assign(new Error('表情包预览暂不可用。'), { code: 'STICKER_PREVIEW_UNAVAILABLE', statusCode: 404 });
      const chatPreview = chatStickerPreviews.read(id);
      if (chatPreview) return chatPreview;
      const preview = stickerPreviews.get(id);
      if (!preview) throw Object.assign(new Error('请刷新表情目录。'), { code: 'STICKER_PREVIEW_UNAVAILABLE', statusCode: 404 });
      preview.pending ||= readStickerPreview(preview.paths, decodeSticker);
      return preview.pending;
    },
    acquireChatSticker({ id, automatic = false }) {
      if (!allowed('chatStickerAcquire')) throw Object.assign(new Error('当前版本暂不支持加载聊天表情包。'), { code: 'NATIVE_READ_UNVERIFIED', statusCode: 409 });
      if (detached || blocked || quiesced) throw Object.assign(new Error('原生运行已停止，需重新选择工作微信。'), { code: 'NATIVE_RUNTIME_BLOCKED', statusCode: 409 });
      return chatStickerPreviews.load(id, { automatic });
    },
    async contactProfile({ contactId }) {
      await requireLive();
      if (!allowed('contactProfile')) throw Object.assign(new Error('当前版本好友资料读取尚未验证。'), { code: 'NATIVE_READ_UNVERIFIED' });
      if (!contactsSnapshot?.some(row => row.id === contactId)) throw Object.assign(new Error('请先读取并选择好友。'), { code: 'CONTACT_REQUIRED' });
      return read.exports.contactProfile({ contactId });
    },
    async momentsImageDownload(input) {
      if (!allowValidation || !allowed('momentsDownload')) throw Object.assign(new Error('原生图片获取仅供当前版本验证。'), { code: 'VALIDATION_REQUIRED' });
      if (detached || blocked || quiesced) throw Object.assign(new Error('原生运行已停止。'), { code: 'NATIVE_RUNTIME_BLOCKED' });
      return acquireMomentsMedia(input, read.exports);
    },
    async momentsImage(input) {
      if (!allowed('momentsDownload') || !allowed(input.kind === 'video' ? 'momentsVideo' : 'momentsImage')) throw Object.assign(new Error('当前版本朋友圈媒体读取尚未验证。'), { code: 'NATIVE_READ_UNVERIFIED' });
      if (detached || blocked || quiesced) throw Object.assign(new Error('原生运行已停止。'), { code: 'NATIVE_RUNTIME_BLOCKED' });
      return acquireMomentsMedia(input, read.exports);
    },
    async moments({ contactId, cursor = null }) {
      await requireLive();
      if (!allowed('momentsRead') || (!contactId && !allowed('momentsTimelineNetwork'))) throw Object.assign(new Error('当前版本尚未适配朋友圈实时读取。'), { code: 'NATIVE_READ_UNVERIFIED' });
      if (contactId && !contactsSnapshot?.some(row => row.id === contactId)) throw Object.assign(new Error('请先读取并选择好友。'), { code: 'CONTACT_REQUIRED' });
      const result = await read.exports.moments({ contactId, cursor, networkTimeline: allowed('momentsTimelineNetwork') });
      const authors = new Map((contactsSnapshot || []).map(contact => [contact.id, contact]));
      const social = rows => rows.map(row => ({ ...row, content: row.text, createdAt: new Date(row.createdAt * 1000).toISOString(),
        authorName: row.authorName || authors.get(row.author)?.displayName || row.author }));
      return { ...result, items: result.items.map(row => ({ ...row, createdAt: new Date(row.createdAt * 1000).toISOString(),
        authorName: authors.get(row.author)?.displayName || row.author, avatarUrl: authors.get(row.author)?.avatarUrl,
        ...(row.likes ? {
          likes: social(row.likes).map(like => ({ ...like, isSelf: like.author === binding.accountId })),
          likedBySelf: row.likes.some(like => like.author === binding.accountId),
        } : {}),
        ...(row.comments ? { comments: social(row.comments) } : {}) })) };
    },
    async momentsDetail(input) {
      await requireLive();
      if (!allowed('momentsDetail')) throw Object.assign(new Error('当前版本尚未适配朋友圈详情。'), { code: 'NATIVE_READ_UNVERIFIED', statusCode: 409 });
      const result = await read.exports.momentsDetail(input);
      if (!result.available) return result;
      return { ...result, likes: result.likes.map(like => ({ ...like, isSelf: like.author === binding.accountId })) };
    },
    async receivedStickers({ contactId, limit = 50 }) {
      await requireLive();
      if (!allowed('receivedStickers')) throw Object.assign(new Error('当前版本收到表情读取尚未验证。'), { code: 'NATIVE_READ_UNVERIFIED' });
      if (!contactsSnapshot?.some(row => row.id === contactId)) throw Object.assign(new Error('请先读取并选择联系人。'), { code: 'CONTACT_REQUIRED' });
      const result = await read.exports.receivedStickers({ contactId, limit });
      return { items: result.items.map(row => {
        const key = `${contactId}:${row.serverId}`;
        let sourceId = stickerSourceIds.get(key);
        if (!sourceId) { sourceId = `received:${randomUUID()}`; stickerSourceIds.set(key, sourceId); }
        stickerSources.set(sourceId, { ...row, contactId });
        return { sourceId, title: '收到的表情', createdAt: new Date(Number(row.createTime) * 1000).toISOString(), hasNativeSource: row.hasNativeSource, alreadyAdded: row.alreadyAdded };
      }), capture: result.capture ? { captured: result.capture.captured, records: result.capture.records, parsed: result.capture.parsed, errors: result.capture.errors } : undefined };
    },
    addSticker({ requestId, sourceId, contactId }) {
      const source = stickerSources.get(sourceId);
      if (!source || source.contactId !== contactId || !source.hasNativeSource) return Promise.resolve({ status: 'failed', nativeEntryCalled: false });
      return action('addSticker', 'emojiAdd', { requestId, contactId, serverId: source.serverId });
    },
    async prepareReceivedSticker({ sourceId, contactId }) {
      if (!allowValidation) throw Object.assign(new Error('资源单独验证仅供本机适配使用。'), { code: 'VALIDATION_REQUIRED', outcome: 'not-sent' });
      await requireLive();
      const source = stickerSources.get(sourceId);
      if (!source || source.contactId !== contactId) throw Object.assign(new Error('请刷新收到的表情。'), { code: 'STICKER_SOURCE_EXPIRED', outcome: 'not-sent' });
      return read.exports.prepareReceivedSticker({ contactId, serverId: source.serverId });
    },
    likeMoment: input => action('likeMoment', 'momentsLike', input),
    commentMoment: input => action('commentMoment', 'momentsComment', input),
    async bindTarget(target) {
      const previous = recipient;
      if (manualFriendTarget) recipient = null;
      await requireLive();
      const same = previous && previous.id === target.id && previous.displayName === target.displayName;
      if (!manualFriendTarget && previous && !same) throw new Error('本运行只允许绑定一个测试联系人。');
      if (!contactsSnapshot) throw new Error('请先读取联系人。');
      const contact = contactsSnapshot.find(row => row.id === target.id && row.displayName === target.displayName);
      if (!contact || contact.id === binding.accountId || /@chatroom$/.test(contact.id) || /^gh_/.test(contact.id)
        || ['weixin', 'newsapp', 'filehelper'].includes(contact.id) || (manualFriendTarget && contact.isFriend !== true)) {
        throw new Error('请选择当前已读取的普通好友。');
      }
      if (same) {
        recipient = previous;
        return { bound: true, capabilities: sendingCapabilities() };
      }
      if (!allowed('text') && !allowed('image') && !allowed('sticker')) throw Object.assign(new Error('当前版本发送适配尚未验证。'), { code: 'NATIVE_SEND_UNVERIFIED' });
      if (!await waitIdle()) throw new Error('微信读取尚未完成。');
      const sender = await load('send');
      const state = await sender.exports.prepare({ pid: binding.pid, generation, self: binding.accountId,
        chatId: contact.id, sessionId: contact.id, displayName: contact.displayName,
        validatedBinarySha256: allowed('text') || allowed('image') || allowed('sticker') ? binding.dllSha256 : null,
        validatedImageBinarySha256: allowed('image') ? binding.dllSha256 : null });
      if (!state.ready || !state.accountVerified || state.self !== binding.accountId || state.chatId !== contact.id
        || (manualFriendTarget && (state.pid !== binding.pid || state.generation !== generation || state.sessionId !== contact.id))) {
        throw new Error('发送联系人绑定校验失败。');
      }
      recipient = { id: contact.id, displayName: contact.displayName };
      onEvent({ type: 'native.target-bound' });
      return { bound: true, capabilities: sendingCapabilities() };
    },
    async sendText({ requestId, content, contactId }) {
      requireRecipient(contactId);
      return send('sendText', { requestId, text: content });
    },
    async sendImage({ requestId, path, contactId }) {
      requireRecipient(contactId);
      if (!allowed('image')) throw Object.assign(new Error('当前版本图片发送尚未验证。'), { code: 'NATIVE_SEND_UNVERIFIED' });
      return sendPreparedImage({ requestId, path });
    },
    async sendSticker({ requestId, emoticonId, contactId }) {
      requireRecipient(contactId);
      const key = stickerKeys.get(emoticonId);
      if (!key) return { status: 'failed', nativeEntryCalled: false, deliveryConfirmed: false, messageType: 47 };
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
