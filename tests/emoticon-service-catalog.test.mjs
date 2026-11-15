import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEmoticonService } from '../tools/Wx/server/emoticon-service.mjs';

/** Boundary: catalog aggregation uses synthetic items; no installed assets, favorites or native calls are required. */
const binding = { version: '4.2.0.11', executablePath: 'C:\\fixture\\Weixin.exe' };
const emoji = { id: 'fixture-smile', kind: 'emoji', title: '微笑', english: 'smile', token: '/fixture' };
const game = { id: 'fixture-dice', kind: 'sticker', title: '骰子', groupId: 'fixture-defaults', previewUrl: 'data:image/png;base64,fixture',
  native: { md5: 'fixture-private-native-metadata', key: 'fixture-key' } };
const defaults = { items: [game], groups: [{ id: 'fixture-defaults', label: '默认' }] };

test('real catalog groups aggregate without exposing native fields or enabling sticker sending', async () => {
  const service = createEmoticonService({ getBinding: () => binding, sendToken() {},
    readEmoji: async () => ({ items: [emoji] }), readDefaults: async () => defaults });
  const result = await service.list();
  assert.equal(result.items.length, 2);
  assert.deepEqual(result.groups.map(group => group.label), ['表情', '默认']);
  assert.equal(result.stickerSupported, false);
  assert.equal(result.items[1].native, undefined);
  assert.ok(!JSON.stringify(result).includes('fixture-private-native-metadata'));
  assert.deepEqual((await service.list('骰')).items.map(item => item.id), [game.id]);
  assert.equal(service.available(binding.version), true);
});

test('a missing version-local default catalog leaves ordinary emoji available and creates no favorite group', async () => {
  const service = createEmoticonService({ getBinding: () => binding, sendToken() {}, readEmoji: async () => ({ items: [emoji] }),
    readDefaults: async () => { throw Object.assign(new Error('fixture unsupported'), { code: 'DEFAULT_STICKERS_UNSUPPORTED' }); } });
  const result = await service.list();
  assert.deepEqual(result.groups, [{ id: 'builtin-emoji', label: '表情' }]);
  assert.equal(result.items.length, 1);
});

test('default sticker identifiers never enter the ordinary text-token send path', async () => {
  const calls = [];
  const service = createEmoticonService({ getBinding: () => binding, sendToken: input => { calls.push(input); return input; },
    readEmoji: async () => ({ items: [emoji] }), readDefaults: async () => defaults });
  await assert.rejects(service.send({ requestId: 'fixture-sticker', emoticonId: game.id }), { code: 'EMOTICON_NOT_FOUND' });
  assert.equal(calls.length, 0);
  const sendScope = { bindingKey: 'fixture-binding', contactId: 'fixture-contact', targetKey: 'fixture-target' };
  await service.send({ requestId: 'fixture-emoji', emoticonId: emoji.id, ...sendScope });
  assert.deepEqual(calls, [{ requestId: 'fixture-emoji', content: emoji.token, ...sendScope }]);
});

test('switching native sessions rejects a pending catalog so old sticker identifiers cannot escape', async () => {
  let current = { ...binding, pid: 1 };
  let release;
  const firstStickers = new Promise(resolve => { release = resolve; });
  const nativeSticker = id => ({ items: [{ id, title: '收藏表情', kind: 'sticker', groupId: 'favorites' }] });
  const service = createEmoticonService({ getBinding: () => current, sendToken() {}, readEmoji: async () => ({ items: [emoji] }),
    readStickers: scope => scope.pid === 1 ? firstStickers : nativeSticker('fresh-fixture'), readDefaults: async () => defaults });
  const pending = service.list();
  current = { ...current, pid: 2 };
  service.invalidate();
  release(nativeSticker('old-fixture'));
  await assert.rejects(pending, { code: 'WORKSPACE_BINDING_CHANGED' });
  assert.equal(service.available(current.version), false);
  const fresh = await service.list();
  assert.ok(fresh.items.some(item => item.id === 'fresh-fixture'));
  assert.ok(!fresh.items.some(item => item.id === 'old-fixture'));
  assert.equal(service.available(current.version), true);
});
