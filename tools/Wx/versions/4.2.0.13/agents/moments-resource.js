/** Boundary: exact-version, current-account cached SNS image source lookup.
 * Returns paths and V2 credentials only to the private native worker. It never
 * creates directories, downloads, changes a post, or performs an interaction. */
Object.assign(PREFIX, {
 '444b940': '55 41 57 41 56 41 55 41 54 56 57 53 48 81 ec b8 01 00 00',
 '388ad0': '41 57 41 56 56 57 53 48 83 ec 40 48 89 d6 48 89 cb',
});
let momentsRetainCode, momentsRetainFunction;
function momentsRetain(control) {
 if (!momentsRetainFunction) {
  momentsRetainCode = Memory.alloc(Process.pageSize);
  // Same atomic shared-owner increment used by the native caller before 444b940.
  Memory.protect(momentsRetainCode, Process.pageSize, 'rwx');
  momentsRetainCode.writeByteArray([0xf0, 0xff, 0x41, 0x08, 0xc3]);
  Memory.protect(momentsRetainCode, Process.pageSize, 'r-x');
  momentsRetainFunction = new NativeFunction(momentsRetainCode, 'void', ['pointer'], 'win64');
 }
 momentsRetainFunction(control);
}

function momentsImageSource(input) {
 if (!binding || runtimeBlocked) throw Error('E_READ_NOT_READY');
 if (typeof input?.contactId !== 'string' || !input.contactId) throw Error('E_MOMENTS_CONTACT');
 if (!/^\d{1,20}$/.test(String(input.postId)) || !Number.isInteger(input.mediaIndex) || input.mediaIndex < 0) throw Error('E_MOMENTS_IMAGE_SOURCE');
 if (!['preview', 'content', 'video'].includes(input.kind)) throw Error('E_MOMENTS_IMAGE_SOURCE');
 return queue(() => {
  verifyAccount();
  const buildPath = fn(0x444b940, 'pointer', ['pointer', 'pointer', 'uint32', 'bool']);
  const readKey = fn(0x388ad0, 'pointer', ['pointer', 'pointer']);
  const owner = pair(), registry = pair(), service = pair(), post = pair(), source = pair();
  const path = Memory.alloc(32), key = Memory.alloc(32);
  let pathConstructed = false, keyConstructed = false;
  try {
   fn(0x47220, 'pointer', ['pointer'])(owner);
   fn(0x384e40, 'pointer', ['pointer', 'pointer'])(owner.readPointer(), registry);
   fn(0x10b2810, 'pointer', ['pointer', 'pointer'])(registry.readPointer(), service);
   fn(0x310e5a0, 'pointer', ['pointer', 'pointer', 'uint64'])(service.readPointer(), post, uint64(input.postId));
   const item = readable(post.readPointer(), 0x390, 'moment-image-post');
   const author = text(item.add(0x190), 256, 'moment-image-author') || text(item.add(8), 256, 'moment-image-username');
   if (author !== input.contactId || item.readU64().toString() !== input.postId) throw Error('E_MOMENT_IDENTITY');
   const content = readable(item.add(0x300).readPointer(), 0x128, 'moment-image-content');
   const vector = content.add(0x118), media = momentsVector(vector, 'moment-image-media')[input.mediaIndex];
   if (!media || media.readU64().toString() !== input.postId || text(media.add(8), 256, 'moment-image-id') !== input.mediaId) throw Error('E_MOMENTS_IMAGE_SOURCE');
   if (input.kind === 'video' && media.add(0x28).readU32() !== 6) throw Error('E_MOMENTS_MEDIA_TYPE');
   // The extension branch calls 444d7b0 without forwarding the no-mkdir flag.
   if (readable(media.add(0x3b0), 1, 'moment-image-extension').readU8() !== 0) throw Error('E_MOMENTS_IMAGE_UNSUPPORTED');
   const borrowed = vector.readPointer().add(input.mediaIndex * 16), control = borrowed.add(8).readPointer();
   source.writePointer(media); source.add(8).writePointer(control);
   momentsRetain(control);
   // 444b940 consumes this extra shared owner. R9=0 selects path lookup without mkdir.
   buildPath(path, source, input.kind === 'preview' ? 6 : input.kind === 'video' ? 3 : 2, 0); pathConstructed = true;
   const length = path.add(16).readU64().toNumber(), capacity = path.add(24).readU64().toNumber();
   const pathData = capacity < 8 ? path : readable(path.readPointer(), (length + 1) * 2, 'moment-image-path');
   const value = pathData.readUtf16String(length);
   readKey(owner.readPointer(), key); keyConstructed = true;
   const keyLength = key.add(16).readU64().toNumber(), keyCapacity = key.add(24).readU64().toNumber();
   if (keyLength < 16) throw Error('E_MOMENTS_IMAGE_KEY');
   const keyData = keyCapacity < 16 ? key : readable(key.readPointer(), 16, 'moment-image-key');
   const aesKey = Array.from(new Uint8Array(keyData.readByteArray(16)));
   // 3888e0 -> owner VT+10 (388020) reads owner+40; first nonzero low byte of shifts 0..3.
   const accountNumber = owner.readPointer().add(0x40).readU32(); let xorKey = 0;
   for (let shift = 0; shift < 4; shift++) { xorKey = (accountNumber >>> shift) & 255; if (xorKey) break; }
   verifyAccount();
   return { path: value, aesKey, xorKey };
  } finally {
   try { if (keyConstructed) fn(0x2010, 'void', ['pointer'])(key); }
   finally { try { if (pathConstructed) fn(0x7a60, 'void', ['pointer'])(path); }
    finally { releaseMany([post, service, registry, owner]); } }
  }
 });
}
rpc.exports.momentsImageSource = input => readRequest(() => momentsImageSource(input));
