/** Boundary: capture one known direct-chat sticker and request its native resource. No favorite or send operation. */
rpc.exports.acquireChatSticker = input => readRequest(async () => {
 if (!binding || runtimeBlocked) throw Error('E_READ_NOT_READY');
 if (!knownContacts.has(input.contactId) || !/^[1-9]\d{0,19}$/.test(input.serverId)
     || !Number.isInteger(input.createTime) || input.createTime < 1 || input.createTime > 0xffffffff) {
  throw Error('E_STICKER_SOURCE_NOT_FOUND');
 }
 const sender = input.isSelf ? binding.self : input.contactId;
 stickerAddQueryStart(input.contactId, { serverId: input.serverId, sender });
 let result;
 try { result = await history({ to: input.contactId, endTime: input.createTime, limit: 200, stickersOnly: true }); }
 finally { stickerAddQueryEnd(); }
 const matched = result.messages.some(row => row.serverId === input.serverId && Number(row.createTime) === input.createTime && row.senderUsername === sender);
 const source = stickerAddSources.get(stickerAddSourceKey(input.contactId, input.serverId));
 if (!matched || source?.generation !== binding.generation || !stickerType(source.source.readPointer(), moduleVerified().base, 0x954a698)) {
  return { path: '', prepared: false };
 }
 return prepareStickerResource(source);
});
