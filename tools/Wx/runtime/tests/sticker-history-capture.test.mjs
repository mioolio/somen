import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

/** Boundary: simulated exact-version history instruction capture, without a WeChat process. */
const script = readFileSync(new URL('../../versions/4.2.0.13/agents/sticker-add.js', import.meta.url), 'utf8');
const continuationRva = 0x56e5fb8;
const prefix = Buffer.from('90488b9580020000483b95880200000f8463010000', 'hex');

function fixture(code = prefix) {
  const continuation = { readByteArray: length => code.subarray(0, length) };
  const touched = [];
  let probe, created = 0;
  const threadId = 12;
  const api = runInNewContext(`${script}\n({ stickerAddQueryStart, stickerAddQueryEnd, withStickerAddHistoryCapture });`, {
    PREFIX: {}, rpc: { exports: {} }, binding: { self: 'fixture-self', generation: 'fixture-generation' },
    moduleVerified: () => ({ base: { add(rva) {
      touched.push(rva);
      // Another native owner has already changed the converter entry.
      if (rva === 0x6b087c0) return { readByteArray: () => Buffer.from([0xe9, 0x10, 0, 0, 0]) };
      assert.equal(rva, continuationRva);
      return continuation;
    } } }),
    Process: { findRangeByAddress: address => address === continuation ? { protection: 'r-x' } : null, getCurrentThreadId: () => threadId },
    Interceptor: { attach(address, callback) {
      assert.equal(address, continuation);
      assert.equal(typeof callback, 'function');
      probe = callback;
      return {};
    }, flush() {} },
    text: value => value,
    pair: () => ({ readPointer: () => ({ isNull: () => false }) }),
    fn: rva => { assert.equal(rva, 0x23a7a00); return () => { created++; }; },
  });
  const typed = { equals: value => value === typed };
  function hit({ thread = threadId, input = typed, serverId = '11', sender = 'fixture-contact', account = 'fixture-self', type = 47 } = {}) {
    const record = { add(offset) {
      if (offset === 12) return { readU32: () => type };
      if (offset === 0x148) return { readU64: () => BigInt(serverId) };
      assert.equal(offset, 0x288);
      return { readPointer: () => ({ isNull: () => false }) };
    } };
    const output = { add(offset) { assert.equal(offset, 0x50); return sender; } };
    probe.call({ threadId: thread, context: { rdi: input, r14: record, r13: output, rbx: account } });
  }
  return { ...api, touched, typed, hit, created: () => created };
}

test('capture uses only the verified history continuation and its exact invocation, thread and message', () => {
  const f = fixture();
  const request = { to: 'fixture-contact', stickersOnly: true };
  f.stickerAddQueryStart(request.to, { serverId: '11' });
  f.hit();
  f.withStickerAddHistoryCapture({ ...request, to: 'fixture-other' }, f.typed, f.hit);
  f.withStickerAddHistoryCapture({ ...request, stickersOnly: false }, f.typed, f.hit);
  assert.throws(() => f.withStickerAddHistoryCapture(request, f.typed, () => { throw Error('native fixture'); }), /native fixture/);
  f.hit();
  f.withStickerAddHistoryCapture(request, f.typed, () => {
    f.hit({ thread: 13 });
    f.hit({ input: { equals: () => false } });
    f.hit({ serverId: '12' });
    f.hit({ sender: 'fixture-other' });
    f.hit({ account: 'fixture-other' });
    f.hit({ type: 1 });
    assert.equal(f.created(), 0);
    f.hit();
    f.hit();
  });
  assert.equal(f.stickerAddQueryEnd().captured, 1);
  assert.equal(f.created(), 1);

  f.stickerAddQueryStart(request.to);
  f.withStickerAddHistoryCapture(request, f.typed, () => f.hit({ serverId: '12' }));
  assert.equal(f.stickerAddQueryEnd().captured, 1);
  assert.equal(f.created(), 2);
  assert.deepEqual(f.touched, [continuationRva]);
});

test('capture refuses a modified history continuation', () => {
  const modified = Buffer.from(prefix);
  modified[0] = 0xe9;
  const f = fixture(modified);
  assert.throws(() => f.stickerAddQueryStart('fixture-contact'), /E_PROLOGUE:56e5fb8/);
  assert.deepEqual(f.touched, [continuationRva]);
});
