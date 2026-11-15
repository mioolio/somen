/** Boundary: resolve exact 4.2.0.13 chat photos with the native Message model.
 * URLs, raw XML, paths and credentials stay inside the private reader. */
Object.assign(PREFIX, {
 '3888e0': '55 56 48 81 ec 78 01 00 00 48 8d ac 24 80 00 00 00',
 'aae150': '55 41 57 41 56 41 55 41 54 56 57 53 48 83 ec 68 48 8d 6c 24 60',
 '1ba800': '56 57 48 83 ec 28 48 89 ce 48 8b 89 10 04 00 00',
 'a99050': '55 41 57 41 56 41 54 56 57 53 48 81 ec a0 01 00 00',
 '3a6f30': 'e9 7b a1 1b 00',
 'ad03e0': '55 41 57 41 56 41 55 41 54 56 57 53 48 81 ec a8 03 00 00',
});

const chatImageHistoryPaths = new Map();

function chatImageRowKey(contactId, { serverId, createTime, senderUsername }) {
 return JSON.stringify([contactId, serverId, Number(createTime), senderUsername]);
}

function chatImageDigests(xml) {
 const attributes = /<img\s((?:[^'">]|"[^"]*"|'[^']*')*)>/i.exec(xml)?.[1];
 if (!attributes) return null;
 const attrs = new Map();
 for (const [, key, , value] of attributes.matchAll(/(?:^|\s)([a-z_:][\w:.-]*)\s*=\s*(['"])([\s\S]*?)\2/gi)) {
  const normalizedKey = key.toLowerCase();
  if (!['md5', 'cdnthumbmd5', 'length', 'cdnthumblength'].includes(normalizedKey)) continue;
  if (attrs.has(normalizedKey)) return null;
  attrs.set(normalizedKey, value);
 }
 const digest = key => /^[a-f0-9]{32}$/i.test(attrs.get(key)) ? attrs.get(key).toLowerCase() : undefined;
 const size = key => /^\d{1,8}$/.test(attrs.get(key)) ? Number(attrs.get(key)) : undefined;
 const imageMd5 = digest('md5'), imageThumbMd5 = digest('cdnthumbmd5');
 if (!imageMd5 && !imageThumbMd5) return null;
 return { imageMd5, imageThumbMd5, imageSize: size('length'), imageThumbSize: size('cdnthumblength') };
}

function chatImageAccountKeys() {
 const owner = pair(), key = Memory.alloc(32);
 let keyConstructed = false;
 try {
  fn(0x47220, 'pointer', ['pointer'])(owner);
  const account = owner.readPointer();
  if (account.isNull()) throw Error('E_IMAGE_ACCOUNT');
  // Native V2 reads at ac92d0 consume ac8ba0(2) -> 388ad0 and ac8940 -> 3888e0.
  fn(0x388ad0, 'pointer', ['pointer', 'pointer'])(account, key); keyConstructed = true;
  const length = key.add(16).readU64().toNumber(), capacity = key.add(24).readU64().toNumber();
  if (length < 16 || capacity < length) throw Error('E_IMAGE_KEY');
  const keyData = readable(key.readPointer(), 16, 'image-key');
  const aesKey = Array.from(new Uint8Array(keyData.readByteArray(16)));
  const xorKey = fn(0x3888e0, 'uint8', ['pointer'])(account);
  return { aesKey, xorKey };
 } finally {
  try { if (keyConstructed) fn(0x2010, 'void', ['pointer'])(key); }
  finally { release(owner); }
 }
}

function withChatImageHistoryCapture(input, typed, invoke) {
 const capture = input.imageCapture, batch = input.imagePathBatch;
 if (!capture && !batch) return invoke();
 const scope = binding;
 const thread = Process.getCurrentThreadId();
 let listener;
 try {
  const { address, output } = stickerHistoryCaptureSite();
  const convert = fn(0xaae150, 'pointer', ['pointer', 'pointer']);
  listener = Interceptor.attach(address, function () {
   if (this.threadId !== thread || binding !== scope || capture?.constructed || capture?.error ||
       (batch && (runtimeBlocked || batch.size >= 8))) return;
   const { rdi: query, r14: record, rbx: account } = this.context;
   if (!query.equals(typed)) return;
   try {
    if (record.add(12).readU32() !== 3 || text(account, 256, 'chat-image-history-account') !== scope.self) return;
    const serverId = record.add(0x148).readU64().toString(), createTime = record.add(0x164).readU32();
    if (serverId === '0' || !createTime || (capture && (serverId !== capture.serverId || createTime !== capture.createTime))) return;
    const dto = output(this.context);
    if (!dto || dto.readU64().toString() !== serverId || dto.add(8).readU64().toString() !== '3' ||
        dto.add(0x20).readU64().toString() !== String(createTime)) return;
    const senderUsername = text(dto.add(0x50), 256, 'chat-image-history-sender');
    // 6cbf8ee constructs an independent Message from the borrowed RecordMessage.
    if (capture) {
     if (senderUsername !== capture.senderUsername) return;
     convert(record, capture.message);
     capture.constructed = true;
    } else if (senderUsername === scope.self || senderUsername === input.to) {
     const row = { serverId, createTime, senderUsername };
     const key = chatImageRowKey(input.to, row);
     if (batch.has(key) || chatImageHistoryPaths.get(key)?.scope === scope) return;
     const message = Memory.alloc(0x440);
     convert(record, message);
     batch.set(key, { ...row, message });
    }
   } catch (error) { if (capture) capture.error = error; }
  });
  Interceptor.flush();
 } catch (error) {
  if (listener) { listener.detach(); Interceptor.flush(); }
  if (!batch) throw error;
  return invoke();
 }
 try { return invoke(); }
 finally { listener.detach(); Interceptor.flush(); }
}

function chatImageReadNativeBytes(path) {
 const open = fn(0xad03e0, 'int', ['pointer', 'pointer']);
 const create = fn(0x88ad0, 'pointer', ['pointer', 'pointer']);
 const destroy = fn(0x2010, 'void', ['pointer']);
 const filename = Memory.alloc(32), value = Memory.alloc(32);
 create(filename, Memory.allocUtf8String(path));
 try {
  create(value, Memory.allocUtf8String(''));
  try {
   if (open(filename, value) < 0) return null;
   const length = value.add(16).readU64().toNumber(), capacity = value.add(24).readU64().toNumber();
   if (!length || length > 32 * 1024 * 1024 || capacity < length) return null;
   const data = capacity < 16 ? value : value.readPointer();
   return data.readByteArray(length);
  } finally { destroy(value); }
 } finally { destroy(filename); }
}

function chatImageNativeMedia(message, pathOnly = false) {
 const build = fn(0xa99050, 'pointer', ['pointer', 'pointer', 'pointer', 'bool']);
 const exists = fn(0x3a6f30, 'bool', ['pointer']);
 const destroy = fn(0x7a60, 'void', ['pointer']);
 const format = Memory.alloc(4), value = Memory.alloc(32);
 let fallback = '';
 // Use the no-mkdir mode for the native attachment paths.
 for (const kind of [1, 2, 3]) {
  format.writeU32(kind);
  build(value, message, format, 0);
  try {
   if (pathOnly && value.add(16).readU64().toNumber() > 1024) continue;
   const path = nativeWidePath(value, 'chat-image-path');
   if (!path || !exists(value)) continue;
   if (pathOnly) return path;
   const bytes = chatImageReadNativeBytes(path);
   if (bytes) return bytes;
   fallback ||= path;
  } finally { destroy(value); }
 }
 return fallback;
}

function chatImageMessageMatches({ message, serverId, createTime }, contactId) {
 // Message owns this header in the agent's cloaked allocation. Range-check
 // only external heap storage when it does not use the inline representation.
 const peer = message.add(0x70);
 const length = peer.add(16).readU64().toNumber(), capacity = peer.add(24).readU64().toNumber();
 if (length < 1 || length > 256 || capacity < length) return false;
 const peerData = capacity < 16 ? peer : readable(peer.readPointer(), length + 1, 'chat-image-message-peer-data');
 return message.add(0xb8).readU64().toString() === serverId && message.add(0xd0).readU32() === createTime &&
  peerData.readUtf8String(length) === contactId;
}

function resolveChatImageCapture(input, isCancelled) {
 const capture = input.imageCapture;
 if (capture.error) throw capture.error;
 if (!capture.constructed) return null;
 if (isCancelled()) throw Error('E_TASK_CANCELLED');
 verifyAccount();
 if (!chatImageMessageMatches(capture, input.to)) return null;
 const media = chatImageNativeMedia(capture.message);
 if (!media) return null;
 if (media instanceof ArrayBuffer) {
  verifyAccount();
  return media;
 }
 const credentials = chatImageAccountKeys();
 verifyAccount();
 return { path: media, ...credentials };
}

function rememberChatImagePaths(batch, { chatId, messages }, isCancelled) {
 if (!batch.size || runtimeBlocked || isCancelled()) return;
 verifyAccount();
 for (const row of messages) {
  if (row.type !== '3' || runtimeBlocked || isCancelled()) continue;
  const key = chatImageRowKey(chatId, row), capture = batch.get(key);
  if (!capture) continue;
  const path = chatImageMessageMatches(capture, chatId) && chatImageNativeMedia(capture.message, true);
  if (!path) continue;
  chatImageHistoryPaths.set(key, { scope: binding, path });
  if (chatImageHistoryPaths.size > 512) chatImageHistoryPaths.delete(chatImageHistoryPaths.keys().next().value);
 }
}

function historyWithChatImagePaths(input, isCancelled) {
 if (input.stickersOnly) return nativeHistory(input, isCancelled);
 let destroy;
 try { destroy = fn(0x1ba800, 'void', ['pointer']); }
 catch { return nativeHistory(input, isCancelled); }
 const batch = new Map();
 try { return nativeHistory({ ...input, imagePathBatch: batch }, isCancelled); }
 finally {
  for (const { message } of batch.values()) {
   try { destroy(message); }
   catch { /* fn() fences further reads on unknown native outcomes. Release other owners. */ }
  }
 }
}

async function chatImageResource(input) {
 if (!binding || runtimeBlocked) throw Error('E_READ_NOT_READY');
 const { contactId, serverId, senderUsername } = input, createTime = Number(input.createTime);
 if (typeof contactId !== 'string' || (contactId !== binding.self && !knownContacts.has(contactId)) ||
     typeof senderUsername !== 'string' || !senderUsername || !/^[1-9]\d{0,19}$/.test(serverId) ||
     !Number.isInteger(createTime) || createTime <= 0 || createTime > 0xffffffff) throw Error('E_CHAT_IMAGE_TARGET');
 const endTime = Math.min(createTime + 1, 0xffffffff);
 const { promise } = await queue(isCancelled => {
  const key = chatImageRowKey(contactId, { serverId, createTime, senderUsername });
  const prepared = chatImageHistoryPaths.get(key);
  if (prepared && prepared.scope === binding) {
   if (isCancelled()) throw Error('E_TASK_CANCELLED');
   verifyAccount();
   const bytes = chatImageReadNativeBytes(prepared.path);
   if (bytes) { verifyAccount(); return { promise: bytes }; }
   chatImageHistoryPaths.delete(key);
  }
  const capture = { serverId, createTime, senderUsername, message: Memory.alloc(0x440), constructed: false, error: null };
  const destroy = fn(0x1ba800, 'void', ['pointer']);
  try { return { promise: nativeHistory({ to: contactId, limit: 32, endTime, imageCapture: capture }, isCancelled) }; }
  finally { if (capture.constructed) destroy(capture.message); }
 });
 return promise;
}

rpc.exports.chatImageCredentials = () => readRequest(() => queue(() => {
 if (!binding || runtimeBlocked) throw Error('E_READ_NOT_READY');
 verifyAccount();
 const cacheRoot = currentAccountStickerCacheRoot(), credentials = chatImageAccountKeys();
 verifyAccount();
 return { cacheRoot, ...credentials };
}));
rpc.exports.chatImageResource = input => readRequest(() => chatImageResource(input));
