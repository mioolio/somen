import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMomentsService } from '../tools/Wx/server/moments/service.mjs';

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
