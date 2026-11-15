/** Boundary: 4.2.0.13 received-message models and native favorite addition.
 * History records are borrowed inside the query; the native DTO factory
 * creates independent shared owners. Native model owners and async job observers stay resident.
 * The host maps an opaque sourceId to contactId/serverId; no MD5 or pointer input. */
Object.assign(PREFIX, {
 '23a7a00': '55 41 56 56 57 53 48 81 ec a0 01 00 00 48 8d ac 24 80 00 00 00 48 c7 85',
 '20fce90': '41 56 56 57 53 48 81 ec a8 00 00 00 48 89 d6 49 8b 40 08 48 85 c0 74 0a',
 '1aa490': '55 41 57 41 56 41 55 41 54 56 57 53 48 81 ec 18 02 00 00 48 8d ac 24 80',
 '42f9250': '55 41 57 41 56 56 57 53 48 81 ec 28 01 00 00 48 8d ac 24 80 00 00 00 48',
 '1a5f10': '48 89 c8 48 8b 0c 24 48 89 10 4c 89 40 08 44 89 48 10 48 89 48 18 c3',
});
const stickerAddSources = new Map(), stickerAddOwners = new Set(), stickerAddJobs = new Map();
let stickerAddQuery = null, stickerAddCaptureListener = null, stickerAddJobListener = null, stickerAddResultListener = null;
let stickerAddHistoryInvocation = null;
let stickerAddPending = null;
function stickerAddSourceKey(contactId, serverId) { return contactId + ':' + serverId; }
function stickerHistoryCaptureSite() {
 const base = moduleVerified().base;
 // The converter preserves rdi (typed input), r14 (record) and rbx (account).
 // At 56e613c both vector append branches have completed. 56e611c advances
 // end by 0xc0; 56e6136 grows the same rbp+0x278 vector and imports this DTO.
 const sites = [
  { rva: 0x56e5fb8, bytes: '90 48 8b 95 80 02 00 00 48 3b 95 88 02 00 00 0f 84 63 01 00 00', output: context => context.r13 },
  { rva: 0x56e613c, bytes: '80 bd f8 01 00 00 01 75 45 48 8b 85 f0 01 00 00 48 83 f8 10', output(context) {
   const { begin, count } = vector(context.rbp.add(0x278), 0xc0, 200, 'sticker-history-messages');
   return count ? begin.add((count - 1) * 0xc0) : null;
  } },
 ];
 for (const site of sites) {
  const address = base.add(site.rva), expected = site.bytes.split(' ').map(byte => parseInt(byte, 16));
  if (!Process.findRangeByAddress(address)?.protection.includes('x')) continue;
  const actual = new Uint8Array(address.readByteArray(expected.length));
  if (actual.length === expected.length && actual.every((byte, index) => byte === expected[index])) {
   return { address, output: site.output };
  }
 }
 throw Error('E_PROLOGUE:56e5fb8');
}
function withStickerAddHistoryCapture(input, typed, invoke) {
 const query = stickerAddQuery;
 if (!query || !input.stickersOnly || input.to !== query.contactId) return invoke();
 const previous = stickerAddHistoryInvocation;
 stickerAddHistoryInvocation = { query, typed, threadId: Process.getCurrentThreadId() };
 try { return invoke(); }
 finally { stickerAddHistoryInvocation = previous; }
}
function stickerAddQueryStart(contactId, { serverId: messageId, sender = contactId } = {}) {
 if (stickerAddQuery) throw Error('E_STICKER_CAPTURE_PENDING');
 const query = { contactId, sender, messageId, captured: 0, records: 0, parsed: 0, errors: 0 };
 if (!stickerAddCaptureListener) {
  const { address, output } = stickerHistoryCaptureSite();
  stickerAddCaptureListener = Interceptor.attach(address, function () {
   const invocation = stickerAddHistoryInvocation, query = stickerAddQuery;
   if (!invocation || invocation.query !== query || invocation.threadId !== this.threadId) return;
   const { rdi: typed, r14: record, rbx: account } = this.context;
   try {
    if (!typed.equals(invocation.typed) || record.add(12).readU32() !== 47) return;
    const serverId = record.add(0x148).readU64().toString();
    if ((query.messageId && serverId !== query.messageId) || text(account) !== binding.self) return;
    const dto = output(this.context);
    if (!dto || dto.readU64().toString() !== serverId || dto.add(8).readU64().toString() !== '47' ||
        dto.add(0x20).readU64().toString() !== String(record.add(0x164).readU32()) || text(dto.add(0x50)) !== query.sender) return;
    query.records++;
    const key = stickerAddSourceKey(query.contactId, serverId);
    if (stickerAddSources.has(key)) return;
    // The converter populated the record's native message type. The history
    // vector still holds the record while the factory takes its own ownership.
    if (record.add(0x288).readPointer().isNull()) return;
    query.parsed++;
    const source = pair();
    fn(0x23a7a00, 'pointer', ['pointer', 'pointer'])(source, record);
    if (source.readPointer().isNull()) return;
    const retained = { source, contactId: query.contactId, serverId, generation: binding.generation };
    stickerAddSources.set(key, retained); stickerAddOwners.add(retained); query.captured++;
   } catch { query.errors++; }
  });
  Interceptor.flush();
 }
 stickerAddQuery = query;
 return query;
}
function stickerAddQueryEnd() {
 const { sender, messageId, ...capture } = stickerAddQuery;
 stickerAddQuery = null;
 // The converter callback has returned and no longer borrows a history record.
 // Restore just this instruction site while retaining the agent and model owners.
 stickerAddCaptureListener.detach();
 stickerAddCaptureListener = null;
 Interceptor.flush();
 return capture;
}
function stickerAddHasSource(contactId, serverId) { return stickerAddSources.has(stickerAddSourceKey(contactId, serverId)); }
async function stickerAddSourceInfo(contactId, serverId) {
 const source = stickerAddSources.get(stickerAddSourceKey(contactId, serverId));
 if (!source) return { hasNativeSource: false, alreadyAdded: false };
 return stickerOnGui(() => {
  const md5 = text(source.source.readPointer().add(0x10));
  return { hasNativeSource: true, alreadyAdded: stickerCatalogItems().some(item => item.md5 === md5 || item.key === md5) };
 });
}
function stickerAddError(entry, error) {
 const causes = [error?.cause, error].filter(Boolean), messages = causes.map(item => typeof item.message === 'string' ? item.message : '');
 const ffi = ['expected an integer', 'expected a pointer', 'expected a number'].find(value => messages.some(message => message.includes(value)));
 entry.errorClass = ffi || messages.find(message => /^E_(NATIVE_CALL_UNKNOWN|PROLOGUE|PROLOGUE_MISSING):[0-9a-f]{1,8}$/i.test(message)) || 'E_STICKER_ADD_ERROR';
 const stack = causes.find(item => typeof item.stack === 'string')?.stack || '';
 entry.stackLines = [...stack.matchAll(/:(\d+)(?::(\d+))?\)?(?:\r?\n|$)/g)].slice(0, 5)
  .map(match => ({ line: Number(match[1]), column: match[2] ? Number(match[2]) : null }));
}
function stickerAddFinish(entry, finishReason, nativeCode = entry.nativeCode) {
 if (entry.completed) return;
 entry.completed = true; clearTimeout(entry.timer); stickerAddPending = null;
 const submitted = finishReason === 'native-result' && nativeCode === 0;
 if (!submitted && entry.nativeEntryCalled) runtimeBlocked = true;
 entry.resolve({ requestId: entry.requestId, status: submitted ? 'submitted' : entry.nativeEntryCalled ? 'unknown' : 'failed',
  added: submitted, native: true, nativeEntryCalled: entry.nativeEntryCalled,
  resourceReady: entry.resourceReady === true, resourcePrepareCalled: entry.resourcePrepareCalled === true,
  phase: entry.phase, finishReason, counts: entry.counts,
  ...(entry.errorClass ? { errorClass: entry.errorClass, stackLines: entry.stackLines } : {}),
  ...(nativeCode === undefined ? {} : { nativeCode }), deliveryConfirmed: false });
}
function stickerAddObserve() {
 if (stickerAddJobListener) return;
 stickerAddJobListener = Interceptor.attach(moduleVerified().base.add(0x21204a0), {
  onEnter(args) {
   const entry = stickerAddPending;
   if (!entry) return;
   entry.counts.jobCalls++;
   try {
    if (!args[0].add(0xf8).readPointer().equals(entry.model)) return;
    entry.counts.jobMatched++; entry.phase = 'job';
    this.entry = entry; this.contextKey = args[0].add(0x10).readPointer().toString();
    stickerAddJobs.set(this.contextKey, entry);
   } catch (error) { stickerAddError(entry, error); }
  },
  onLeave() { if (this.entry) stickerAddJobs.delete(this.contextKey); },
 });
 stickerAddResultListener = Interceptor.attach(moduleVerified().base.add(0x21216c0), {
  onEnter(args) {
   const pending = stickerAddPending;
   if (pending) pending.counts.resultCalls++;
   try {
    const entry = stickerAddJobs.get(args[0].add(8).readPointer().toString());
    if (!entry) return;
    entry.counts.resultContextMatched++;
    if (!args[0].readPointer().equals(entry.service.readPointer())) return;
    entry.counts.resultServiceMatched++; entry.phase = 'result';
    this.entry = entry; entry.nativeCode = args[1].readS32();
   } catch (error) { if (pending) stickerAddError(pending, error); }
  },
  onLeave() {
   if (!this.entry) return;
   this.entry.phase = 'result-account-check';
   try { stickerVerifyAccount(); stickerAddFinish(this.entry, 'native-result'); }
   catch (error) { stickerAddError(this.entry, error); stickerAddFinish(this.entry, 'account-check-error'); }
  },
 });
 Interceptor.flush();
}
function stickerAddService(entry) {
 const context = pair(), registry = pair(), descriptor = Memory.alloc(8);
 entry.context = context; entry.registry = registry;
 const global = fn(0x45d10, 'pointer', [])();
 // Exact virtual-call ABI used by native callers 42f8ea0 and 44b1370.
 const getContext = new NativeFunction(global.readPointer().add(0x60).readPointer(), 'pointer', ['pointer', 'pointer'], 'win64');
 getContext(global, context);
 const owner = context.readPointer();
 const getRegistry = new NativeFunction(owner.readPointer().add(0x30).readPointer(), 'pointer', ['pointer', 'pointer'], 'win64');
 getRegistry(owner, registry);
 descriptor.writePointer(moduleVerified().base.add(0x9194ec8)); entry.descriptor = descriptor;
 fn(0x1aa490, 'pointer', ['pointer', 'pointer', 'pointer'])(registry.readPointer(), entry.service, descriptor);
 return entry.service.readPointer();
}
async function addSticker(input) {
 if (!binding || runtimeBlocked) throw Error('E_READ_NOT_READY');
 const source = stickerAddSources.get(stickerAddSourceKey(input.contactId, input.serverId));
 if (!source || source.generation !== binding.generation) throw Error('E_STICKER_SOURCE_NOT_FOUND');
 if (stickerAddPending) throw Error('E_STICKER_ADD_PENDING');
 stickerAddObserve();
 const entry = { requestId: input.requestId, nativeEntryCalled: false, source, model: source.source.readPointer(), service: pair(),
  phase: 'queued', counts: { jobCalls: 0, jobMatched: 0, resultCalls: 0, resultContextMatched: 0, resultServiceMatched: 0 } };
 const receipt = new Promise(resolve => { entry.resolve = resolve; });
 stickerAddOwners.add(entry); stickerAddPending = entry;
 entry.timer = setTimeout(() => stickerAddFinish(entry, 'timeout'), 12000);
 entry.work = (async () => { try {
  await stickerOnGui(() => {
   if (entry.completed) return;
   entry.phase = 'account-check'; stickerVerifyAccount();
   entry.phase = 'service';
   stickerAddService(entry);
  });
  if (entry.completed) return;
  const resourceReady = await stickerResourcePrepare(entry);
  if (entry.completed) return;
  if (!resourceReady) { stickerAddFinish(entry, 'resource-not-ready'); return; }
  await stickerOnGui(() => {
   if (entry.completed) return;
   entry.phase = 'account-check'; stickerVerifyAccount();
   const service = entry.service.readPointer();
   entry.phase = 'allocate-stage';
   entry.stage = Memory.alloc(0x58); entry.token = Memory.alloc(32); entry.emptyFunctions = Memory.alloc(3 * 64);
   entry.stage.writeByteArray(new Uint8Array(0x58)); entry.token.writeByteArray(new Uint8Array(32));
   entry.emptyFunctions.writeByteArray(new Uint8Array(3 * 64));
   entry.sourceLocation = Memory.alloc(32); entry.sourceFile = Memory.allocUtf8String('SOMEN native sticker addition');
   entry.sourceFunction = Memory.allocUtf8String('add_received_sticker');
   entry.phase = 'source-location';
   fn(0x1a5f10, 'pointer', ['pointer', 'pointer', 'pointer', 'uint32'])(entry.sourceLocation, entry.sourceFile, entry.sourceFunction, 1);
   // Native stage capture retains its own copy of the existing DTO shared pair.
   entry.phase = 'stage';
   fn(0x20fce90, 'pointer', ['pointer', 'pointer', 'pointer'])(service, entry.stage, source.source);
   entry.nativeEntryCalled = true;
   // Empty standard function objects request no additional client UI callback.
   // The Add UI specialization starts the producer and transfers continuation ownership.
   entry.phase = 'start';
   fn(0x42f9250, 'pointer', ['pointer', 'pointer', 'pointer', 'pointer', 'pointer', 'pointer'])(
    entry.stage, entry.token, entry.emptyFunctions, entry.emptyFunctions.add(64), entry.emptyFunctions.add(128), entry.sourceLocation);
   if (entry.phase === 'start') entry.phase = 'started';
  });
 } catch (error) { stickerAddError(entry, error); stickerAddFinish(entry, 'native-call-error'); } })();
 return receipt;
}
rpc.exports.addSticker = addSticker;
