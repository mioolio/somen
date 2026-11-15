import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMomentsService } from '../tools/Wx/server/moments/service.mjs';
import { sendMomentsMedia } from '../tools/Wx/server/moments/response.mjs';

/** Boundary: synthetic timeline, album, media and binding checks; no native client access. */
test('Moments collects the selected account timeline without selecting a contact', async () => {
  const scope = { binding: { accountId: 'first-account' }, contacts: [{ id: 'friend-one' }] };
  const requests = [];
  scope.runtime = {
    moments(input) {
      requests.push(input);
      const first = { postId: '102', author: 'friend-one' };
      const second = { postId: '101', author: 'friend-two', media: [{ _resource: { mediaId: 'local-image' } }] };
      const older = { postId: '100', author: 'friend-two' };
      const items = input.contactId ? [first] : input.cursor ? [second, older] : [first, second];
      return { contactId: input.contactId, items, nextCursor: input.cursor ? null : '101' };
    },
  };
  const snapshots = new Map();
  const scopeKey = (binding, feature, key) => JSON.stringify([binding.accountId, feature, key]);
  const service = createMomentsService({
    workspace: { readNative: run => run(scope), readSnapshot: run => run(scope) },
    store: {
      read: (binding, feature, key) => snapshots.get(scopeKey(binding, feature, key)),
      write(binding, feature, key, value) {
        snapshots.set(scopeKey(binding, feature, key), value);
        return value;
      },
    },
    media: { read: (_binding, resource, input) => ({ resource, input }) },
  });

  const first = await service.collect({});
  assert.equal(requests[0].contactId, undefined);
  assert.deepEqual(first.items.map(post => post.author), ['friend-one', 'friend-two']);
  assert.deepEqual(first.items[1].media[0], {
    kind: 'image',
    previewUrl: '/api/wechat/moments/media?postId=101&index=0&size=preview',
    contentUrl: '/api/wechat/moments/media?postId=101&index=0&size=content',
  });
  const preview = await service.media({ postId: '101', index: 0, size: 'preview' });
  assert.equal(preview.input.contactId, 'friend-two');
  assert.deepEqual(preview.resource, { mediaId: 'local-image' });

  await service.collect({ cursor: first.nextCursor });
  await service.collect({ contactId: 'friend-one' });
  assert.deepEqual((await service.read()).items.map(post => post.postId), ['102', '101', '100']);
  assert.deepEqual((await service.read('friend-one')).items.map(post => post.postId), ['102']);

  scope.binding = { accountId: 'second-account' };
  assert.deepEqual((await service.read()).items, []);
});

test('archived posts stay visible after refresh and deletion requires a confirmed native response', async () => {
  const original = { postId: '123', author: 'friend', text: 'archived example', createdAt: '2026-11-01T00:00:00.000Z' };
  const current = { postId: '456', author: 'another', createdAt: '2026-11-02T00:00:00.000Z' };
  let liveItems = [original], deletionChecked = false, traceEnabled = true, saved, writes = 0;
  const scope = { binding: { pid: 1, startedAt: 'first', accountId: 'account' }, contacts: [], runtime: {
    moments: () => ({ items: liveItems }),
    momentsDetail(input) {
      assert.deepEqual(input, { postId: '123', author: 'friend' });
      return { type: 4, code: -1, message: deletionChecked ? '该条朋友圈已删除。' : '无权查看' };
    },
  } };
  const service = createMomentsService({
    workspace: { readNative: run => run(scope), readSnapshot: run => run(scope) },
    settings: { get: () => ({ traceEnabled }) },
    store: {
      read: (_binding, _feature, _key, options) => options?.accountScoped ? saved : null,
      write(_binding, _feature, _key, snapshot, options) {
        assert.equal(options.accountScoped, true);
        writes++;
        saved = snapshot;
        return saved;
      },
    },
  });

  await service.collect({});
  liveItems = [current];
  const refreshed = await service.collect({});
  assert.deepEqual(refreshed.items.map(({ postId, archived, deleted }) => [postId, archived, deleted]), [
    ['456', false, undefined], ['123', true, undefined],
  ]);
  assert.deepEqual(await service.checkDeletion({ postId: '123' }), { status: 'unknown' });
  assert.equal(writes, 2);
  deletionChecked = true;
  assert.deepEqual(await service.checkDeletion({ postId: '123' }), { status: 'deleted' });
  assert.equal(writes, 3);
  assert.equal(saved.items[1].text, original.text);
  assert.equal(saved.items[1].deleted, true);

  traceEnabled = false;
  scope.binding = { ...scope.binding, pid: 2, startedAt: 'second' };
  liveItems = [{ ...current, postId: '789' }];
  assert.deepEqual((await service.collect({})).items.map(item => item.postId), ['456', '789', '123']);
  await assert.rejects(service.checkDeletion({ postId: '123' }), { code: 'TRACE_DISABLED' });
  assert.equal(writes, 3);
});

test('verified MP4 data supports full, bounded, and unsatisfied byte ranges', () => {
  const fixture = Buffer.from('0123456789');
  function request(range) {
    const sent = {};
    const response = {
      writeHead(status, headers) { Object.assign(sent, { status, headers }); return this; },
      end(bytes) { sent.text = bytes?.toString(); },
    };
    sendMomentsMedia({ headers: range ? { range } : {} }, response, { mimeType: 'video/mp4', bytes: fixture });
    return sent;
  }
  assert.equal(request().status, 200);
  const partial = request('bytes=2-4');
  assert.equal(partial.status, 206);
  assert.equal(partial.headers['Content-Range'], 'bytes 2-4/10');
  assert.equal(partial.text, '234');
  assert.equal(request('bytes=-2').text, '89');
  assert.equal(request('bytes=10-').status, 416);
});
