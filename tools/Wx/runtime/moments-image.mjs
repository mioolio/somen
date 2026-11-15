import { mkdtemp, readFile, realpath, rmdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { decodeMomentsImage } from './moments-image-codec.mjs';
import { renderWxgfPreview } from './wxgf-preview.mjs';
import sharp from 'sharp';

/** Boundary: decode and remove the one-use output of the current native SNS download. */
export async function acquireMomentsMedia(input, { momentsDownloadRoot, momentsImageDownload }) {
  const root = await realpath(await momentsDownloadRoot());
  const networkDirectory = join(root, 'net');
  if ((await realpath(networkDirectory)).toLowerCase() !== networkDirectory.toLowerCase()) throw unavailable(input.kind);
  const directory = await mkdtemp(join(networkDirectory, 'somen-moments-'));
  const scratchPath = join(directory, 'media');
  try {
    const source = await momentsImageDownload({ ...input, scratchPath });
    if (!source.downloaded) {
      const written = await stat(scratchPath).then(file => file.size > 0, () => false);
      throw unavailable(input.kind, written ? 'MOMENTS_DOWNLOAD_UNCONFIRMED' : 'MOMENTS_DOWNLOAD_EMPTY');
    }
    const media = await decodeDownload(scratchPath, source, input.kind);
    return { ...(input.kind === 'preview' ? await createMomentsPreview(media) : media), source: 'wechat-network' };
  } finally {
    try {
      for (const file of [scratchPath, `${scratchPath}.part`]) {
        try { await unlink(file); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
    }
    finally { await rmdir(directory); }
  }
}

async function decodeDownload(path, source, kind) {
  let bytes;
  try {
    if ((await stat(path)).size > 32 * 1024 * 1024) throw unavailable(kind, 'MOMENTS_MEDIA_TOO_LARGE');
    bytes = await readFile(path);
  } catch (error) {
    if (error.code === 'ENOENT') throw unavailable(kind, 'MOMENTS_DOWNLOAD_FILE_MISSING');
    throw error;
  }
  try {
    if (bytes.subarray(0, 6).toString('hex') === '070856320807') bytes = decodeMomentsImage(bytes, source);
    if (kind === 'video') {
      if (bytes.toString('ascii', 4, 8) === 'ftyp') return { mimeType: 'video/mp4', base64: bytes.toString('base64') };
      throw unavailable(kind);
    }
    if (bytes.toString('ascii', 0, 4) === 'wxgf') bytes = await renderWxgfPreview(bytes);
    const mimeType = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png'
      : ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)) ? 'image/gif'
      : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'image/jpeg'
      : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : null;
    if (mimeType) return { mimeType, base64: bytes.toString('base64') };
  } catch { throw unavailable(kind); }
  throw unavailable(kind);
}

/** Boundary: derive a small preview from the same verified content image. */
async function createMomentsPreview(image) {
  const bytes = await sharp(Buffer.from(image.base64, 'base64')).resize(240, 240, { fit: 'cover' }).jpeg().toBuffer();
  return { mimeType: 'image/jpeg', base64: bytes.toString('base64') };
}

function unavailable(kind, code = 'MOMENTS_MEDIA_UNAVAILABLE') {
  return Object.assign(new Error(kind === 'video' ? '微信未返回这段视频。' : '微信未返回这张图片。'), {
    code, statusCode: 502,
  });
}
