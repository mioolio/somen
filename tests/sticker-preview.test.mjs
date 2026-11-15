import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runInNewContext } from 'node:vm';
import { readStickerPreview } from '../tools/Wx/runtime/sticker-preview.mjs';
import { createChatStickerPreviews } from '../tools/Wx/runtime/chat-sticker-previews.mjs';
import { createRouter } from '../tools/core/kernel/http/router.mjs';
import { registerStickerRoutes } from '../tools/Wx/server/stickers/register.mjs';
import { createStickerService } from '../tools/Wx/server/stickers/service.mjs';
import { queueAutomaticChatSticker } from '../tools/Wx/panel/utils/chat-sticker-queue.js';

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
  const { stickerPreviewUrl: url } = previews.register({ md5, paths: [path] });
  const id = new URL(url, 'http://localhost').searchParams.get('id');
  assert.match(id, /^chat-sticker:[a-f0-9]{64}$/);
  assert.equal(id.includes(md5), false);
  assert.equal(previews.read(path), undefined);
  assert.equal(previews.register({ md5, paths: [path] }).stickerPreviewUrl, url);
  assert.deepEqual(await previews.read(id), { mimeType: 'image/gif', base64: gif.toString('base64') });
});
test('chat history prefers the full sticker and decodes its account thumbnail when the original is absent', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'somen-sticker-thumb-'));
  const source = await readFile(new URL('../tools/Wx/versions/4.2.0.13/agents/chat-sticker.js', import.meta.url), 'utf8');
  const md5 = '0123456789abcdef0123456789abcdef';
  const fullRoot = join(directory, 'Persist');
  const thumbRoot = join(directory, 'Thumb');
  const full = join(fullRoot, '01', md5);
  const thumb = join(thumbRoot, '01', `${md5}.thumb`);
  const paths = runInNewContext(`${source}\nchatStickerPaths(md5, root, [fullRoot]);`, { md5, root: directory, fullRoot });
  assert.deepEqual([...paths], [full, thumb]);
  await mkdir(join(fullRoot, '01'), { recursive: true });
  await mkdir(join(thumbRoot, '01'), { recursive: true });
  const encrypted = Buffer.alloc(32, 3);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yuoIAAAAASUVORK5CYII=', 'base64');
  await writeFile(full, gif);
  await writeFile(thumb, encrypted);
  t.after(async () => {
    await unlink(thumb);
    for (const root of [fullRoot, thumbRoot]) { await rmdir(join(root, '01')); await rmdir(root); }
    await rmdir(directory);
  });
  const decode = async bytes => { assert.deepEqual(bytes, encrypted); return png; };
  try {
    assert.deepEqual(await readStickerPreview(paths, decode, { animated: true }), { mimeType: 'image/gif', base64: gif.toString('base64') });
  } finally { await unlink(full); }
  assert.deepEqual(await readStickerPreview(paths, decode, { animated: true }), { mimeType: 'image/png', base64: png.toString('base64') });
});
test('game results are read from gameext and get separate previews without native acquisition', async () => {
  const source = await readFile(new URL('../tools/Wx/versions/4.2.0.13/agents/chat-sticker.js', import.meta.url), 'utf8');
  const parse = (type, content) => runInNewContext(`${source}\nchatStickerGame(xml);`, {
    xml: `<msg><emoji md5="${'0'.repeat(32)}" /><gameext type="${type}" content="${content}" /></msg>`,
  });
  const dice = Array.from({ length: 6 }, (_, index) => parse(2, index + 4));
  const hands = Array.from({ length: 3 }, (_, index) => parse(1, index + 1));
  assert.deepEqual(dice.map(game => game.result), [4, 5, 6, 7, 8, 9]);
  assert.deepEqual(hands.map(game => game.result), [1, 2, 3]);
  assert.equal(parse(2, 3).result, null);
  assert.equal(parse(1, 4).result, null);
  assert.equal(parse(3, 1), undefined);
  const previews = createChatStickerPreviews({ binding: { version: '4.2.0.13' }, generation: 'fixture-game' });
  const entries = [...dice, ...hands].map(game => previews.register({ game, md5: '0'.repeat(32) }));
  assert.ok(entries.every(entry => !entry.stickerLoadId));
  assert.equal(new Set(entries.map(entry => entry.stickerPreviewUrl)).size, 9);
});
test('chat sticker recovery uses the exact registered message only after local cache misses', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'somen-sticker-recover-'));
  const md5 = '0123456789abcdef0123456789abcdef';
  const month = join(directory, '2026-11', 'Emoticon', '01');
  const nativePath = join(month, md5);
  await mkdir(month, { recursive: true });
  t.after(async () => {
    await unlink(nativePath);
    for (const path of [month, join(directory, '2026-11', 'Emoticon'), join(directory, '2026-11'), directory]) await rmdir(path);
  });
  const original = { contactId: 'fixture-friend', serverId: '123', createTime: 1793800000, isSelf: false };
  const acquired = [];
  let decodes = 0;
  const previews = createChatStickerPreviews({ binding: { version: '4.2.0.13' }, generation: 'fixture-binding', async decode(bytes) {
    assert.equal(bytes[0], 3);
    decodes++;
    return gif;
  }, async acquire(source) {
    acquired.push(source);
    await writeFile(nativePath, Buffer.alloc(32, 3));
    return { path: nativePath, prepared: true };
  } });
  const { stickerLoadId: wanted } = previews.register({ md5, cacheRoot: directory, source: original });
  const { stickerLoadId: other } = previews.register({ md5, cacheRoot: directory, source: { ...original, serverId: '124' } });
  assert.notEqual(wanted, other);
  await assert.rejects(previews.read(wanted), { code: 'STICKER_PREVIEW_UNAVAILABLE' });
  await assert.rejects(previews.load(nativePath), { code: 'STICKER_PREVIEW_UNAVAILABLE' });
  assert.deepEqual(acquired, []);
  assert.deepEqual(await Promise.all([previews.load(wanted, { automatic: true }), previews.load(other, { automatic: true })]), [
    { ready: true }, { ready: true },
  ]);
  assert.deepEqual(acquired, [original]);
  assert.deepEqual(await previews.read(other), { mimeType: 'image/gif', base64: gif.toString('base64') });
  assert.deepEqual(await previews.load(other), { ready: true });
  assert.deepEqual(acquired, [original]);
  assert.equal(decodes, 1);
});
test('automatic sticker recovery does not retry a failed asset or continue after a native error', async () => {
  const original = { contactId: 'fixture-friend', createTime: 1793800000, isSelf: false };
  const acquired = [];
  const previews = createChatStickerPreviews({ binding: { version: '4.2.0.13' }, generation: 'fixture-binding', async acquire(source) {
    acquired.push(source.serverId);
    if (source.serverId === '3') throw new Error('E_PROLOGUE:56e5fb8');
    return { path: '', reason: 'STICKER_RESOURCE_NOT_READY' };
  } });
  const register = (md5, serverId) => previews.register({ md5, source: { ...original, serverId } }).stickerLoadId;
  const automatic = { automatic: true };
  const unavailable = register('1'.repeat(32), '1');
  const same = register('1'.repeat(32), '2');
  const blocked = register('3'.repeat(32), '3');
  const later = register('4'.repeat(32), '4');
  await assert.rejects(previews.load(unavailable, automatic), { code: 'STICKER_RESOURCE_NOT_READY' });
  await assert.rejects(previews.load(same, automatic), { code: 'STICKER_PREVIEW_UNAVAILABLE' });
  await assert.rejects(previews.load(blocked, automatic), /E_PROLOGUE/);
  await assert.rejects(previews.load(later, automatic), { code: 'STICKER_PREVIEW_UNAVAILABLE' });
  await assert.rejects(previews.load(later), { code: 'STICKER_RESOURCE_NOT_READY' });
  assert.deepEqual(acquired, ['1', '3', '4']);
});
test('the browser does not skip queued messages and the server admits only one concurrent automatic load', async () => {
  const browser = Promise.withResolvers();
  const calls = [];
  const jobs = [queueAutomaticChatSticker(async () => { await browser.promise; calls.push(1); })];
  for (const item of [2, 3, 4, 5]) jobs.push(queueAutomaticChatSticker(() => calls.push(item)));
  assert.deepEqual(calls, []);
  browser.resolve();
  await Promise.all(jobs);
  assert.deepEqual(calls, [1, 2, 3, 4, 5]);

  const worker = Promise.withResolvers();
  const loads = [];
  const stickers = createStickerService({ workspace: { readNative(operation, options) {
    assert.deepEqual(options, { attach: false });
    return operation({ runtime: { acquireChatSticker(input) { loads.push(input); return worker.promise; } } });
  } } });
  const automatic = { automatic: true };
  const first = stickers.loadChat('chat-sticker:one', automatic);
  const duplicate = stickers.loadChat('chat-sticker:one', automatic);
  await assert.rejects(stickers.loadChat('chat-sticker:two', automatic), { code: 'STICKER_AUTO_LOAD_BUSY' });
  worker.resolve({ ready: true });
  assert.deepEqual(await Promise.all([first, duplicate]), [{ ready: true }, { ready: true }]);
  assert.deepEqual(loads, [{ id: 'chat-sticker:one', automatic: true }]);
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
test('chat sticker loading forwards only an opaque id to the existing workspace runtime', async () => {
  const router = createRouter();
  const calls = [];
  registerStickerRoutes(router.namespace('/api/wechat'), { workspace: {
    readNative(operation, options) {
      assert.deepEqual(options, { attach: false });
      return operation({ runtime: { acquireChatSticker(input) {
        calls.push(input);
        if (input.id === 'chat-sticker:occupied') throw new Error('E_PROLOGUE:56e5fb8');
        return { ready: true };
      } } });
    },
  } });
  const load = async id => {
    const request = {
      method: 'POST', url: '/api/wechat/emoticons/chat/load', headers: { 'content-type': 'application/json' },
      async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ id, contactId: 'untrusted' })); },
    };
    const response = { writeHead(status) { this.status = status; }, end(body) { this.writableEnded = true; this.body = body; } };
    await router.dispatch(request, response);
    return response;
  };
  const response = await load('chat-sticker:fixture');
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(response.body), { ready: true });
  assert.deepEqual(calls, [{ id: 'chat-sticker:fixture' }]);
  const occupied = await load('chat-sticker:occupied');
  assert.equal(occupied.status, 409);
  assert.equal(JSON.parse(occupied.body).error.code, 'STICKER_CAPTURE_ENTRY_CHANGED');
});
