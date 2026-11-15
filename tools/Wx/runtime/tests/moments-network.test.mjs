import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

/** Boundary: exercise the exact-version Moments request and result ownership with synthetic native calls. */
const script = readFileSync(new URL('../../versions/4.2.0.13/agents/moments.js', import.meta.url), 'utf8');
const prefix = Buffer.from('904883bd08060000000f841a0d000080bd6007000000', 'hex');

function fixture({ type = 0, code = 0, items = [], hasPage = true, initialLength = 0, capture = true, changedSite = false } = {}) {
  const calls = [], requests = [];
  const site = { readByteArray: length => (changedSite ? Buffer.alloc(length) : prefix.subarray(0, length)) };
  const service = {};
  const page = { isNull: () => !hasPage };
  let digestLength = initialLength, writes = 0, detaches = 0, onEnter;
  const nativeU64 = value => ({ toNumber: () => value, compare: compareTo => value - compareTo });
  const digestData = { writeU8(value) { assert.equal(value, 0); writes++; }, add(length) {
    assert.equal(length, initialLength);
    return { readU8: () => 0 };
  } };
  const digest = { readPointer: () => digestData, add(offset) {
    if (offset === 16) return { readU64: () => nativeU64(digestLength), writeU64(value) { digestLength = value; writes++; } };
    assert.equal(offset, 24);
    return { readU64: () => nativeU64(initialLength || 15) };
  } };
  const result = {
    writeByteArray: bytes => assert.equal(bytes.length, 0x38),
    readS32: () => type,
    add(offset) {
      if (offset === 4) return { readS32: () => code };
      if (offset === 0x28) return { readPointer: () => page };
      assert.equal(offset, 8);
      return {};
    },
  };
  function hit(threadId, requestService, requestResult, cursor) {
    const frame = { add(offset) {
      if (offset === 0x6b0) return { readPointer: () => ({ equals: other => other === requestResult }) };
      if (offset === 0x6a0) return { readPointer: () => ({ equals: other => other === requestService }) };
      if (offset === 0x608) return { readU64: () => nativeU64(cursor) };
      assert.equal(offset, 0x4f0);
      return digest;
    } };
    onEnter.call({ threadId, context: { rbp: frame } });
  }
  let cleanupCount = 0, pageReads = 0;
  const moments = runInNewContext(`${script}\n` +
    `momentsReadItems = copyResponse; rpc.exports.moments;`, {
    PREFIX: {}, rpc: { exports: {} }, binding: { self: 'self' }, knownContacts: new Set(['friend']), runtimeBlocked: false,
    pair: () => ({ readPointer: () => service }),
    Uint8Array, uint64: String,
    moduleVerified: () => ({ base: { add(rva) { assert.equal(rva, 0x3115055); return site; } } }),
    Process: { getCurrentThreadId: () => 8, findRangeByAddress: address => ({ protection: address === site ? 'r-x' : 'rw-' }) },
    Interceptor: { attach(address, callback) {
      assert.equal(address, site); onEnter = callback;
      return { detach() { detaches++; onEnter = null; } };
    }, flush() {} },
    Memory: { alloc(bytes) { return bytes === 0x38 ? result : {}; }, allocUtf8String: String },
    readRequest: work => work(), queue: work => work(), verifyAccount() {},
    fn(rva) {
      assert.ok([0x47220, 0x384e40, 0x10b2810, 0x88ad0, 0x3114d90, 0x311be30, 0x2010].includes(rva));
      calls.push(rva);
      return (...args) => {
        if ([0x3114d90, 0x311be30].includes(rva)) requests.push({ rva, cursor: args[2] });
        if (capture && rva === 0x3114d90 && args[2] === '0') {
          hit(9, service, result, 0);
          hit(8, {}, result, 0);
          hit(8, service, {}, 0);
          hit(8, service, result, 1);
          assert.equal(digestLength, initialLength);
          hit(8, service, result, 0);
        }
      };
    },
    readable(owner, length) {
      assert.equal(length, owner === page ? 0x50 : owner === digest ? 32 : initialLength + 1);
      assert.ok([page, digest, digestData].includes(owner));
      return owner;
    },
    copyResponse(owner, contactId) {
      assert.equal(owner, page);
      pageReads++;
      const posts = contactId ? items.filter(item => item.author === contactId) : items;
      return { items: posts, count: items.length };
    },
    release(owner) { assert.equal(owner.readPointer(), page); cleanupCount++; },
    releaseMany(owners) { assert.equal(owners.length, 3); },
  });
  return { moments, requests, calls, cleanupCount: () => cleanupCount, pageReads: () => pageReads,
    interception: () => ({ digestLength, writes, detaches }) };
}

