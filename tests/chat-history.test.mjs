import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { registerChatRoutes } from '../tools/Wx/server/chats/register.mjs';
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
