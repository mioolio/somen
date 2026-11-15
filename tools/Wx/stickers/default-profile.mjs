import { readFile } from 'node:fs/promises';

/** Boundary: version-local default sticker metadata only; no send ABI, user favorites or guessed version fallback. */
export async function loadDefaultStickerProfile(version) {
  if (typeof version !== 'string' || !/^\d{1,4}(?:\.\d{1,4}){3}$/.test(version)) throw unsupported();
  try {
    const directory = new URL(`../versions/${version}/`, import.meta.url);
    const [profile, manifest] = await Promise.all(['default-stickers.json', 'manifest.json']
      .map(async name => JSON.parse(await readFile(new URL(name, directory), 'utf8'))));
    if (profile.schemaVersion !== 1 || profile.version !== version || manifest.version !== version
      || profile.reader !== 'qt-rcc-v3-selected-assets-v1' || profile.dllSha256 !== manifest.dllSha256
      || !/^[a-f0-9]{64}$/.test(profile.dllSha256) || profile.rcc?.version !== 3
      || !Number.isSafeInteger(profile.rcc.nodeCount) || profile.rcc.nodeCount < 1 || profile.rcc.nodeCount > 10000
      || !Number.isSafeInteger(profile.rcc.nameBytes) || profile.rcc.nameBytes < 6 || profile.rcc.nameBytes > 1024 * 1024
      || !Number.isSafeInteger(profile.rcc.dataBytes) || profile.rcc.dataBytes < 4 || profile.rcc.dataBytes > 64 * 1024 * 1024
      || !Array.isArray(profile.defaults) || !profile.defaults.length || profile.defaults.length > 16
      || !Array.isArray(profile.assets) || profile.assets.length > 128) throw unsupported();
    for (const key of ['treeRva', 'nameRva', 'dataRva']) rva(profile.rcc[key]);
    const names = new Set();
    for (const asset of profile.assets) {
      if (typeof asset.resource !== 'string' || !/^(?:[A-Za-z0-9_-]+\/)+[A-Za-z0-9_-]+\.png$/.test(asset.resource)
        || names.has(asset.resource) || !Number.isSafeInteger(asset.nodeIndex) || asset.nodeIndex < 0 || asset.nodeIndex >= profile.rcc.nodeCount
        || asset.flags !== 0 || !Number.isSafeInteger(asset.nameOffset) || asset.nameOffset < 0 || asset.nameOffset + 6 > profile.rcc.nameBytes
        || !Number.isSafeInteger(asset.bytes) || asset.bytes < 24 || asset.bytes > 2 * 1024 * 1024
        || !Number.isSafeInteger(asset.dataOffset) || asset.dataOffset < 0 || asset.dataOffset + 4 + asset.bytes > profile.rcc.dataBytes
        || !/^[a-f0-9]{64}$/.test(asset.sha256) || asset.mime !== 'image/png'
        || !Number.isSafeInteger(asset.width) || asset.width < 1 || asset.width > 1024
        || !Number.isSafeInteger(asset.height) || asset.height < 1 || asset.height > 1024) throw unsupported();
      names.add(asset.resource);
    }
    const ids = new Set();
    for (const item of profile.defaults) {
      if (typeof item.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(item.id) || ids.has(item.id)
        || typeof item.label !== 'string' || !item.label.trim() || item.label.length > 64
        || !/^[a-f0-9]{32}$/.test(item.md5) || !/^[a-z][a-z0-9_]{0,63}$/.test(item.nativeKey)
        || !names.has(item.previewResource)) throw unsupported();
      if (item.results && Object.entries(item.results).some(([result, resource]) =>
        !/^[1-9]\d*$/.test(result) || !names.has(resource))) throw unsupported();
      ids.add(item.id);
    }
    return profile;
  } catch (error) { if (error.code === 'DEFAULT_STICKERS_UNSUPPORTED') throw error; throw unsupported(); }
}
export function rva(value) {
  if (typeof value !== 'string' || !/^0x[0-9a-f]{1,8}$/i.test(value)) throw unsupported();
  return Number(value);
}
function unsupported() { return Object.assign(new Error('当前版本默认表情包暂不可读取。'), { code: 'DEFAULT_STICKERS_UNSUPPORTED' }); }
