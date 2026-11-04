import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readStickerPreview } from '../tools/Wx/runtime/sticker-preview.mjs';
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
