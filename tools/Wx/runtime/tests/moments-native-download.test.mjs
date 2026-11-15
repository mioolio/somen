import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

/** Boundary: exercise exact-version task dispatch and path ownership without a client process. */
const script = readFileSync(new URL('../../versions/4.2.0.13/agents/moments-download.js', import.meta.url), 'utf8');
const request = { contactId: 'fixture-contact', postId: '42', mediaIndex: 0, mediaId: 'fixture-media', scratchPath: 'C:\\temp\\fixture\\media' };

function fixture({ noOutput = false, detailMissing = false, missingPart = false } = {}) {
  const values = new Map(), calls = [], paths = new Map();
  const probes = new Map();
  let next = 0x10000000, detached = 0;
  class Pointer {
    constructor(address) { this.address = address; }
    add(offset) { return new Pointer(this.address + offset); }
    equals(other) { return this.address === other.address; }
    isNull() { return this.address === 0; }
    readPointer() { return values.get(this.address) ?? new Pointer(0); }
    writePointer(pointer) { values.set(this.address, pointer); }
    readU32() { return values.get(this.address); }
  }
  const alloc = () => new Pointer(next += 0x1000);
  const base = new Pointer(0x18000000), item = alloc(), media = alloc(), task = alloc(), frame = alloc();
  values.set(media.add(0x39c).address, 480);
  values.set(media.add(0x3a0).address, 640);
  const host = {
    PREFIX: {}, rpc: { exports: {} }, binding: {}, runtimeBlocked: false,
    readRequest: callback => callback(), queue: callback => callback(), verifyAccount() {},
    Memory: { alloc, allocUtf16String: value => value },
    pair: alloc, releaseMany: owners => { assert.ok(owners.includes(task)); },
    momentsCopyOwner: (out, owner) => out.writePointer(owner.readPointer()),
    momentsReadNativeDetail: (_service, _result, postId) => { assert.equal(postId, request.postId); calls.push('fresh-detail'); },
    momentsDetailItem: () => detailMissing ? null : item,
    momentsDestroyDetail: () => { calls.push('destroy-detail'); },
    momentsDownloadMedia: value => { assert.ok(value.equals(item)); return { media, owner: media }; },
    momentsOutputCredentials: () => ({ aesKey: [], xorKey: 0 }),
    moduleVerified: () => ({ base }),
    Interceptor: {
      attach(address, callback) {
        const rva = address.address - base.address;
        assert.ok([0x6b8334f, 0x6b7ff7c, 0x6b83867].includes(rva));
        probes.set(rva, callback);
        return { detach() { detached++; probes.delete(rva); } };
      },
      flush() { assert.ok(probes.size); },
    },
    fn(rva) {
      if ([0x47220, 0x384e40, 0x10b2810, 0x312bf80, 0x6b8334f, 0x6b7ff7c, 0x6b83867, 0x7a60].includes(rva)) return () => {};
      if (rva === 0x589ed90) return (out, _source, type, mode, scene) => {
        assert.deepEqual([mode, scene], [type, 200]);
        const object = alloc();
        object.writePointer(base.add(type === 3 ? 0x9dcbd78 : 0x9dcae88));
        out.writePointer(object);
        task.writePointer(object);
        calls.push(type);
      };
      if (rva === 0x2b0be50) return (_task, width, height) => assert.deepEqual([width, height], [480, 640]);
      if (rva === 0xa0d50) return (out, path) => paths.set(out.address, path);
      if (rva === 0x9b650) return (out, path) => paths.set(out.address, paths.get(path.address));
      if (rva === 0x589ee80) return (_service, result, job, path) => {
        const object = job.readPointer();
        assert.ok(task.readPointer().equals(object));
        const expected = paths.get(path.address);
        assert.equal(expected, request.scratchPath);
        const observe = (rva, offset, expectedPath, matching = true) => {
          const probe = probes.get(rva), slot = frame.add(offset);
          probe.call({ context: { rsi: alloc(), rax: slot, rbp: frame } });
          probe.call({ context: { rsi: object, rax: slot.add(8), rbp: frame } });
          assert.equal(paths.has(slot.address), false);
          if (!matching) return;
          probe.call({ context: { rsi: object, rax: slot, rbp: frame } });
          assert.equal(paths.get(slot.address), expectedPath);
        };
        if (probes.has(0x6b8334f)) {
          observe(0x6b8334f, 0x630, expected);
          observe(0x6b83867, 0x650, expected + '.part', !missingPart);
        } else {
          assert.equal(paths.get(object.add(0x268).address), expected);
          observe(0x6b7ff7c, 0x100, expected + '.part', !missingPart);
        }
        if (!noOutput) result.writePointer(alloc());
      };
      if (rva === 0x2c87c0) return () => ({ toNumber: () => 123 });
      throw Error(`unproven native call ${rva.toString(16)}`);
    },
  };
  // Use the fixture's designated shared pair for the task factory output.
  let pairs = 0;
  host.pair = () => ++pairs === 6 ? task : alloc();
  runInNewContext(script, host);
  return { run: host.rpc.exports.momentsImageDownload, calls, detached: () => detached };
}

test('ordinary image comes from a new detail reply and redirects the task-owned paths', () => {
  const f = fixture();
  const result = f.run({ ...request, kind: 'content' });
  assert.equal(result.downloaded, true);
  assert.equal(result.byteLength, 123);
  assert.equal(result.path, request.scratchPath);
  assert.deepEqual(f.calls, ['fresh-detail', 2, 'destroy-detail']);
  assert.equal(f.detached(), 1);
});

test('video only redirects the exact task and stack paths and closes both listeners on missing output', () => {
  const f = fixture({ noOutput: true });
  const result = f.run({ ...request, kind: 'video' });
  assert.equal(result.downloaded, false);
  assert.equal(result.path, undefined);
  assert.equal(f.detached(), 2);
  assert.deepEqual(f.calls, ['fresh-detail', 3, 'destroy-detail']);
});

test('unavailable fresh detail never falls back to an earlier native post', () => {
  const f = fixture({ detailMissing: true });
  assert.throws(() => f.run({ ...request, kind: 'content' }), /E_MOMENT_IDENTITY/);
  assert.deepEqual(f.calls, ['fresh-detail', 'destroy-detail']);
});

test('a native result cannot succeed without a matched transport path', () => {
  const f = fixture({ missingPart: true });
  const result = f.run({ ...request, kind: 'content' });
  assert.equal(result.downloaded, false);
  assert.equal(result.path, undefined);
  assert.equal(f.detached(), 1);
});
