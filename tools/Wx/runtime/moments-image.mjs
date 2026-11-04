import { readFile } from 'node:fs/promises';
import { decodeMomentsImage } from './moments-image-codec.mjs';
import { renderWxgfPreview } from './wxgf-preview.mjs';

/** Boundary: read one native-selected SNS cache file inside the private worker;
 * decode it without persisting account credentials or exposing its path. */
export async function readMomentsImage(source) {
  try {
    let bytes = decodeMomentsImage(await readFile(source.path), source);
    if (bytes.toString('ascii', 0, 4) === 'wxgf') bytes = await renderWxgfPreview(bytes);
    const mimeType = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png'
      : ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)) ? 'image/gif'
      : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'image/jpeg'
      : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : null;
    if (mimeType) return { mimeType, base64: bytes.toString('base64') };
  } catch { /* Native paths, credentials and crypto details stay private. */ }
  throw Object.assign(new Error('朋友圈图片暂不可用。'), { code: 'MOMENTS_MEDIA_UNAVAILABLE' });
}
