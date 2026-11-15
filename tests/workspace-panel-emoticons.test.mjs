import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRenderer, effectScope, nextTick, ref } from 'vue';
import { normalizeEmoticonCatalog, emoticonCapability } from '../tools/Wx/panel/utils/emoticon-catalog.js';
import { useEmoticons } from '../tools/Wx/panel/composables/use-emoticons.js';
import { useWorkspaceSend } from '../tools/Wx/panel/composables/use-workspace-send.js';

/** Boundary: synthetic catalog and sending contracts only; no browser, real Weixin, contacts, or live HTTP access. */
const emoji = { id: 'fixture-smile', title: '测试表情', kind: 'emoji', groupId: 'builtin' };
const sticker = { id: 'fixture-sticker', title: '测试表情包', kind: 'sticker', groupId: 'saved' };
const flush = () => new Promise(resolve => setImmediate(resolve));

function mountCatalog(bindingKey) {
  let state;
  // A null render exercises Vue lifecycle without a DOM or desktop surface.
  const renderer = createRenderer({ createComment: text => ({ text }), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null });
  const app = renderer.createApp({ setup() { state = useEmoticons(bindingKey); return () => null; } });
  app.mount({});
  return { state, stop: () => app.unmount() };
}

function sendingFixture(capabilities) {
  const scope = effectScope();
  const workspace = ref({ capabilities });
  const bindingKey = ref('fixture-binding');
  const sendScope = ref({ bindingKey: bindingKey.value, contactId: 'fixture-friend', targetKey: 'fixture-target-key' });
  let refreshCount = 0;
  const state = scope.run(() => useWorkspaceSend({ workspace, bindingKey, sendScope, canSend: ref(true), refresh: async () => { refreshCount++; } }));
  return { state, workspace, sendScope, stop: () => scope.stop(), refreshed: () => refreshCount };
}

test('catalog uses declared groups without manufacturing favorites or default items', () => {
  const catalog = normalizeEmoticonCatalog({
    items: [emoji, sticker],
    groups: [{ id: 'builtin', label: '表情' }, { id: 'saved', label: '收藏' }, { id: 'saved', label: '重复' }, { id: '', label: '无效' }],
  });
  assert.deepEqual(catalog.items, [emoji, sticker]);
  assert.deepEqual(catalog.groups, [{ id: 'builtin', label: '表情' }, { id: 'saved', label: '收藏' }]);
  assert.deepEqual(normalizeEmoticonCatalog({ items: [] }), { items: [], groups: [] });
  assert.throws(() => normalizeEmoticonCatalog({}), /表情列表无效/);
});

test('legacy catalogs derive only present types, and unknown types have no send capability', () => {
  const legacy = normalizeEmoticonCatalog({ items: [{ id: 'old' }, { ...sticker, groupId: 'not-a-declared-group' }] });
  assert.deepEqual(legacy.groups, [{ id: 'emoji', label: '表情' }, { id: 'sticker', label: '表情包' }]);
  assert.deepEqual(legacy.items.map(item => [item.kind, item.groupId]), [['emoji', 'emoji'], ['sticker', 'sticker']]);
  assert.deepEqual(normalizeEmoticonCatalog({ items: [emoji] }).groups, [{ id: 'emoji', label: '表情' }]);
  assert.equal(emoticonCapability(emoji), 'emoticon');
  assert.equal(emoticonCapability(sticker), 'sticker');
  assert.equal(emoticonCapability({ kind: 'unrecognized' }), null);
  assert.equal(emoticonCapability({ kind: 'toString' }), null);
});

test('catalog group selection filters real items and resets when a search removes its group', async t => {
  const previousFetch = globalThis.fetch;
  const calls = [];
  let response = { items: [emoji, sticker], groups: [{ id: 'builtin', label: '表情' }, { id: 'saved', label: '收藏' }], supported: true };
  globalThis.fetch = async url => { calls.push(url); return Response.json(response); };
  const { state, stop } = mountCatalog(ref('fixture-one'));
  t.after(() => { stop(); globalThis.fetch = previousFetch; });
  await flush();
  state.groupId.value = 'saved';
  assert.deepEqual(state.items.value.map(item => item.id), [sticker.id]);
  response = { items: [emoji], groups: [{ id: 'builtin', label: '表情' }], supported: true };
  state.query.value = ' 笑 ';
  await state.load();
  assert.equal(state.groupId.value, '');
  assert.deepEqual(state.items.value.map(item => item.id), [emoji.id]);
  assert.deepEqual(calls, ['/api/wechat/emoticons?query=', '/api/wechat/emoticons?query=%E7%AC%91']);
});

test('switching binding aborts and discards an older catalog response', async t => {
  const previousFetch = globalThis.fetch;
  let resolveOld;
  const calls = [];
  globalThis.fetch = (url, options) => {
    calls.push({ url, signal: options.signal });
    if (calls.length === 1) return new Promise(resolve => { resolveOld = resolve; });
    return Promise.resolve(Response.json({ items: [emoji], supported: true }));
  };
  const binding = ref('fixture-one');
  const { state, stop } = mountCatalog(binding);
  t.after(() => { stop(); globalThis.fetch = previousFetch; });
  binding.value = 'fixture-two';
  await nextTick();
  await flush();
  resolveOld(Response.json({ items: [sticker], groups: [{ id: 'saved', label: '收藏' }], supported: true }));
  await flush();
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(state.items.value.map(item => item.id), [emoji.id]);
  assert.deepEqual(state.groups.value, [{ id: 'emoji', label: '表情' }]);
});

