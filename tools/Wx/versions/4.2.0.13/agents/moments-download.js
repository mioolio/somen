/** Boundary: private 4.2.0.13 native SNS original-image acquisition.
 * Appended after contacts.js, moments.js and moments-resource.js. Uses the same
 * native coroutine executor as the client UI; never called during script load. */
Object.assign(PREFIX, {
 '312bf80': '55 56 57 48 81 ec 90 00 00 00 48 8d ac 24 80 00 00 00',
 '589ea90': '55 41 56 56 57 53 48 81 ec c0 00 00 00 48 8d ac 24 80 00 00 00',
 '2c87c0': '48 8b 41 10 c3',
});

function momentsImageDownload(input) {
 if (!binding || runtimeBlocked) throw Error('E_READ_NOT_READY');
 if (typeof input?.contactId !== 'string' || !input.contactId) throw Error('E_MOMENTS_CONTACT');
 if (!/^\d{1,20}$/.test(String(input.postId)) || !Number.isInteger(input.mediaIndex) || input.mediaIndex < 0) throw Error('E_MOMENTS_IMAGE_SOURCE');
 return queue(() => {
  verifyAccount();
  const download = fn(0x589ea90, 'pointer', ['pointer', 'pointer', 'pointer', 'uint32', 'int']);
  const size = fn(0x2c87c0, 'uint64', ['pointer']);
  const owner = pair(), registry = pair(), service = pair(), imageService = pair(), post = pair(), source = pair(), result = pair();
  let retained = false, transferred = false;
  try {
   fn(0x47220, 'pointer', ['pointer'])(owner);
   fn(0x384e40, 'pointer', ['pointer', 'pointer'])(owner.readPointer(), registry);
   fn(0x10b2810, 'pointer', ['pointer', 'pointer'])(registry.readPointer(), service);
   fn(0x310e5a0, 'pointer', ['pointer', 'pointer', 'uint64'])(service.readPointer(), post, uint64(input.postId));
   const item = readable(post.readPointer(), 0x390, 'moment-download-post');
   const author = text(item.add(0x190), 256, 'moment-download-author') || text(item.add(8), 256, 'moment-download-username');
   if (author !== input.contactId || item.readU64().toString() !== input.postId) throw Error('E_MOMENT_IDENTITY');
   const content = readable(item.add(0x300).readPointer(), 0x128, 'moment-download-content');
   const vector = content.add(0x118), media = momentsVector(vector, 'moment-download-media')[input.mediaIndex];
   if (!media || media.readU64().toString() !== input.postId || text(media.add(8), 256, 'moment-download-id') !== input.mediaId) throw Error('E_MOMENTS_IMAGE_SOURCE');
   if (input.kind === 'video' && media.add(0x28).readU32() !== 6) throw Error('E_MOMENTS_MEDIA_TYPE');
   if (readable(media.add(0x3b0), 1, 'moment-download-extension').readU8() !== 0) throw Error('E_MOMENTS_IMAGE_UNSUPPORTED');
   fn(0x312bf80, 'pointer', ['pointer', 'pointer'])(registry.readPointer(), imageService);
   const borrowed = vector.readPointer().add(input.mediaIndex * 16), control = borrowed.add(8).readPointer();
   source.writePointer(media); source.add(8).writePointer(control);
   if (!control.isNull()) { momentsRetain(control); retained = true; }
   verifyAccount();
   // UI 4162c90 uses image type 2 and scene 200; 589ed90 selects the
   // video task at type 3, whose cache path is built at 6b8334a.
   transferred = true;
   download(imageService.readPointer(), result, source, input.kind === 'video' ? 3 : 2, 200);
   const buffer = result.readPointer(), byteLength = buffer.isNull() ? 0 : size(buffer).toNumber();
   verifyAccount();
   return { downloaded: byteLength > 0, byteLength };
  } finally {
   releaseMany([result, ...(retained && !transferred ? [source] : []), post, imageService, service, registry, owner]);
  }
 });
}
rpc.exports.momentsImageDownload = input => readRequest(() => momentsImageDownload(input));
