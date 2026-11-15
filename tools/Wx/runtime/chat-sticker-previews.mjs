import { createHash } from 'node:crypto';
import { readDefaultStickerCatalog } from '../stickers/default-catalog.mjs';
import { loadDefaultStickerProfile } from '../stickers/default-profile.mjs';
import { readStickerPreview } from './sticker-preview.mjs';

/** Boundary: runtime-issued chat sticker URLs resolve only to this account's known media. */
export function createChatStickerPreviews({ binding, generation, decode }) {
  const media = new Map();
  let defaultProfile;

  async function readMedia({ md5, paths }) {
    try {
      return await readStickerPreview(paths, decode, { animated: true });
    } catch (error) {
      defaultProfile ||= loadDefaultStickerProfile(binding.version).catch(() => null);
      const profile = await defaultProfile;
      if (profile?.defaults.some(item => item.md5 === md5)) {
        const catalog = await readDefaultStickerCatalog(binding);
        const original = catalog.items.find(item => item.native.md5 === md5);
        return { mimeType: 'image/png', base64: original.previewUrl.slice('data:image/png;base64,'.length) };
      }
      throw error;
    }
  }

  return {
    register(md5, paths) {
      const id = `chat-sticker:${createHash('sha256').update(generation).update(md5).digest('hex')}`;
      const item = media.get(id) || { md5, paths };
      media.delete(id);
      media.set(id, item);
      if (media.size > 512) media.delete(media.keys().next().value);
      return `/api/wechat/emoticons/preview?id=${encodeURIComponent(id)}`;
    },
    read(id) {
      const item = media.get(id);
      if (!item) return;
      item.pending ||= readMedia(item).finally(() => { item.pending = null; });
      return item.pending;
    },
  };
}
