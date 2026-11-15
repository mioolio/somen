import { readFile } from 'node:fs/promises';
import { renderWxgfPreview, renderWxgfSticker } from './wxgf-preview.mjs';

/** Boundary: read existing native-issued sticker cache candidates; no downloads,
 * writes or HTTP paths. Only raster image bytes leave the private runtime. */
export async function readStickerPreview(paths, decode = async bytes => bytes, { animated = false } = {}) {
  for (const path of paths) {
    try {
      let bytes = await readFile(path);
      if (!imageType(bytes) && bytes.toString('ascii', 0, 4) !== 'wxgf') bytes = await decode(bytes);
      const media = await encodeRasterPreview(bytes, { animated });
      if (media) return media;
    } catch { /* Another native cache candidate may still be readable. */ }
  }
  throw unavailable();
}

/** Boundary: prepare decoded raster bytes for the worker response. */
export async function encodeRasterPreview(bytes, { animated = false } = {}) {
  if (bytes.toString('ascii', 0, 4) === 'wxgf') bytes = await (animated ? renderWxgfSticker(bytes) : renderWxgfPreview(bytes));
  const mimeType = imageType(bytes);
  return mimeType ? { mimeType, base64: bytes.toString('base64') } : null;
}

function imageType(bytes) {
  return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png'
        : ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)) ? 'image/gif'
        : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'image/jpeg'
        : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : null;
}
function unavailable() { return Object.assign(new Error('本地表情预览暂不可用。'), { code: 'STICKER_PREVIEW_UNAVAILABLE', statusCode: 404 }); }
