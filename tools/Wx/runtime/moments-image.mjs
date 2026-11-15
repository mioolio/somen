import { readFile, stat } from 'node:fs/promises';
import { decodeMomentsImage } from './moments-image-codec.mjs';
import { renderWxgfPreview } from './wxgf-preview.mjs';
import sharp from 'sharp';

/** Boundary: read one native-selected SNS cache file inside the private worker;
 * decode it without persisting account credentials or exposing its path. */
export async function readMomentsImage(source, { video = false } = {}) {
  try {
    if (video && (await stat(source.path)).size > 32 * 1024 * 1024) throw new Error('MOMENTS_VIDEO_TOO_LARGE');
    let bytes = await readFile(source.path);
    if (bytes.subarray(0, 6).toString('hex') === '070856320807') bytes = decodeMomentsImage(bytes, source);
    if (video) {
      if (bytes.toString('ascii', 4, 8) === 'ftyp') return { mimeType: 'video/mp4', base64: bytes.toString('base64') };
      throw new Error('MOMENTS_VIDEO_FORMAT');
    }
    if (bytes.toString('ascii', 0, 4) === 'wxgf') bytes = await renderWxgfPreview(bytes);
    const mimeType = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png'
      : ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)) ? 'image/gif'
      : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'image/jpeg'
      : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : null;
    if (mimeType) return { mimeType, base64: bytes.toString('base64') };
  } catch (error) {
    throw Object.assign(new Error('朋友圈图片暂不可用。'), {
      code: error.code === 'ENOENT' ? 'MOMENTS_IMAGE_NOT_CACHED' : 'MOMENTS_MEDIA_UNAVAILABLE',
    });
  }
  throw Object.assign(new Error('朋友圈图片暂不可用。'), { code: 'MOMENTS_MEDIA_UNAVAILABLE' });
}

/** Boundary: derive a small preview from the same verified content image. */
export async function createMomentsPreview(image) {
  const bytes = await sharp(Buffer.from(image.base64, 'base64')).resize(240, 240, { fit: 'cover' }).jpeg().toBuffer();
  return { mimeType: 'image/jpeg', base64: bytes.toString('base64') };
}
