import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMomentsService } from '../tools/Wx/server/moments/service.mjs';
import { sendMomentsMedia } from '../tools/Wx/server/moments/response.mjs';

/** Boundary: synthetic timeline, album, media and binding checks; no native client access. */
const network = items => ({ source: 'wechat-network', nativeStatus: { type: 0, code: 0 }, items });

test('Moments collects the selected account timeline without selecting a contact', async () => {
  const scope = { binding: { accountId: 'first-account' }, contacts: [{ id: 'friend-one' }] };
  const requests = [], mediaRequests = [];
  let mediaSource = 'wechat-network';
  scope.runtime = {
    moments(input) {
      requests.push(input);
      if (scope.binding.accountId === 'second-account') return network([]);
      const first = { postId: '102', author: 'friend-one' };
      const second = { postId: '101', author: 'friend-two', media: [{ _resource: { mediaId: 'local-image' } }] };
      const older = { postId: '100', author: 'friend-two' };
      const items = input.contactId ? [first] : input.cursor ? [second, older] : [first, second];
      return { ...network(items), contactId: input.contactId, nextCursor: input.cursor ? null : '101' };
    },
    momentsImage(input) {
      mediaRequests.push(input);
      return { source: mediaSource, mimeType: 'image/png', base64: 'iVBORw0KGgo=' };
    },
  };
  const snapshots = new Map();
  const scopeKey = (binding, feature, key) => JSON.stringify([binding.accountId, feature, key]);
  const service = createMomentsService({
    workspace: { readNative: async (run, options) => {
      if (options) assert.deepEqual(options, { attach: false });
      return run(scope);
    }, readSnapshot: run => run(scope) },
    store: {
      read: (binding, feature, key) => snapshots.get(scopeKey(binding, feature, key)),
      write(binding, feature, key, value) {
        snapshots.set(scopeKey(binding, feature, key), value);
        return value;
      },
    },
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
  assert.equal(preview.mimeType, 'image/png');
  assert.deepEqual(mediaRequests[0], { mediaId: 'local-image', contactId: 'friend-two', postId: '101', mediaIndex: 0, kind: 'preview' });
  mediaSource = 'native-timeline-cache';
  await assert.rejects(service.media({ postId: '101', index: 0, size: 'preview' }), { code: 'MOMENTS_MEDIA_UNAVAILABLE' });
  assert.equal(mediaRequests.length, 2);

  const second = await service.collect({ cursor: first.nextCursor });
  assert.deepEqual(second.items.map(post => post.postId), ['101', '100']);
  await service.collect({ contactId: 'friend-one' });
  const requestsBeforeRead = requests.length;
  assert.deepEqual((await service.read()).items.map(post => post.postId), ['102', '101']);
  assert.deepEqual(requests[requestsBeforeRead], { contactId: undefined, cursor: null });
  assert.deepEqual((await service.read('friend-one')).items.map(post => post.postId), ['102']);

  scope.binding = { accountId: 'second-account' };
  assert.deepEqual((await service.read()).items, []);
  await assert.rejects(service.media({ postId: '101', index: 0, size: 'preview' }), { code: 'MOMENT_REQUIRED' });
  assert.equal(mediaRequests.length, 2);
});

test('retained posts stay separate from network collection and deletion requires a confirmed native response', async () => {
  const original = { postId: '123', author: 'friend', text: 'archived example', createdAt: '2026-11-01T00:00:00.000Z',
    media: [{ _resource: { mediaId: 'old-private' } }] };
  const current = { postId: '456', author: 'another', createdAt: '2026-11-02T00:00:00.000Z' };
  let liveItems = [original], deletionChecked = false, traceEnabled = true, saved, writes = 0;
  const scope = { binding: { pid: 1, startedAt: 'first', accountId: 'account' }, contacts: [], runtime: {
    moments: () => network(liveItems),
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
  assert.deepEqual(refreshed.items.map(({ postId, archived }) => [postId, archived]), [['456', false]]);
  const retained = await service.read(undefined, { archive: true });
  assert.equal(retained.source, 'retained-records');
  assert.deepEqual(retained.items.map(({ postId, archived }) => [postId, archived]), [['456', true], ['123', true]]);
  assert.deepEqual(retained.items[1].media, []);
  assert.deepEqual(await service.checkDeletion({ postId: '123' }), { status: 'unknown' });
  assert.equal(writes, 2);
  deletionChecked = true;
  assert.deepEqual(await service.checkDeletion({ postId: '123' }), { status: 'deleted' });
  assert.equal(writes, 3);
  assert.equal(saved.items[1].text, original.text);
  assert.equal(saved.items[1].deleted, true);
  assert.equal((await service.read(undefined, { archive: true })).items[1].deleted, true);

  traceEnabled = false;
  scope.binding = { ...scope.binding, pid: 2, startedAt: 'second' };
  liveItems = [{ ...current, postId: '789' }];
  assert.deepEqual((await service.collect({})).items.map(item => item.postId), ['789']);
  await assert.rejects(service.checkDeletion({ postId: '123' }), { code: 'TRACE_DISABLED' });
  assert.equal(writes, 3);
});

test('Moments refuses a client cache or a failed network request even when retained records exist', async () => {
  const old = { postId: 'saved', author: 'friend' };
  const live = { postId: 'live', author: 'friend', media: [{ _resource: { mediaId: 'private' } }] };
  let result = network([live]), writes = 0;
  const scope = { binding: { pid: 1, startedAt: 'first', accountId: 'account' }, contacts: [], runtime: {
    moments: () => result,
    momentsImage: () => assert.fail('cannot use stale live media after refreshing has failed'),
  } };
  const service = createMomentsService({ workspace: { readNative: async run => run(scope), readSnapshot: run => run(scope) },
    store: { read: () => ({ items: [old] }), write: () => { writes++; } } });
  assert.equal((await service.collect({})).items[0].postId, 'live');
  for (const [source, code] of [['native-timeline-cache', 0], ['wechat-network', -1]]) {
    result = { ...network([old]), source, nativeStatus: { type: 0, code } };
    await assert.rejects(service.read(), { code: 'MOMENTS_FRESH_REQUIRED' });
    await assert.rejects(service.media({ postId: 'live', index: 0 }), { code: 'MOMENT_REQUIRED' });
  }
  assert.equal(writes, 1);
  assert.equal((await service.read(undefined, { archive: true })).items[0].postId, 'saved');
});

test('a retention read or write failure does not change a valid network result', async () => {
  const live = { postId: 'fresh', author: 'friend', media: [{ _resource: { mediaId: 'private' } }] };
  let failRead = true;
  const scope = { binding: { pid: 1, startedAt: 'first', accountId: 'account' }, contacts: [], runtime: {
    moments: () => network([live]),
    momentsImage: () => ({ source: 'wechat-network', mimeType: 'image/png', base64: 'iVBORw0KGgo=' }),
  } };
  const service = createMomentsService({ workspace: { readNative: async run => run(scope), readSnapshot: run => run(scope) }, store: {
    read: () => { if (failRead) throw Error('fixture archive read failed'); return { items: [] }; },
    write: () => { throw Error('fixture archive write failed'); },
  } });
  for (const collect of [() => service.collect({}), () => service.read()]) {
    const result = await collect();
    assert.equal(result.source, 'wechat-network');
    assert.deepEqual(result.items.map(row => row.postId), ['fresh']);
    assert.equal(result.traceWarning, '本次采集未能保存留痕。');
    assert.equal((await service.media({ postId: 'fresh', index: 0 })).source, 'wechat-network');
    failRead = false;
  }
});

test('verified MP4 data supports full, bounded, and unsatisfied byte ranges', () => {
  const fixture = Buffer.from('0123456789');
  function request(range) {
    const sent = {};
    const response = {
      writeHead(status, headers) { Object.assign(sent, { status, headers }); return this; },
      end(bytes) { sent.text = bytes?.toString(); },
    };
    sendMomentsMedia({ headers: range ? { range } : {} }, response, { mimeType: 'video/mp4', bytes: fixture, source: 'wechat-network' });
    return sent;
  }
  assert.equal(request().status, 200);
  const partial = request('bytes=2-4');
  assert.equal(partial.status, 206);
  assert.equal(partial.headers['X-Somen-Media-Source'], 'wechat-network');
  assert.equal(partial.headers['Content-Range'], 'bytes 2-4/10');
  assert.equal(partial.text, '234');
  assert.equal(request('bytes=-2').text, '89');
  assert.equal(request('bytes=10-').status, 416);
});
