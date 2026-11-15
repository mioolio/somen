import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readChatStickerCachePaths } from '../chat-sticker-cache.mjs';

/** Boundary: synthetic account cache directories; never reads an installed client's cache. */
test('checks every existing cache month for the same sticker and preserves distinct original and thumbnail paths', async t => {
  const root = await mkdtemp(join(tmpdir(), 'somen-sticker-cache-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  await Promise.all(['2026-09', '2026-11', '2026-13', 'other'].map(name => mkdir(join(root, name))));
  await writeFile(join(root, '2026-12'), 'not a directory');
  const digest = '0123456789abcdef0123456789abcdef';
  const originals = ['2026-11', '2026-09'].map(month => join(root, month, 'Emoticon', '01', digest));
  const thumbnails = originals.map(path => `${path}.thumb`);
  assert.deepEqual(await readChatStickerCachePaths(root, digest.toUpperCase()), { originals, thumbnails });
  assert.deepEqual(await readChatStickerCachePaths(join(root, 'missing'), digest), { originals: [], thumbnails: [] });
  assert.deepEqual(await readChatStickerCachePaths(root, '../emoticon-elsewhere'), { originals: [], thumbnails: [] });
});
