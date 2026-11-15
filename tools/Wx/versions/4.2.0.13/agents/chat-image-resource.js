/** Boundary: 4.2.0.13 image identities from history XML and current-account local V2 credentials.
 * URLs, raw XML, cache paths and credentials stay inside the private reader. */
PREFIX['3888e0'] = '55 56 48 81 ec 78 01 00 00 48 8d ac 24 80 00 00 00';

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

rpc.exports.chatImageCredentials = () => readRequest(() => queue(() => {
 if (!binding || runtimeBlocked) throw Error('E_READ_NOT_READY');
 verifyAccount();
 const cacheRoot = currentAccountStickerCacheRoot();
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
  verifyAccount();
  return { cacheRoot, aesKey, xorKey };
 } finally {
  try { if (keyConstructed) fn(0x2010, 'void', ['pointer'])(key); }
  finally { release(owner); }
 }
}));
