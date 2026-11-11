/** Boundary: exact 4.2.0.13 received sticker history and capture; no send/add RPC. */
rpc.exports.receivedStickers = input => readRequest(async () => {
 stickerAddQueryStart(input.contactId);
 let result, capture;
 try { result = await history({ to: input.contactId, limit: input.limit || 50, stickersOnly: true }); }
 finally { capture = stickerAddQueryEnd(); }
 return { pid: result.pid, generation: result.generation, contactId: result.chatId,
  capture,
  items: await Promise.all(result.messages.filter(row => row.type === '47' && row.senderUsername === input.contactId)
   .map(async row => ({ serverId: row.serverId, createTime: row.createTime,
    ...await stickerAddSourceInfo(input.contactId, row.serverId) }))) };
});
