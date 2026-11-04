import { loadDefaultStickerProfile } from './default-profile.mjs';
import { locateInstalledDll, openVerifiedImage } from '../emoticons/installed-dll.mjs';
import { readSelectedResources } from './selected-resources.mjs';

/** Boundary: genuine installed dice/rock-paper-scissors previews. Image availability never enables native game-sticker sending. */
const cache = new Map();
export async function readDefaultStickerCatalog(binding) {
  const profile = await loadDefaultStickerProfile(binding?.version);
  const installation = await locateInstalledDll(binding);
  const key = `${installation.key}:${profile.dllSha256}`;
  let pending = cache.get(key);
  if (!pending) {
    if (cache.size >= 2) cache.clear();
    pending = load(installation, profile).catch(error => { cache.delete(key); throw error; });
    cache.set(key, pending);
  }
  return { items: structuredClone(await pending), groups: [{ id: 'default-games', label: '默认' }], source: 'installed-wechat-resources' };
}
async function load(installation, profile) {
  const image = await openVerifiedImage(installation, profile.dllSha256);
  try {
    const resources = await readSelectedResources(image, profile, profile.defaults.map(item => item.previewResource));
    await image.assertUnchanged();
    return profile.defaults.map(item => ({ id: `default-sticker:${item.id}`, kind: 'sticker', groupId: 'default-games', title: item.label,
      previewUrl: `data:image/png;base64,${resources.get(item.previewResource).toString('base64')}`,
      native: { key: item.nativeKey, md5: item.md5 } }));
  } finally { await image.close(); }
}
