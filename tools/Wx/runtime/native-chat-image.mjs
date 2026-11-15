import { stat } from 'node:fs/promises';
import { decodeMomentsImage } from './moments-image-codec.mjs';
import { encodeRasterPreview, readStickerPreview } from './sticker-preview.mjs';
import { unavailableChatImage } from './chat-image-previews.mjs';

/** Boundary: deliver raster bytes returned by this account's native chat image loader. */
export async function readNativeChatImage(resource) {
  try {
    if (Buffer.isBuffer(resource) || resource instanceof ArrayBuffer) {
      const media = await encodeRasterPreview(Buffer.from(resource));
      if (media) return { ...media, source: 'wechat-native-chat-image' };
    } else if (resource?.path) {
      const file = await stat(resource.path);
      if (file.isFile() && file.size <= 25 * 1024 * 1024) {
        const media = await readStickerPreview([resource.path], bytes => decodeMomentsImage(bytes, resource));
        return { ...media, source: 'wechat-native-chat-image-path' };
      }
    }
  } catch { /* The verified native path did not yield a supported image. */ }
  throw unavailableChatImage();
}
