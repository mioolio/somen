import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

/** Boundary: simulated exact-version history instruction capture, without a WeChat process. */
const script = readFileSync(new URL('../../versions/4.2.0.13/agents/sticker-add.js', import.meta.url), 'utf8');
const continuationRva = 0x56e5fb8;
const appendedRva = 0x56e613c;
const prefix = Buffer.from('90488b9580020000483b95880200000f8463010000', 'hex');
const appendedPrefix = Buffer.from('80bdf8010000017545488b85f00100004883f810', 'hex');

function fixture({ code = prefix, appendedCode = appendedPrefix } = {}) {
  const continuation = { rva: continuationRva, readByteArray: length => code.subarray(0, length) };
  const appended = { rva: appendedRva, readByteArray: length => appendedCode.subarray(0, length) };
  const touched = [];
  let probe, attached, created = 0, detached = 0;
  const threadId = 12;
  const api = runInNewContext(`${script}\n({ stickerAddQueryStart, stickerAddQueryEnd, withStickerAddHistoryCapture });`, {
    PREFIX: {}, rpc: { exports: {} }, binding: { self: 'fixture-self', generation: 'fixture-generation' },
    moduleVerified: () => ({ base: { add(rva) {
      touched.push(rva);
      // Another native owner has already changed the converter entry.
      if (rva === 0x6b087c0) return { readByteArray: () => Buffer.from([0xe9, 0x10, 0, 0, 0]) };
      assert.ok([continuationRva, appendedRva].includes(rva));
      return rva === continuationRva ? continuation : appended;
    } } }),
    Process: { findRangeByAddress: address => [continuation, appended].includes(address) ? { protection: 'r-x' } : null,
      getCurrentThreadId: () => threadId },
    Interceptor: { attach(address, callback) {
      assert.ok([continuation, appended].includes(address));
      assert.equal(typeof callback, 'function');
      attached = address.rva;
      probe = callback;
      return { detach() { detached++; probe = null; } };
    }, flush() {} },
    text: value => value,
    vector(value, stride, max, label) {
      assert.deepEqual([stride, max, label], [0xc0, 200, 'sticker-history-messages']);
      return value;
    },
    pair: () => ({ readPointer: () => ({ isNull: () => false }) }),
    fn: rva => { assert.equal(rva, 0x23a7a00); return () => { created++; }; },
  });
  const typed = { equals: value => value === typed };
  function hit({ thread = threadId, input = typed, serverId = '11', sender = 'fixture-contact', account = 'fixture-self', type = 47,
    dtoId = serverId, dtoType = type, dtoTime = 123, appendedCount = 2 } = {}) {
    const u64 = n => ({ readU64: () => BigInt(n) });
    const record = { add(offset) {
      if (offset === 12) return { readU32: () => type };
      if (offset === 0x148) return u64(serverId);
      if (offset === 0x164) return { readU32: () => 123 };
      assert.equal(offset, 0x288);
      return { readPointer: () => ({ isNull: () => false }) };
    } };
    const output = { ...u64(dtoId), add(offset) {
      if (offset === 8) return u64(dtoType);
      if (offset === 0x20) return u64(dtoTime);
      assert.equal(offset, 0x50); return sender;
    } };
    const frame = { add(offset) {
      assert.equal(offset, 0x278);
      return { count: appendedCount, begin: { add(position) {
        assert.equal(position, (appendedCount - 1) * 0xc0);
        return output;
      } } };
    } };
    probe.call({ threadId: thread, context: { rdi: input, r14: record, r13: attached === appendedRva ? null : output, rbp: frame, rbx: account } });
  }
  return { ...api, touched, typed, hit, attached: () => attached, created: () => created, detached: () => detached };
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
  assert.deepEqual(f.touched, [continuationRva, continuationRva]);
  assert.equal(f.detached(), 2);
});

test('capture falls back to the exact appended DTO when the earlier continuation is occupied', () => {
  const modified = Buffer.from(prefix);
  modified[0] = 0xe9;
  const f = fixture({ code: modified });
  const request = { to: 'fixture-contact', stickersOnly: true };
  f.stickerAddQueryStart(request.to, { serverId: '11' });
  assert.equal(f.attached(), appendedRva);
  f.withStickerAddHistoryCapture(request, f.typed, () => {
    f.hit({ appendedCount: 0 });
    f.hit({ dtoId: '12' });
    f.hit({ dtoType: 3 });
    f.hit({ dtoTime: 124 });
    f.hit({ sender: 'fixture-other' });
    assert.equal(f.created(), 0);
    f.hit();
  });
  assert.equal(f.stickerAddQueryEnd().captured, 1);
  assert.equal(f.detached(), 1);
  assert.deepEqual(f.touched, [continuationRva, appendedRva]);
});

test('capture refuses when both exact history continuations have changed', () => {
  const modified = Buffer.from(prefix);
  modified[0] = 0xe9;
  const f = fixture({ code: modified, appendedCode: modified });
  assert.throws(() => f.stickerAddQueryStart('fixture-contact'), /E_PROLOGUE:56e5fb8/);
  assert.deepEqual(f.touched, [continuationRva, appendedRva]);
});
