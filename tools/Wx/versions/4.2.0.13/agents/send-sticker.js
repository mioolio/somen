/** Boundary: GUI-thread type-47 submission using an existing native Wrap and an explicit bound recipient.
 * The native batch-acceptance result is observed; UI invocation alone is not a receipt.
 * Qt slots, the observer and atomic retain code stay resident with the owning script. */
Object.assign(PREFIX, {
 '1c46630': '55 41 57 41 56 56 57 53 48 81 ec a8 03 00 00 48 8d ac 24 80 00 00 00 0f',
});
let stickerAcceptanceListener, stickerRetainCode, stickerRetainFunction;
const stickerPending = new Set();
function stickerTrace(phase, error) {
 if (error) imageRuntimeBlocked = true;
 const frame = error ? String(error.stack || '').match(/\/somen-send\.js:(\d+)(?::(\d+))?/) : null;
 send({ type: error ? 'native.sticker-error' : 'native.sticker-phase', phase,
  ...(error ? { code: 'STICKER_NATIVE_OPERATION_FAILED' } : {}),
  ...(frame ? { lineNumber: Number(frame[1]), columnNumber: Number(frame[2] || 0) } : {}) });
}
function stickerRetain(control) {
 if (!stickerRetainFunction) {
  stickerRetainCode = Memory.alloc(Process.pageSize);
  // The exact MSVC shared-owner increment used by this version's native UI slot:
  // lock inc dword ptr [rcx+8]; ret. No C++ object is fabricated or copied bytewise.
  Memory.protect(stickerRetainCode, Process.pageSize, 'rwx');
  stickerRetainCode.writeByteArray([0xf0, 0xff, 0x41, 0x08, 0xc3]);
  Memory.protect(stickerRetainCode, Process.pageSize, 'r-x');
  stickerRetainFunction = new NativeFunction(stickerRetainCode, 'void', ['pointer'], 'win64');
 }
 stickerRetainFunction(control);
}
function stickerFinish(entry, status) {
 if (entry.status !== 'executing') return;
 clearTimeout(entry.timer); stickerPending.delete(entry);
 entry.status = status; entry.completedAt = new Date().toISOString();
 entry.receipt = { requestId: entry.requestId, status, native: true, nativeEntryCalled: entry.nativeEntryCalled,
  type: 'sticker', messageType: 47, deliveryConfirmed: false, observed: entry.observed };
 if (status === 'unknown') imageRuntimeBlocked = true;
 entry.resolve(entry.receipt);
}
function stickerObserveAcceptance() {
 if (stickerAcceptanceListener) return;
 // This is an observation point, not a called entry. Earlier resident observers
 // may already patch its prologue; the host pins the on-disk DLL hash and ABI.
 stickerAcceptanceListener = Interceptor.attach(moduleVerified().base.add(0x17edf80), {
  onEnter(args) {
   try {
    if (!stickerPending.size) return;
    const current = [...stickerPending][0];
    current.observed.calls++;
    if (current.observed.calls === 1) stickerTrace('batch-entry');
    // These are the callee's live ABI parameters. Frida may cloak their backing
    // stack range, so range enumeration is not a validity test for this vector.
    const vector = args[2], first = vector.readPointer(), end = vector.add(8).readPointer();
    if (first.isNull() || !end.equals(first.add(16))) return;
    const message = first.readPointer();
    if (message.add(0x118).readU32() !== 47) return;
    current.observed.type47++;
    if (text(message.add(0xb0)) !== binding.chatId) return;
    current.observed.target++;
    const model = message.add(0x758).readPointer();
    const entry = [...stickerPending].find(value => value.status === 'executing' && value.model === model.toString());
    if (!entry) return;
    current.observed.model++;
    stickerVerifyAccount(); this.entry = entry; this.result = args[1];
   } catch (error) { stickerTrace('batch-observe', error); }
  },
  onLeave() {
   if (!this.entry) return;
   try {
    const accepted = this.result.readU8() === 1;
    this.entry.observed.accepted = accepted;
    stickerTrace(accepted ? 'batch-accepted' : 'batch-unconfirmed');
    stickerFinish(this.entry, accepted ? 'submitted' : 'unknown');
   }
   catch (error) { stickerTrace('batch-observe', error); stickerFinish(this.entry, 'unknown'); }
  },
 });
 Interceptor.flush();
}
async function sendSticker(input) {
 validateRequest(input, 'sticker');
 try {
  await queue(isCancelled => {
   const task = currentTask();
   try { verifySendTarget(isCancelled); }
   finally { release(task); }
  });
 } catch {
  // The contact proof runs before any observer, GUI slot or submission.
  return { requestId: input.requestId, status: 'failed', nativeEntryCalled: false, deliveryConfirmed: false, messageType: 47 };
 }
 stickerObserveAcceptance();
 const entry = { requestId: input.requestId, status: 'executing', nativeEntryCalled: false, createdAt: new Date().toISOString(),
  observed: { calls: 0, type47: 0, target: 0, model: 0, accepted: false } };
 requests.set(input.requestId, entry); stickerPending.add(entry);
 const receipt = new Promise(resolve => { entry.resolve = resolve; });
 entry.timer = setTimeout(() => stickerFinish(entry, entry.nativeEntryCalled ? 'unknown' : 'failed'), 12000);
 try {
  stickerTrace('gui-queued');
  await stickerOnGui(() => {
   if (entry.status !== 'executing') return;
   const inputView = stickerInputView(), source = stickerWrap(input.key);
   if (!source) throw Error('E_STICKER_NOT_FOUND');
   const wrap = stickerPointer(source), control = stickerPointer(source.add(8));
   entry.model = stickerPointer(wrap.add(0x10)).toString();
   const payload = pair(), recipient = Memory.alloc(32);
   let constructed = false, transferred = false;
   try {
    fn(0x88ad0, 'pointer', ['pointer', 'pointer'])(recipient, Memory.allocUtf8String(binding.chatId)); constructed = true;
    stickerVerifyAccount();
    stickerRetain(control); payload.writePointer(wrap); payload.add(8).writePointer(control);
    entry.nativeEntryCalled = true; transferred = true;
    stickerTrace('ui-submit');
    fn(0x1c46630, 'void', ['pointer', 'pointer', 'pointer'])(inputView, payload, recipient);
    stickerTrace('ui-returned');
   } finally {
    // The full native entry consumes the retained by-value payload; never release it twice.
    if (!transferred && !payload.readPointer().isNull()) release(payload);
    if (constructed) fn(0x2010, 'void', ['pointer'])(recipient);
   }
  });
 } catch (error) { entry.error = String(error); stickerTrace('send-sticker', error); stickerFinish(entry, entry.nativeEntryCalled ? 'unknown' : 'failed'); }
 return receipt;
}
