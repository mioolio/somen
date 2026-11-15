import { createHash } from 'node:crypto';
import { readDefaultStickerCatalog, readDefaultStickerGame } from '../stickers/default-catalog.mjs';
import { loadDefaultStickerProfile } from '../stickers/default-profile.mjs';
import { readChatStickerCachePaths } from './chat-sticker-cache.mjs';
import { readStickerPreview } from './sticker-preview.mjs';

const failureMessages = {
  STICKER_RECORD_NOT_FOUND: '微信没有返回这条表情消息。',
  STICKER_SOURCE_NOT_CAPTURED: '微信未提供这条消息的表情资源。',
  STICKER_MODEL_UNSUPPORTED: '这张表情包的微信资源类型尚未适配。',
  STICKER_RESOURCE_NOT_READY: '微信未能取得表情包文件。',
  STICKER_RESOURCE_FORMAT_UNAVAILABLE: '表情包文件解码失败。',
};

/** Boundary: runtime-issued chat sticker URLs and acquisitions stay in the selected account. */
export function createChatStickerPreviews({ binding, generation, decode, acquire }) {
  const media = new Map(), assets = new Map(), previews = new Map();
  const previewByteLimit = 16 * 1024 * 1024;
  let defaultProfile, previewBytes = 0, automaticPaused = false;
  const readImages = paths => readStickerPreview(paths, decode, { animated: true });
  const unavailable = (code = 'STICKER_PREVIEW_UNAVAILABLE') =>
    Object.assign(new Error(failureMessages[code] ?? '表情包暂不可用。'), { code, statusCode: 404 });

  async function readMedia({ md5, game, paths, cacheRoot, acquiredPath }) {
    if (game) {
      const preview = await readDefaultStickerGame(binding, game);
      if (preview) return preview;
      throw unavailable();
    }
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

  function rememberPreview(asset, preview) {
    const bytes = preview.base64.length;
    if (bytes > previewByteLimit) return preview;
    const previous = previews.get(asset.key);
    if (previous) previewBytes -= previous.base64.length;
    previews.delete(asset.key);
    previews.set(asset.key, preview);
    previewBytes += bytes;
    while (previews.size > 64 || previewBytes > previewByteLimit) {
      const [key, old] = previews.entries().next().value;
      previewBytes -= old.base64.length;
      previews.delete(key);
    }
    return preview;
  }

  async function read(asset, reuseMiss = false) {
    const cached = previews.get(asset.key);
    if (cached) return rememberPreview(asset, cached);
    if (reuseMiss && Date.now() - asset.missedAt < 1500) throw unavailable();
    asset.pendingRead ||= readMedia(asset).then(preview => rememberPreview(asset, preview)).catch(error => {
      if (error.code === 'STICKER_PREVIEW_UNAVAILABLE') asset.missedAt = Date.now();
      throw error;
    }).finally(() => { asset.pendingRead = null; });
    return asset.pendingRead;
  }

  async function load(asset, source, automatic) {
    try {
      await read(asset, automatic);
      return { ready: true };
    } catch (error) {
      if (error.code !== 'STICKER_PREVIEW_UNAVAILABLE') throw error;
      if (automatic && (automaticPaused || asset.acquisitionAttempted)) throw error;
    }
    asset.acquisitionAttempted = true;
    let result;
    try { result = await acquire(source); }
    catch (error) {
      // Stop background work after the native capture entry/lifetime is uncertain.
      automaticPaused = true;
      throw error;
    }
    if (!result.path) throw unavailable(result.reason);
    const preview = await readImages([result.path]).catch(error => {
      if (error.code === 'STICKER_PREVIEW_UNAVAILABLE') throw unavailable('STICKER_RESOURCE_FORMAT_UNAVAILABLE');
      throw error;
    });
    rememberPreview(asset, preview);
    asset.acquiredPath = result.path;
    return { ready: true };
  }

  return {
    register({ md5, game, paths = [], cacheRoot, source }) {
      const gameKey = game && `game:${game.id}:${game.result}`;
      const key = source ? [generation, source.contactId, source.serverId, source.createTime] : [generation, gameKey || md5];
      const id = `chat-sticker:${createHash('sha256').update(JSON.stringify(key)).digest('hex')}`;
      const assetKey = gameKey || md5 || id;
      const asset = assets.get(assetKey) || { key: assetKey };
      Object.assign(asset, { md5, game, paths, cacheRoot });
      assets.delete(assetKey);
      assets.set(assetKey, asset);
      if (assets.size > 512) assets.delete(assets.keys().next().value);
      media.delete(id);
      media.set(id, { asset, source });
      if (media.size > 512) media.delete(media.keys().next().value);
      return { stickerPreviewUrl: `/api/wechat/emoticons/preview?id=${encodeURIComponent(id)}`, ...(source ? { stickerLoadId: id } : {}) };
    },
    read(id) {
      const item = media.get(id);
      if (item) return read(item.asset);
    },
    async load(id, { automatic = false } = {}) {
      const item = media.get(id);
      if (!item?.source) throw unavailable();
      const { asset, source } = item;
      asset.pendingLoad ||= load(asset, source, automatic).finally(() => { asset.pendingLoad = null; });
      return asset.pendingLoad;
    },
  };
}
