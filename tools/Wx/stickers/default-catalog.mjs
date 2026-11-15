import { loadDefaultStickerProfile } from './default-profile.mjs';
import { locateInstalledDll, openVerifiedImage } from '../emoticons/installed-dll.mjs';
import { readSelectedResources } from './selected-resources.mjs';

/** Boundary: genuine installed game sticker images. Image availability never enables native game-sticker sending. */
const cache = new Map();
async function readGameResources(binding) {
  const profile = await loadDefaultStickerProfile(binding?.version);
  const installation = await locateInstalledDll(binding);
  const key = `${installation.key}:${profile.dllSha256}`;
  let pending = cache.get(key);
  if (!pending) {
    if (cache.size >= 2) cache.clear();
    pending = load(installation, profile).catch(error => { cache.delete(key); throw error; });
    cache.set(key, pending);
  }
  return { defaults: profile.defaults, resources: await pending };
}

export async function readDefaultStickerCatalog(binding) {
  const { defaults, resources } = await readGameResources(binding);
  const items = defaults.map(item => ({ id: `default-sticker:${item.id}`, kind: 'sticker', groupId: 'default-games', title: item.label,
    previewUrl: `data:image/png;base64,${resources.get(item.previewResource).toString('base64')}`,
    native: { key: item.nativeKey, md5: item.md5 } }));
  return { items, groups: [{ id: 'default-games', label: '默认' }], source: 'installed-wechat-resources' };
}

export async function readDefaultStickerGame(binding, { id, result }) {
  const { defaults, resources } = await readGameResources(binding);
  const item = defaults.find(entry => entry.id === id);
  const asset = resources.get(item?.results?.[result]);
  return asset && { mimeType: 'image/png', base64: asset.toString('base64') };
}
async function load(installation, profile) {
  const image = await openVerifiedImage(installation, profile.dllSha256);
  try {
    const selected = profile.defaults.flatMap(item => [item.previewResource, ...Object.values(item.results ?? {})]);
    const resources = await readSelectedResources(image, profile, selected);
    await image.assertUnchanged();
    return resources;
  } finally { await image.close(); }
}
