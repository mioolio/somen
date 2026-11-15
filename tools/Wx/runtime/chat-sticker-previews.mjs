import { createHash } from 'node:crypto';
import { readDefaultStickerCatalog } from '../stickers/default-catalog.mjs';
import { loadDefaultStickerProfile } from '../stickers/default-profile.mjs';
import { readChatStickerCachePaths } from './chat-sticker-cache.mjs';
import { readStickerPreview } from './sticker-preview.mjs';

/** Boundary: runtime-issued chat sticker URLs and acquisitions stay in the selected account. */
export function createChatStickerPreviews({ binding, generation, decode, acquire }) {
  const media = new Map();
  let defaultProfile;
  const readImages = paths => readStickerPreview(paths, decode, { animated: true });
  const unavailable = () => Object.assign(new Error('表情包暂不可用。'), { code: 'STICKER_PREVIEW_UNAVAILABLE', statusCode: 404 });

  async function readMedia({ md5, paths, cacheRoot, acquiredPath }) {
    const originals = paths.filter(path => !path.endsWith('.thumb'));
    const original = await readImages(acquiredPath ? [acquiredPath, ...originals] : originals).catch(() => null);
    if (original) return original;

    const monthly = await readChatStickerCachePaths(cacheRoot, md5);
    const cached = await readImages([...monthly.originals, ...paths.filter(path => path.endsWith('.thumb')), ...monthly.thumbnails]).catch(() => null);
    if (cached) return cached;

    if (md5) {
      defaultProfile ||= loadDefaultStickerProfile(binding.version).catch(() => null);
      if ((await defaultProfile)?.defaults.some(item => item.md5 === md5)) {
        const catalog = await readDefaultStickerCatalog(binding);
        const item = catalog.items.find(item => item.native.md5 === md5);
        return { mimeType: 'image/png', base64: item.previewUrl.slice('data:image/png;base64,'.length) };
      }
    }
    throw unavailable();
  }

  return {
    register({ md5, paths = [], cacheRoot, source }) {
      const key = source ? [generation, source.contactId, source.serverId, source.createTime] : [generation, md5];
      const id = `chat-sticker:${createHash('sha256').update(JSON.stringify(key)).digest('hex')}`;
      const item = media.get(id) || {};
      Object.assign(item, { md5, paths, cacheRoot, source });
      media.delete(id);
      media.set(id, item);
      if (media.size > 512) media.delete(media.keys().next().value);
      return { stickerPreviewUrl: `/api/wechat/emoticons/preview?id=${encodeURIComponent(id)}`, ...(source ? { stickerLoadId: id } : {}) };
    },
    read(id) {
      const item = media.get(id);
      if (!item) return;
      item.pending ||= readMedia(item).finally(() => { item.pending = null; });
      return item.pending;
    },
    async load(id) {
      const item = media.get(id);
      if (!item?.source) throw unavailable();
      const local = await readMedia(item).catch(error => {
        if (error.code !== 'STICKER_PREVIEW_UNAVAILABLE') throw error;
      });
      if (!local) {
        const { path } = await acquire(item.source);
        if (!path) throw unavailable();
        await readImages([path]);
        item.acquiredPath = path;
      }
      return { ready: true };
    },
  };
}
