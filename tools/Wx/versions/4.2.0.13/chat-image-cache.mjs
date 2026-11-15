import { createHash } from 'node:crypto';
import { open, readdir, realpath } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { decodeMomentsImage } from '../../runtime/moments-image-codec.mjs';
import { renderWxgfPreview } from '../../runtime/wxgf-preview.mjs';

/** Boundary: match a native history digest only within its verified account and chat cache.
 * The private worker receives credentials from this exact version; only verified image bytes leave it. */
const v2 = Buffer.from('070856320807', 'hex');
const validDigest = /^[a-f0-9]{32}$/;
const validMonth = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const validName = /^[a-f0-9]{32}(?:_[ht])?\.dat$/i;
const maxFileSize = 25 * 1024 * 1024;
const maxScannedBytes = 36 * 1024 * 1024;

const unavailable = () => Object.assign(new Error('聊天图片暂不可用。'), { code: 'CHAT_IMAGE_UNAVAILABLE', statusCode: 404 });
const digest = input => createHash('md5').update(input).digest('hex');

function localMonth(createTime) {
  const date = new Date(createTime * 1000);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function imageType(bytes) {
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'image/gif';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
}

async function exactDirectory(path) {
  const resolved = await realpath(path);
  if (resolved.toLowerCase() !== path.toLowerCase()) throw unavailable();
  return readdir(resolved, { withFileTypes: true });
}

async function readBytes(file, credentials, budget, sizes, fileDigests, wanted) {
  if ((await realpath(file)).toLowerCase() !== file.toLowerCase()) return;
  const handle = await open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size < 31 || stat.size > maxFileSize || stat.size > budget.bytes) return;
    const known = fileDigests.get(file);
    if (known?.size === stat.size && known.mtimeMs === stat.mtimeMs && !wanted.has(known.digest)) return;
    const header = Buffer.alloc(15);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    if (bytesRead !== 15 || !header.subarray(0, 6).equals(v2)) return;
    const aesSize = header.readUInt32LE(6), xorSize = header.readUInt32LE(10);
    const encryptedSize = aesSize + 16 - aesSize % 16;
    if (!aesSize || encryptedSize + xorSize > stat.size - 15) return;
    const plaintextSize = stat.size - 15 - encryptedSize + aesSize;
    if (sizes.length && !sizes.includes(plaintextSize)) return;
    budget.bytes -= stat.size;
    budget.scanned.add(file);
    const input = Buffer.alloc(stat.size);
    header.copy(input);
    let offset = 15;
    while (offset < input.length) {
      const { bytesRead } = await handle.read(input, offset, input.length - offset, offset);
      if (!bytesRead) return;
      offset += bytesRead;
    }
    const bytes = decodeMomentsImage(input, credentials), decodedDigest = digest(bytes);
    fileDigests.delete(file);
    fileDigests.set(file, { size: stat.size, mtimeMs: stat.mtimeMs, digest: decodedDigest });
    if (fileDigests.size > 4096) fileDigests.delete(fileDigests.keys().next().value);
    if (wanted.has(decodedDigest)) return bytes;
  } finally { await handle.close(); }
}

export function createChatImageCacheReader(getCredentials) {
  let account;
  const fileDigests = new Map();
  return async source => {
    const { contactId, createTime, imageMd5, imageThumbMd5, imageSize, imageThumbSize } = source;
    const wanted = new Set([imageMd5, imageThumbMd5].filter(value => validDigest.test(value)));
    if (!wanted.size || typeof contactId !== 'string' || !contactId || !Number.isSafeInteger(createTime)) throw unavailable();
    const { cacheRoot, aesKey, xorKey } = await (account ||= getCredentials().catch(error => { account = undefined; throw error; }));
    if (!cacheRoot || basename(cacheRoot).toLowerCase() !== 'cache') throw unavailable();
    const root = await realpath(dirname(cacheRoot)).catch(() => { throw unavailable(); });
    const peer = join(root, 'msg', 'attach', digest(contactId));
    const months = await exactDirectory(peer).catch(() => []);
    const month = localMonth(createTime);
    const names = months.filter(entry => entry.isDirectory() && validMonth.test(entry.name)).map(entry => entry.name).sort().reverse();
    const ordered = [month, ...names.filter(name => name !== month)];
    const hints = [imageSize, imageThumbSize].filter(value => value > 0);
    const sizes = hints.length === wanted.size ? hints : [];
    const budget = { bytes: maxScannedBytes, scanned: new Set() };
    const candidates = [];
    for (const current of ordered) {
      const directory = join(peer, current, 'Img');
      const entries = await exactDirectory(directory).catch(() => []);
      const images = entries.filter(entry => entry.isFile() && validName.test(entry.name)).map(entry => entry.name);
      if (imageThumbMd5) images.sort((left, right) => Number(right.endsWith('_t.dat')) - Number(left.endsWith('_t.dat')));
      candidates.push(...images.slice(0, 180 - candidates.length).map(name => join(directory, name)));
      if (candidates.length === 180) break;
    }
    // CDN lengths prioritize likely matches; only the decrypted digest establishes identity.
    for (const pass of sizes.length ? [sizes, []] : [[]]) {
      for (const file of candidates) {
        if (budget.bytes < 31) throw unavailable();
        if (budget.scanned.has(file)) continue;
        let bytes = await readBytes(file, { aesKey, xorKey }, budget, pass, fileDigests, wanted).catch(() => undefined);
        if (!bytes) continue;
        if (bytes.toString('ascii', 0, 4) === 'wxgf') {
          bytes = await renderWxgfPreview(bytes).catch(() => undefined);
          if (!bytes) continue;
        }
        const mimeType = imageType(bytes);
        if (mimeType) return { mimeType, base64: bytes.toString('base64') };
      }
    }
    throw unavailable();
  };
}
