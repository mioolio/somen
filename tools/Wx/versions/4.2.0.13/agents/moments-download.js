/** Boundary: download ordinary SNS media from a fresh exact-version detail
 * reply into the private worker's per-request path. No client UI or media cache read. */
Object.assign(PREFIX, {
 '312bf80': '55 56 57 48 81 ec 90 00 00 00 48 8d ac 24 80 00 00 00',
 '589ed90': '55 56 48 83 ec 68 48 8d 6c 24 60 48 c7 45 00 fe ff ff ff',
 '589ee80': '55 41 56 56 57 53 48 81 ec a0 00 00 00 48 8d ac 24 80 00 00 00',
 '2b0be50': '89 91 d0 01 00 00 44 89 81 d4 01 00 00 c3',
 '2c87c0': '48 8b 41 10 c3',
 'a0d50': '41 56 56 57 53 48 83 ec 28 48 b8 fe ff ff ff ff ff ff 7f',
 '9b650': '56 57 48 83 ec 28 48 39 d1 0f 84 93 00 00 00',
 '6b7ff7c': '90 48 8d 8d 00 01 00 00 48 8d 9d 20 01 00 00',
 '6b8334f': '90 48 89 f9 e8 d8 3b 82 f9 90 89 c3',
 '6b83867': '90 48 8d 8d 50 06 00 00 48 8d 95 f0 07 00 00',
});

function momentsDownloadPathHook(task, addressRva, frameOffset, movePath, path) {
 // The exact path-builder continuation carries the task in RSI and the owned
 // stack wstring in RAX. Replace only this operation's live destination.
 fn(addressRva, 'void', []);
 const state = { redirected: false, listener: null };
 state.listener = Interceptor.attach(moduleVerified().base.add(addressRva), function () {
  const { rsi, rax, rbp } = this.context;
  if (state.redirected || !rsi.equals(task) || !rax.equals(rbp.add(frameOffset))) return;
  movePath(rax, path);
  state.redirected = true;
 });
 return state;
}

function momentsImageDownload(input) {
 if (!binding || runtimeBlocked) throw Error('E_READ_NOT_READY');
 if (typeof input?.contactId !== 'string' || !input.contactId) throw Error('E_MOMENTS_CONTACT');
 if (!/^\d{1,20}$/.test(input.postId) || BigInt(input.postId) > 18446744073709551615n) throw Error('E_MOMENTS_ID');
 if (!Number.isInteger(input.mediaIndex) || input.mediaIndex < 0 || typeof input.mediaId !== 'string' || !input.mediaId) throw Error('E_MOMENTS_IMAGE_SOURCE');
 if (!['preview', 'content', 'video'].includes(input.kind)) throw Error('E_MOMENTS_MEDIA_TYPE');
 if (typeof input.scratchPath !== 'string' || !/^[a-z]:\\/i.test(input.scratchPath) || input.scratchPath.includes('\0')) throw Error('E_MOMENTS_IMAGE_PATH');
 return queue(() => {
  verifyAccount();
  const factory = fn(0x589ed90, 'pointer', ['pointer', 'pointer', 'uint32', 'uint32', 'int']);
  const download = fn(0x589ee80, 'pointer', ['pointer', 'pointer', 'pointer', 'pointer']);
  const dimensions = fn(0x2b0be50, 'void', ['pointer', 'uint32', 'uint32']);
  const size = fn(0x2c87c0, 'uint64', ['pointer']);
  const wideString = fn(0xa0d50, 'pointer', ['pointer', 'pointer', 'uint64']);
  const movePath = fn(0x9b650, 'pointer', ['pointer', 'pointer']);
  const destroyPath = fn(0x7a60, 'void', ['pointer']);
  const owner = pair(), registry = pair(), service = pair(), imageService = pair(), source = pair(), task = pair(), job = pair(), result = pair();
  const detail = Memory.alloc(0x38), path = Memory.alloc(32), taskPath = Memory.alloc(32), partPath = Memory.alloc(32);
  let hasDetail = false, hasPath = false, hasTaskPath = false, hasPartPath = false, sourceTransferred = false, jobTransferred = false, videoPath, transferPath;
  try {
   fn(0x47220, 'pointer', ['pointer'])(owner);
   fn(0x384e40, 'pointer', ['pointer', 'pointer'])(owner.readPointer(), registry);
   fn(0x10b2810, 'pointer', ['pointer', 'pointer'])(registry.readPointer(), service);
   momentsReadNativeDetail(service.readPointer(), detail, input.postId);
   hasDetail = true;
   verifyAccount();
   const item = momentsDetailItem(detail, input.postId, input.contactId);
   if (!item) throw Error('E_MOMENT_IDENTITY');
   const { media, owner: mediaOwner } = momentsDownloadMedia(item, input);
   const credentials = momentsOutputCredentials(owner.readPointer());
   fn(0x312bf80, 'pointer', ['pointer', 'pointer'])(registry.readPointer(), imageService);
   const scratch = Memory.allocUtf16String(input.scratchPath);
   const partial = input.scratchPath + '.part';
   wideString(path, scratch, input.scratchPath.length); hasPath = true;
   wideString(taskPath, scratch, input.scratchPath.length); hasTaskPath = true;
   wideString(partPath, Memory.allocUtf16String(partial), partial.length); hasPartPath = true;
   const video = input.kind === 'video', type = video ? 3 : 2;
   momentsCopyOwner(source, mediaOwner);
   sourceTransferred = true;
   factory(task, source, type, type, 200);
   const taskObject = task.readPointer();
   const vtable = moduleVerified().base.add(video ? 0x9dcbd78 : 0x9dcae88);
   if (!taskObject.readPointer().equals(vtable)) throw Error('E_MOMENTS_MEDIA_TASK');
   dimensions(taskObject, media.add(0x39c).readU32(), media.add(0x3a0).readU32());
   if (video) videoPath = momentsDownloadPathHook(taskObject, 0x6b8334f, 0x630, movePath, taskPath);
   else movePath(taskObject.add(0x268), taskPath);
   transferPath = video
    ? momentsDownloadPathHook(taskObject, 0x6b83867, 0x650, movePath, partPath)
    : momentsDownloadPathHook(taskObject, 0x6b7ff7c, 0x100, movePath, partPath);
   Interceptor.flush();
   verifyAccount();
   // 589ea90 normally checks the regular media path first. Submit the same
   // native task and wait for its result with the new output path instead.
   momentsCopyOwner(job, task);
   jobTransferred = true;
   download(imageService.readPointer(), result, job, path);
   verifyAccount();
   const buffer = result.readPointer(), byteLength = buffer.isNull() ? 0 : size(buffer).toNumber();
   if (!byteLength || !transferPath.redirected || (video && !videoPath.redirected)) return { downloaded: false, byteLength: 0 };
   return { downloaded: true, byteLength, path: input.scratchPath, ...credentials };
  } finally {
   transferPath?.listener.detach();
   videoPath?.listener.detach();
   try {
    try { if (hasPartPath) destroyPath(partPath); }
    finally {
     try { if (hasTaskPath) destroyPath(taskPath); }
     finally { if (hasPath) destroyPath(path); }
    }
   } finally {
    try { if (hasDetail) momentsDestroyDetail(detail); }
    finally { releaseMany([result, ...(jobTransferred ? [] : [job]), task, ...(sourceTransferred ? [] : [source]), imageService, service, registry, owner]); }
   }
  }
 });
}
rpc.exports.momentsImageDownload = input => readRequest(() => momentsImageDownload(input));
