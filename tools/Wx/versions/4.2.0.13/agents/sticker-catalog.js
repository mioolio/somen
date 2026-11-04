/** Boundary: prepared-account read-only sticker RPC; cache helpers are provided by sticker-ui.js. */
rpc.exports.stickers = () => readRequest(async () => {
 if (!binding || runtimeBlocked) throw Error('E_READ_NOT_READY');
 return stickerOnGui(() => {
  const captured = binding;
  stickerVerifyAccount();
  const items = stickerCatalogItems();
  stickerVerifyAccount();
  if (binding !== captured) throw Error('E_ACCOUNT_CHANGED');
  return { items, threadId: Process.getCurrentThreadId() };
 });
});
