import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

/** Boundary: exercise exact-image correlation and native buffer handling without a client process. */
const script = readFileSync(new URL('../../versions/4.2.0.13/agents/chat-image-resource.js', import.meta.url), 'utf8');

test('capture accepts the exact request on its native thread and releases the temporary listener', () => {
  const typed = { equals: value => value === typed }, output = {}, message = {};
  let callback, conversions = 0, detached = 0;
  const { withChatImageHistoryCapture } = runInNewContext(`${script}\n({ withChatImageHistoryCapture });`, {
    PREFIX: {}, rpc: { exports: {} }, binding: { self: 'fixture-self' },
    stickerHistoryCaptureSite: () => ({ address: 42, output: ctx => ctx.r13 }),
    fn(rva) {
      assert.equal(rva, 0xaae150);
      return (_record, target) => {
        assert.equal(target, message);
        conversions++;
      };
    },
    Process: { getCurrentThreadId: () => 44 },
    Interceptor: {
      attach(address, handler) {
        assert.equal(address, 42);
        callback = handler;
        return { detach() { detached++; } };
      },
      flush() {},
    },
    text: value => value,
  });
  const u64 = value => ({ readU64: () => BigInt(value) });
  function hit({ threadId = 44, query = typed, account = 'fixture-self', serverId = '31', type = 3, time = 173, sender = 'fixture-other' } = {}) {
    const record = { add(offset) {
      if (offset === 0x148) return u64(serverId);
      return { readU32: () => offset === 12 ? type : time };
    } };
    const dto = { ...u64(serverId), add(offset) {
      if (offset === 8) return u64(type);
      if (offset === 0x20) return u64(time);
      return sender;
    } };
    callback.call({ threadId, context: { rdi: query, r14: record, rbx: account, r13: dto } });
  }
  const input = { imageCapture: { message, serverId: '31', createTime: 173, senderUsername: 'fixture-other' } };
  assert.equal(withChatImageHistoryCapture(input, typed, () => {
    hit({ threadId: 12 });
    hit({ query: { equals: () => false } });
    hit({ account: 'other-account' });
    hit({ type: 47 });
    hit({ serverId: '32' });
    hit({ time: 174 });
    hit({ sender: 'other-sender' });
    assert.equal(conversions, 0);
    hit();
    hit();
    return output;
  }), output);
  assert.equal(conversions, 1);
  assert.equal(detached, 1);
});

test('native decoder accepts status zero, preserves binary NUL and destroys both native strings', () => {
  const payload = Uint8Array.from([137, 0, 144]).buffer;
  const destroyed = [], argumentsSeen = [];
  const { chatImageReadNativeBytes } = runInNewContext(`${script}\n({ chatImageReadNativeBytes });`, {
    PREFIX: {}, rpc: { exports: {} }, Memory: {
      alloc: () => ({
        add: offset => ({ readU64: () => ({ toNumber: () => offset === 16 ? 3 : 15 }) }),
        readByteArray(size) { assert.equal(size, 3); return payload; },
      }),
      allocUtf8String: value => value,
    },
    fn(rva) {
      if (rva === 0x88ad0) return (out, input) => { out.input = input; };
      if (rva === 0xad03e0) return (filename, output) => { argumentsSeen.push(filename.input, output.input); return 0; };
      if (rva === 0x2010) return value => destroyed.push(value.input);
      throw Error('unexpected native call');
    },
  });
  const path = 'C:\\fixture\\chat-photo.dat';
  assert.equal(chatImageReadNativeBytes(path), payload);
  assert.deepEqual(argumentsSeen, [path, '']);
  assert.deepEqual(destroyed, ['', path]);
});
