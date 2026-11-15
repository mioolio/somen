import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

/** Boundary: enumerate exact sticker paths in the verified account's monthly native cache. */
export async function readChatStickerCachePaths(cacheRoot, md5) {
  if (!cacheRoot || !/^[a-f0-9]{32}$/i.test(md5)) return { originals: [], thumbnails: [] };
  const digest = md5.toLowerCase();
  // Native storage uses the month of cache creation, which may differ from the message month.
  const entries = await readdir(cacheRoot, { withFileTypes: true }).catch(() => []);
  const months = entries.filter(entry => entry.isDirectory() && /^\d{4}-(0[1-9]|1[0-2])$/.test(entry.name))
    .map(entry => entry.name).sort().reverse();
  const originals = months.map(month => join(cacheRoot, month, 'Emoticon', digest.slice(0, 2), digest));
  return { originals, thumbnails: originals.map(path => `${path}.thumb`) };
}