test('catalog waits for the selected account before its first request', async t => {
  const previousFetch = globalThis.fetch, calls = [];
  globalThis.fetch = async url => { calls.push(url); return Response.json({ items: [emoji], supported: true }); };
  const binding = ref('');
  const { stop } = mountCatalog(binding);
  t.after(() => { stop(); globalThis.fetch = previousFetch; });
  await flush();
  assert.equal(calls.length, 0);
  binding.value = 'fixture-one';
  await nextTick(); await flush();
  assert.deepEqual(calls, ['/api/wechat/emoticons?query=']);
});

test('emoji objects and legacy IDs keep the emoji endpoint, while stickers use their own capability and endpoint', async t => {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, method: options.method, body: JSON.parse(options.body) });
    return Response.json({ receipt: { status: 'submitted' } });
  };
  const { state, stop, refreshed } = sendingFixture({ emoticon: true, sticker: true });
  t.after(() => { stop(); globalThis.fetch = previousFetch; });
  assert.equal(await state.sendEmoticon(emoji.id), true);
  assert.equal(await state.sendEmoticon({ emoticonId: emoji.id, kind: 'emoji' }), true);
  assert.equal(await state.sendEmoticon({ emoticonId: sticker.id, kind: 'sticker' }), true);
  assert.deepEqual(calls.map(call => call.url), ['/api/wechat/send/emoticon', '/api/wechat/send/emoticon', '/api/wechat/send/sticker']);
  assert.deepEqual(calls.map(call => call.body.emoticonId), [emoji.id, emoji.id, sticker.id]);
  assert.ok(calls.every(({ body }) => body.bindingKey === 'fixture-binding' &&
    body.contactId === 'fixture-friend' && body.targetKey === 'fixture-target-key'));
  assert.equal(calls.every(call => call.method === 'POST' && typeof call.body.requestId === 'string'), true);
  assert.equal(new Set(calls.map(call => call.body.requestId)).size, 3);
  assert.equal(state.receipt.value.status, 'submitted');
  assert.equal(state.uncertain.value, false);
  assert.equal(refreshed(), 3);
});

test('a disabled sticker capability cannot borrow emoji capability or dispatch any request', async t => {
  const previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return Response.json({ status: 'submitted' }); };
  const { state, workspace, stop } = sendingFixture({ emoticon: true, sticker: false });
  t.after(() => { stop(); globalThis.fetch = previousFetch; });
  assert.equal(await state.sendEmoticon({ emoticonId: sticker.id, kind: 'sticker' }), false);
  assert.equal(calls, 0);
  workspace.value.capabilities = { emoticon: false, sticker: true };
  assert.equal(await state.sendEmoticon(emoji.id), false);
  assert.equal(calls, 0);
  assert.equal(await state.sendEmoticon({ emoticonId: sticker.id, kind: 'sticker' }), true);
  assert.equal(calls, 1);
});

test('an unknown sticker outcome locks subsequent sends without an automatic retry', async t => {
  const previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return Response.json({ receipt: { status: 'unknown' } }); };
  const { state, stop, refreshed } = sendingFixture({ emoticon: true, sticker: true });
  t.after(() => { stop(); globalThis.fetch = previousFetch; });
  assert.equal(await state.sendEmoticon({ emoticonId: sticker.id, kind: 'sticker' }), false);
  assert.equal(state.uncertain.value, true);
  assert.equal(await state.sendEmoticon(emoji.id), false);
  assert.equal(calls, 1);
  assert.equal(refreshed(), 1);
});

test('a later submitted receipt unlocks only its matching request after a lost response', async t => {
  const previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('fixture lost response'); };
  const { state, workspace, stop } = sendingFixture({ text: true });
  t.after(() => { stop(); globalThis.fetch = previousFetch; });
  assert.equal(await state.sendText('fixture'), false);
  assert.equal(state.enabled.value, false);
  workspace.value.lastReceipt = { requestId: 'fixture-other-request', status: 'submitted' };
  await nextTick();
  assert.equal(state.enabled.value, false);
  workspace.value.lastReceipt = { requestId: state.receipt.value.requestId, status: 'submitted' };
  await nextTick();
  assert.equal(state.receipt.value.status, 'submitted');
  assert.equal(state.error.value, '');
  assert.equal(state.enabled.value, true);
  assert.equal(calls, 1);
});

test('a prepared image is sent only with its original active recipient authorization', async t => {
  const previousFetch = globalThis.fetch, requests = [];
  globalThis.fetch = async (url, { body }) => {
    requests.push({ url, body: JSON.parse(body) });
    return Response.json({ status: 'submitted' });
  };
  const { state, sendScope, stop } = sendingFixture({ image: true });
  t.after(() => { stop(); globalThis.fetch = previousFetch; });
  const original = sendScope.value;
  const image = { dataUrl: 'data:image/png;base64,fixture', fileName: 'fixture.png' };
  sendScope.value = { ...original, contactId: 'fixture-new-friend', targetKey: 'fixture-new-target-key' };
  assert.equal(await state.sendImage(image, original), false);
  sendScope.value = { ...original, targetKey: 'fixture-rebound-target-key' };
  assert.equal(await state.sendImage(image, original), false);
  assert.equal(await state.sendImage(image, sendScope.value), true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/api/wechat/send/image');
  assert.equal(requests[0].body.contactId, original.contactId);
  assert.equal(requests[0].body.targetKey, 'fixture-rebound-target-key');
  assert.equal(state.receiptScope.value.targetKey, 'fixture-rebound-target-key');
});
