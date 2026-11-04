import { createHash } from 'node:crypto';
import { rva } from './default-profile.mjs';

/** Boundary: read only declared PNG nodes from a hash-verified Qt image; never expands or extracts the complete GUI resource tree. */
export async function readSelectedResources(image, profile, requested) {
  const resources = new Map();
  for (const name of new Set(requested)) {
    const asset = profile.assets.find(item => item.resource === name);
    if (!asset) throw invalid();
    const node = await image.readRva(rva(profile.rcc.treeRva) + asset.nodeIndex * 22, 22);
    if (node.readUInt32BE(0) !== asset.nameOffset || node.readUInt16BE(4) !== asset.flags
      || node.readUInt32BE(10) !== asset.dataOffset) throw invalid();
    const header = await image.readRva(rva(profile.rcc.nameRva) + asset.nameOffset, 6);
    const length = header.readUInt16BE(0);
    if (!length || length > 260 || asset.nameOffset + 6 + length * 2 > profile.rcc.nameBytes) throw invalid();
    const encoded = await image.readRva(rva(profile.rcc.nameRva) + asset.nameOffset + 6, length * 2);
    const filename = Buffer.from(encoded).swap16().toString('utf16le');
    if (filename !== name.split('/').at(-1)) throw invalid();
    const data = await image.readRva(rva(profile.rcc.dataRva) + asset.dataOffset, 4 + asset.bytes);
    const png = data.subarray(4);
    if (data.readUInt32BE(0) !== asset.bytes || !png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
      || png.toString('ascii', 12, 16) !== 'IHDR' || png.readUInt32BE(16) !== asset.width || png.readUInt32BE(20) !== asset.height
      || createHash('sha256').update(png).digest('hex') !== asset.sha256) throw invalid();
    resources.set(name, png);
  }
  return resources;
}
function invalid() { return Object.assign(new Error('默认表情包资源校验未通过。'), { code: 'DEFAULT_STICKER_RESOURCE_INVALID' }); }
