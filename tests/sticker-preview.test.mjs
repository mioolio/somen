import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runInNewContext } from 'node:vm';
import { readStickerPreview } from '../tools/Wx/runtime/sticker-preview.mjs';
import { createChatStickerPreviews } from '../tools/Wx/runtime/chat-sticker-previews.mjs';
import { createRouter } from '../tools/core/kernel/http/router.mjs';
import { registerStickerRoutes } from '../tools/Wx/server/stickers/register.mjs';

/** Boundary: local raster reading and opaque-id HTTP delivery; no native process or account. */
const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
test('preview reads an existing extensionless GIF after a missing cache candidate', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'somen-sticker-preview-')), path = join(directory, 'favorite');
  t.after(async () => { await unlink(path); await rmdir(directory); });
  await writeFile(path, gif);
  assert.deepEqual(await readStickerPreview([join(directory, 'missing'), path]), { mimeType: 'image/gif', base64: gif.toString('base64') });
  await assert.rejects(readStickerPreview([join(directory, 'missing')]), { code: 'STICKER_PREVIEW_UNAVAILABLE' });
});
test('chat sticker XML registers a scoped preview and keeps only the approved cache filename', async t => {
  const source = await readFile(new URL('../tools/Wx/versions/4.2.0.13/agents/chat-sticker.js', import.meta.url), 'utf8');
  const md5 = '0123456789abcdef0123456789abcdef';
  const parse = value => runInNewContext(`${source}\nchatStickerMd5(xml);`, { xml: value });
  assert.equal(parse(`<msg><emoji thumbmd5="${'0'.repeat(32)}" md5='${md5.toUpperCase()}' /></msg>`), md5);
  assert.equal(parse(`<msg><emoji thumbmd5="${md5}" md5="../private" /></msg>`), undefined);
  assert.equal(parse(`<msg><emoji cdnurl='https://example.invalid/> md5="${md5}"' /></msg>`), undefined);
  const directory = await mkdtemp(join(tmpdir(), 'somen-chat-sticker-'));
  const path = join(directory, md5);
  t.after(async () => { await unlink(path); await rmdir(directory); });
  await writeFile(path, gif);

  const previews = createChatStickerPreviews({ binding: { version: '4.2.0.13' }, generation: 'fixture-binding' });
  const url = previews.register(md5, [path]);
  const id = new URL(url, 'http://localhost').searchParams.get('id');
  assert.match(id, /^chat-sticker:[a-f0-9]{64}$/);
  assert.equal(id.includes(md5), false);
  assert.equal(previews.read(path), undefined);
  assert.equal(previews.register(md5, [path]), url);
  assert.deepEqual(await previews.read(id), { mimeType: 'image/gif', base64: gif.toString('base64') });
});
test('preview HTTP serves raster bytes by opaque id and rejects a file path as an id', async () => {
  const router = createRouter(), calls = [];
  registerStickerRoutes(router.namespace('/api/wechat'), { workspace: {
    readSnapshot: operation => operation({ runtime: { async stickerPreview({ id }) {
      calls.push(id);
      if (id !== 'sticker:fixture') throw Object.assign(new Error('请刷新表情目录。'), { code: 'STICKER_PREVIEW_UNAVAILABLE' });
      return { mimeType: 'image/gif', base64: gif.toString('base64') };
    } } }),
  } });
  const request = async id => {
    const response = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { this.body = body; this.writableEnded = true; } };
    await router.dispatch({ method: 'GET', url: `/api/wechat/emoticons/preview?id=${encodeURIComponent(id)}` }, response);
    return response;
  };
  const result = await request('sticker:fixture');
  assert.equal(result.status, 200); assert.equal(result.headers['Content-Type'], 'image/gif'); assert.deepEqual(result.body, gif);
  assert.equal((await request('C:\\private\\image.gif')).status, 404);
  assert.deepEqual(calls, ['sticker:fixture', 'C:\\private\\image.gif']);
});
