import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { registerChatRoutes } from '../tools/Wx/server/chats/register.mjs';
import { createChatArchive } from '../tools/Wx/server/chats/archive.mjs';
import { registerChatImageRoute } from '../tools/Wx/server/chats/image.mjs';
import { createChatImagePreviews } from '../tools/Wx/runtime/chat-image-previews.mjs';
import { createRouter } from '../tools/core/kernel/http/router.mjs';

/** Boundary: inclusive native paging and recalled-message archive, using synthetic data. */
test('chat pages preserve same-second rows and recover only matching archived recall originals', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'somen-chat-'));
  const routes = new Map();
  const router = { get: (path, handler) => routes.set(path, handler) };
  const binding = { accountId: 'account-a' };
  const chatId = 'group-fixture@chatroom';
  let records = Array.from({ length: 54 }, (_, index) => ({ serverId: String(index + 1),
    type: '1', createTime: index >= 48 ? '100' : String(200 - index), content: `fixture ${index + 1}` }));
  const runtime = {
    contacts: async () => ({ contacts: [{ id: chatId, displayName: '测试群' }] }),
    chatHistory: async ({ limit, endTime }) => records.filter(row => endTime === undefined || Number(row.createTime) <= endTime).slice(0, limit),
  };
  let traceEnabled = true;
  const settings = { get: () => ({ traceEnabled }) };
  const workspace = {
    readConversations: async () => ({ accountId: binding.accountId, items: (await runtime.contacts()).contacts }),
    readNative: operation => operation({ binding, runtime }),
  };
  const close = registerChatRoutes(router, workspace, directory, settings, {
    remember: async ({ accountId }) => ({ recentIds: accountId === 'account-a' ? [chatId] : [], items: [] }),
  });
  const history = (before = null) => routes.get('/chats/history')({ url: new URL(`http://localhost/?contactId=${chatId}${before === null ? '' : `&before=${before}`}`) });
  try {
    assert.deepEqual(await routes.get('/chats')({ url: new URL('http://localhost/') }), { items: [{ id: chatId, displayName: '测试群' }], recentIds: [chatId], recentItems: [] });
    const first = await history();
    assert.equal(first.items.length, 48);
    assert.equal(first.nextCursor, 100);
    const older = await history(first.nextCursor);
    assert.equal(older.items.length, 6);
    assert.equal(older.nextCursor, null);

    traceEnabled = false;
    records = [{ serverId: '88', type: '1', createTime: '201', content: 'trace disabled' }];
    await history();
    records = [{ serverId: '90', type: '10002', createTime: '201', recalled: true, recalledServerId: '1' },
      { serverId: '51', type: '10002', createTime: '100', recalled: true },
      { serverId: '52', type: '10002', createTime: '100' },
      { serverId: '88', type: '10002', createTime: '202', recalled: true }];
    const recalled = await history();
    assert.equal(recalled.items[0].recalledMessage.content, 'fixture 1');
    assert.equal(recalled.items[1].recalledMessage.content, 'fixture 51');
    assert.equal(recalled.items[2].recalledMessage, undefined);
    assert.equal(recalled.items[3].recalledMessage, undefined);

    binding.accountId = 'account-b';
    assert.ok((await history()).items.every(row => !row.recalledMessage));
  } finally {
    close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('cached history opens independently of native work and never returns obsolete runtime media', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'somen-chat-snapshot-'));
  const routes = new Map();
  const router = { get: (path, handler) => routes.set(path, handler) };
  let binding = { pid: 123, startedAt: 'fixture-lifetime', accountId: 'fixture-self' };
  const key = () => `${binding.pid}:${binding.startedAt}:${binding.accountId}`;
  let nativeReads = 0;
  const runtime = { chatHistory: async () => [
    { serverId: '1', type: '3', createTime: '10', senderUsername: binding.accountId, imagePreviewUrl: '/fixture-image' },
    { serverId: '2', type: '47', createTime: '11', senderUsername: 'fixture-peer', stickerPreviewUrl: '/fixture-sticker', stickerLoadId: 'old' },
  ] };
  const workspace = {
    readSnapshot: operation => operation({ binding }),
    readNative: operation => { nativeReads++; return operation({ binding, runtime }); },
  };
  const connect = () => registerChatRoutes(router, workspace, directory, { get: () => ({ traceEnabled: true }) }, {});
  const request = (path, bindingKey = key()) => routes.get(path)({
    url: new URL(`http://localhost/?${new URLSearchParams({ contactId: 'fixture-peer', bindingKey })}`),
  });
  const cache = '/chats/history/cached', live = '/chats/history';
  let close = connect();
  try {
    assert.deepEqual(request(cache), { items: [] });
    assert.equal(nativeReads, 0);
    const active = await request(live);
    assert.equal(active.items[0].imagePreviewUrl, '/fixture-image');
    assert.equal(active.items[1].stickerLoadId, 'old');
    close();

    // Old versions recorded session-specific reference fields in saved rows.
    const legacy = new DatabaseSync(join(directory, 'chat-archive.sqlite'));
    try {
      legacy.exec(`UPDATE messages SET message = json_set(message, '$.imagePreviewUrl', '/legacy-image',
        '$.stickerPreviewUrl', '/legacy-sticker', '$.stickerLoadId', 'legacy')`);
    } finally { legacy.close(); }
    close = connect();
    const oldKey = key();
    const first = request(cache);
    assert.deepEqual(first.items.map(row => [row.serverId, row.isSelf]), [['2', false], ['1', true]]);
    assert.ok(first.items.every(row => !row.imagePreviewUrl && !row.stickerPreviewUrl && !row.stickerLoadId));
    binding = { ...binding, pid: binding.pid + 1 };
    assert.throws(() => request(cache, oldKey), { code: 'CHAT_BINDING_CHANGED' });
    await assert.rejects(request(live, oldKey), { code: 'CHAT_BINDING_CHANGED' });
    assert.deepEqual(request(cache), first);
    binding = { ...binding, accountId: 'fixture-other' };
    assert.deepEqual(request(cache), { items: [] });
    assert.equal(nativeReads, 1);
  } finally {
    close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('chat image route returns raster bytes while keeping the native source private', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yuoIAAAAASUVORK5CYII=', 'base64');
  const source = { contactId: 'fixture', serverId: '7', createTime: 1793800000, imageMd5: 'a'.repeat(32) };
  const images = createChatImagePreviews({ generation: 'fixture', async read(value) {
    assert.deepEqual(value, source);
    return { mimeType: 'image/png', base64: png.toString('base64') };
  } });
  const path = images.register(source), router = createRouter();
  assert.equal(path.includes(source.imageMd5), false);
  const runtime = { chatImage: ({ id }) => images.read(id) };
  registerChatImageRoute(router.namespace('/api/wechat'), { readSnapshot: operation => operation({ runtime }) });
  async function get(url) {
    const response = { writeHead(status, headers) { Object.assign(this, { status, headers }); }, end(body) { this.body = body; this.writableEnded = true; } };
    await router.dispatch({ method: 'GET', url }, response);
    return response;
  }
  const result = await get(path);
  assert.equal(result.status, 200);
  assert.equal(result.headers['Content-Type'], 'image/png');
  assert.deepEqual(result.body, png);
  assert.equal((await get('/api/wechat/chats/image?id=' + source.imageMd5)).status, 404);
});

test('archived share rows gain their parsed quote after the next live read', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'somen-quote-'));
  const archive = createChatArchive(directory);
  const account = 'fixture-account', chat = 'fixture-chat';
  const legacy = { serverId: '24', type: '49', createTime: '21', content: '<appmsg><type>57</type></appmsg>' };
  const reply = { ...legacy, subType: '57', content: '答复', quote: { author: '测试好友', content: '原消息' } };
  try {
    archive.remember(account, chat, [legacy], true);
    assert.deepEqual(archive.latest(account, chat, 4), [{ ...legacy, content: '' }]);
    archive.remember(account, chat, [reply], true);
    archive.remember(account, chat, [legacy], true);
    assert.deepEqual(archive.latest(account, chat, 4), [reply]);
    assert.equal(archive.remember(account, chat, [{ serverId: '25', recalled: true, recalledServerId: '24' }], false)[0].recalledMessage.quote.content, '原消息');
  } finally {
    archive.close();
    await rm(directory, { recursive: true, force: true });
  }
});
