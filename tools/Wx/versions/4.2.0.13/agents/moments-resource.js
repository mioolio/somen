/** Boundary: share the freshly returned SNS detail item's media with its
 * native download task. Private account credentials decode only its output. */
PREFIX['388ad0'] = '41 57 41 56 56 57 53 48 83 ec 40 48 89 d6 48 89 cb';
PREFIX['8edb0'] = '55 56 57 53 48 81 ec 18 02 00 00 48 8d ac 24 80 00 00 00';

rpc.exports.momentsDownloadRoot = () => readRequest(() => queue(() => {
 verifyAccount();
 const root = Memory.alloc(32);
 // The SNS finalizer's path guard 90b60 accepts this native app root.
 fn(0x8edb0, 'pointer', ['pointer', 'uint32'])(root, 0);
 try { return nativeWidePath(root, 'moments-output-root'); }
 finally { fn(0x7a60, 'void', ['pointer'])(root); }
}));

let momentsRetainCode, momentsRetainFunction;
function momentsRetain(control) {
 if (!momentsRetainFunction) {
  momentsRetainCode = Memory.alloc(Process.pageSize);
  // Atomic increment used by the client when passing a copied shared owner.
  Memory.protect(momentsRetainCode, Process.pageSize, 'rwx');
  momentsRetainCode.writeByteArray([0xf0, 0xff, 0x41, 0x08, 0xc3]);
  Memory.protect(momentsRetainCode, Process.pageSize, 'r-x');
  momentsRetainFunction = new NativeFunction(momentsRetainCode, 'void', ['pointer'], 'win64');
 }
 momentsRetainFunction(control);
}

function momentsCopyOwner(out, borrowed) {
 const value = borrowed.readPointer(), control = borrowed.add(8).readPointer();
 if (!control.isNull()) momentsRetain(control);
 out.writePointer(value); out.add(8).writePointer(control);
}

function momentsDownloadMedia(item, input) {
 const content = readable(item.add(0x300).readPointer(), 0x128, 'moment-download-content');
 const vector = content.add(0x118), media = momentsVector(vector, 'moment-download-media')[input.mediaIndex];
 if (!media || media.isNull()) throw Error('E_MOMENTS_IMAGE_SOURCE');
 readable(media, 0x3b8, 'moment-download-item');
 if (media.readU64().toString() !== input.postId || text(media.add(8), 256, 'moment-download-id') !== input.mediaId) throw Error('E_MOMENTS_IMAGE_SOURCE');
 if (media.add(0x28).readU32() !== (input.kind === 'video' ? 6 : 2)) throw Error('E_MOMENTS_MEDIA_TYPE');
 if (media.add(0x3b0).readU8() !== 0) throw Error('E_MOMENTS_IMAGE_UNSUPPORTED');
 return { media, owner: vector.readPointer().add(input.mediaIndex * 16) };
}

function momentsOutputCredentials(account) {
 const key = Memory.alloc(32);
 fn(0x388ad0, 'pointer', ['pointer', 'pointer'])(account, key);
 try {
  const keyLength = key.add(16).readU64().toNumber(), keyCapacity = key.add(24).readU64().toNumber();
  if (keyLength < 16 || keyCapacity < keyLength) throw Error('E_MOMENTS_IMAGE_KEY');
  const keyData = readable(key.readPointer(), 16, 'moment-image-key');
  const aesKey = Array.from(new Uint8Array(keyData.readByteArray(16)));
  const accountNumber = account.add(0x40).readU32(); let xorKey = 0;
  for (let shift = 0; shift < 4; shift++) {
   xorKey = (accountNumber >>> shift) & 255;
   if (xorKey) break;
  }
  return { aesKey, xorKey };
 } finally { fn(0x2010, 'void', ['pointer'])(key); }
}