test('global first page and pagination use only the CGI response and its cursor', () => {
  const items = [{ postId: '80' }, { postId: '70' }];
  const f = fixture({ items });
  const first = f.moments({ networkTimeline: true });
  assert.equal(first.source, 'wechat-network');
  assert.equal(first.items, items);
  assert.equal(first.nextCursor, '70');
  assert.equal(first.cursor, null);
  assert.equal(first.localItemCount, 0);
  assert.equal(f.moments({ networkTimeline: true, cursor: '70' }).nextCursor, null);
  assert.deepEqual(f.requests, [{ rva: 0x3114d90, cursor: '0' }, { rva: 0x3114d90, cursor: '70' }]);
  assert.equal(f.cleanupCount(), 2);
  assert.equal(f.pageReads(), 2);
});

test('failed CGI status, missing owner and unsupported timeline never read a cached page', () => {
  for (const scope of [{ networkTimeline: true }, { contactId: 'friend' }]) {
    const failed = fixture({ code: -2 });
    assert.throws(() => failed.moments(scope), /E_MOMENTS_CGI:0:-2/);
    assert.equal(failed.cleanupCount(), 1);
    assert.equal(failed.pageReads(), 0);
    const unavailable = fixture({ hasPage: false });
    assert.throws(() => unavailable.moments(scope), /E_MOMENTS_RESPONSE_MISSING/);
    assert.equal(unavailable.cleanupCount(), 1);
    assert.equal(unavailable.pageReads(), 0);
  }
  const unsupported = fixture();
  assert.throws(() => unsupported.moments({}), /E_MOMENTS_NETWORK_UNAVAILABLE/);
  assert.equal(unsupported.calls.length, 0);
});

test('an empty but confirmed remote album remains an empty success', () => {
  const f = fixture();
  const page = f.moments({ contactId: 'friend' });
  assert.equal(page.source, 'wechat-network');
  assert.equal(page.nativeStatus.type, 0);
  assert.equal(page.nativeStatus.code, 0);
  assert.equal(page.items.length, 0);
  assert.equal(page.nextCursor, null);
  assert.deepEqual(f.requests, [{ rva: 0x311be30, cursor: '0' }]);
});

test('global refresh clears only the exact request-owned digest and removes the temporary hook', () => {
  const f = fixture({ initialLength: 32 });
  assert.equal(f.moments({ networkTimeline: true }).firstPageDigestCleared, true);
  assert.deepEqual(f.interception(), { digestLength: 0, writes: 2, detaches: 1 });
  assert.equal(f.moments({ networkTimeline: true, cursor: '80' }).firstPageDigestCleared, false);
  assert.deepEqual(f.interception(), { digestLength: 0, writes: 2, detaches: 1 });
});

test('global refresh rejects a changed or unobserved digest location and releases produced owners', () => {
  const changed = fixture({ changedSite: true });
  assert.throws(() => changed.moments({ networkTimeline: true }), /E_PROLOGUE:3115055/);
  assert.equal(changed.requests.length, 0);
  assert.deepEqual(changed.interception(), { digestLength: 0, writes: 0, detaches: 0 });

  const skipped = fixture({ capture: false });
  assert.throws(() => skipped.moments({ networkTimeline: true }), /E_MOMENTS_REQUEST_SCOPE/);
  assert.equal(skipped.cleanupCount(), 1);
  assert.deepEqual(skipped.interception(), { digestLength: 0, writes: 0, detaches: 1 });
});
