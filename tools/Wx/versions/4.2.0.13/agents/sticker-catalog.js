/** Boundary: prepared-account read-only sticker RPC; cache helpers are provided by sticker-ui.js. */
Object.assign(PREFIX, {
 'f17f80': '55 56 57 48 83 ec 40 48 8d 6c 24 40 48 c7 45 f8 fe ff ff ff',
 '1000110': 'e9 eb f2 ff ff',
 'ffe210': '48 89 c8 0f 57 c0 0f 11 01 c7 41 10 00 00 00 00 c3',
 'ffe320': '48 8b 09 48 85 c9 0f 85 24 92 6a 06 c3',
});
function stickerPreviewDirectories() {
 const root = currentAccountEmoticonRoot(), base = moduleVerified().base;
 return root ? [0xbd23938, 0xbd23918].map(rva => `${root}\\${text(base.add(rva), 260)}`) : [];
}
rpc.exports.stickers = () => readRequest(async () => {
 if (!binding || runtimeBlocked) throw Error('E_READ_NOT_READY');
 return stickerOnGui(() => {
  const captured = binding;
  stickerVerifyAccount();
  const directories = stickerPreviewDirectories();
  const items = stickerCatalogItems().map(item => ({ ...item,
   previewPaths: item.md5 ? directories.map(directory => `${directory}\\${item.md5.slice(0, 2)}\\${item.md5}`) : [] }));
  stickerVerifyAccount();
  if (binding !== captured) throw Error('E_ACCOUNT_CHANGED');
  return { items, threadId: Process.getCurrentThreadId() };
 });
});
// Private worker RPC: only the account's native decoder receives the credential.
// Input is a cache file already selected by the host's opaque catalog mapping.
rpc.exports.decodeStickerPreview = bytes => readRequest(() => queue(() => {
 verifyAccount();
 const key = Memory.alloc(32), output = Memory.alloc(24), source = Memory.alloc(bytes.length);
 let keyConstructed = false, outputConstructed = false;
 try {
  source.writeByteArray(bytes);
  fn(0xf17f80, 'pointer', ['pointer'])(key); keyConstructed = true;
  const keyLength = key.add(16).readU64().toNumber();
  if (!keyLength) throw Error('E_STICKER_PREVIEW_KEY');
  fn(0xffe210, 'pointer', ['pointer'])(output); outputConstructed = true;
  const keyData = key.add(24).readU64().compare(16) < 0 ? key : key.readPointer();
  const code = fn(0x1000110, 'int', ['pointer', 'int', 'pointer', 'pointer', 'int'])(source, bytes.length, output, keyData, keyLength);
  if (code !== 0) throw Error('E_STICKER_PREVIEW_DECODE');
  const result = Array.from(new Uint8Array(output.readPointer().readByteArray(output.add(8).readU32())));
  verifyAccount(); return result;
 } finally {
  try { if (outputConstructed) fn(0xffe320, 'void', ['pointer'])(output); }
  finally { if (keyConstructed) fn(0x2010, 'void', ['pointer'])(key); }
 }
}));
