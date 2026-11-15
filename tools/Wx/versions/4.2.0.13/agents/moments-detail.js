/** Boundary: exact 4.2.0.13 read-only detail request for a single archived post. */
PREFIX['310c0b0'] = '55 41 57 41 56 41 55 41 54 56 57 53 48 81 ec d8 02 00 00';

function momentsDetail({ postId, author }) {
 if (!binding || runtimeBlocked) throw Error('E_READ_NOT_READY');
 if (!/^\d{1,20}$/.test(postId) || BigInt(postId) > 18446744073709551615n) throw Error('E_MOMENTS_ID');
 return queue(() => {
  verifyAccount();
  const owner = pair(), registry = pair(), service = pair(), result = Memory.alloc(0x38);
  let constructed = false;
  try {
   fn(0x47220, 'pointer', ['pointer'])(owner);
   fn(0x384e40, 'pointer', ['pointer', 'pointer'])(owner.readPointer(), registry);
   fn(0x10b2810, 'pointer', ['pointer', 'pointer'])(registry.readPointer(), service);
   result.writeByteArray(new Uint8Array(0x38));
   // Native caller 4135691 passes no extra options. The CGI awaits its own task.
   fn(0x310c0b0, 'pointer', ['pointer', 'pointer', 'uint64', 'bool'])(service.readPointer(), result, uint64(postId), 0);
   constructed = true;
   verifyAccount();
   const type = result.readS32(), code = result.add(4).readS32(), message = momentsResultText(result.add(8));
   const wrapper = result.add(0x28).readPointer();
   if (type !== 0 || code !== 0 || wrapper.isNull()) return { type, code, message, available: false };
   const item = readable(wrapper, 16, 'moment-detail-owner').readPointer();
   if (item.isNull()) return { type, code, message, available: false };
   readable(item, 0x390, 'moment-detail');
   const currentAuthor = text(item.add(0x190), 256, 'moment-author') || text(item.add(8), 256, 'moment-username');
   if (item.readU64().toString() !== postId || currentAuthor !== author) return { type, code, message, available: false };
   const likes = momentsSocial(item.add(0x50));
   return { type, code, message, available: true, likes, likedBySelf: likes.some(like => like.author === binding.self) };
  } finally {
   try {
    if (constructed) {
     try { release(result.add(0x28)); }
     finally { fn(0x2010, 'void', ['pointer'])(result.add(8)); }
    }
   } finally { releaseMany([service, registry, owner]); }
  }
 });
}

rpc.exports.momentsDetail = input => readRequest(() => momentsDetail(input));
