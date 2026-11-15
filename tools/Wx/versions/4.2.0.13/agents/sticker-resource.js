/** Boundary: 4.2.0.13 received-sticker local resources, before favorite addition.
 * Uses the existing native coroutine queue and retained DTO/service owners.
 * The standard path getter may create this account's cache directories. Native
 * preparation downloads media only; this file never calls favorite-add or send. */
Object.assign(PREFIX, {
 '23a7820': '55 56 57 53 48 83 ec 68 48 8d 6c 24 60 48 c7 45 00 fe ff ff ff',
 '3a6f30': 'e9 7b a1 1b 00',
 '7a60': '48 83 ec 28 48 8b 41 18 48 83 f8 08 72 3b',
 '20fbe90': '55 41 56 56 57 53 48 81 ec 30 02 00 00 48 8d ac 24 80 00 00 00',
});
function stickerResourcePath(model) {
 const path = Memory.alloc(32); let constructed = false;
 try {
  // DTO virtual+0x60, exact implementation of the received-message DTO type.
  fn(0x23a7820, 'pointer', ['pointer', 'pointer'])(model, path); constructed = true;
  if (path.add(16).readU64().compare(0) > 0 && fn(0x3a6f30, 'bool', ['pointer'])(path)) {
   return nativeWidePath(path, 'sticker-resource-path');
  }
  return '';
 } finally { if (constructed) fn(0x7a60, 'void', ['pointer'])(path); }
}
function stickerResourcePrepare(entry) {
 return queue(() => {
  if (entry.completed) return false;
  verifyAccount(); entry.phase = 'resource-check';
  entry.resourcePath = stickerResourcePath(entry.model);
  entry.resourceReady = Boolean(entry.resourcePath);
  if (!entry.resourceReady) {
   const result = Memory.alloc(0x28); let constructed = false, prepared = false;
   entry.phase = 'resource-prepare'; entry.resourcePrepareCalled = true;
   try {
    // This method waits on its native future internally before returning bool.
    // Same priority used by the native Add job; the source pair is borrowed.
    fn(0x20fbe90, 'pointer', ['pointer', 'pointer', 'pointer', 'uint32'])(
     entry.service.readPointer(), result, entry.source.source, 1000);
    constructed = true; prepared = result.readU8() === 1;
   } finally { if (constructed) fn(0x2010, 'void', ['pointer'])(result.add(8)); }
   if (entry.completed) return false;
   entry.phase = 'resource-check-after';
   entry.resourcePath = prepared ? stickerResourcePath(entry.model) : '';
   entry.resourceReady = Boolean(entry.resourcePath);
  }
  verifyAccount(); return entry.resourceReady;
 });
}
async function prepareReceivedSticker(input) {
 if (!binding || runtimeBlocked) throw Error('E_READ_NOT_READY');
 const source = stickerAddSources.get(stickerAddSourceKey(input.contactId, input.serverId));
 if (!source || source.generation !== binding.generation) throw Error('E_STICKER_SOURCE_NOT_FOUND');
 const { path, prepared } = await prepareStickerResource(source);
 return { ready: Boolean(path), prepareCalled: prepared };
}
async function prepareStickerResource(source) {
 if (stickerAddPending) throw Error('E_STICKER_ADD_PENDING');
 const entry = { source, model: source.source.readPointer(), service: pair(), phase: 'service' };
 stickerAddOwners.add(entry);
 await stickerOnGui(() => stickerAddService(entry));
 await stickerResourcePrepare(entry);
 return { path: entry.resourcePath, prepared: entry.resourcePrepareCalled === true };
}
rpc.exports.prepareReceivedSticker = input => readRequest(() => prepareReceivedSticker(input));
