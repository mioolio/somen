import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readSelectedResources } from '../tools/Wx/stickers/selected-resources.mjs';
import { loadDefaultStickerProfile } from '../tools/Wx/stickers/default-profile.mjs';

/** Boundary: synthetic resource headers and bounded reads only; no native execution or copied WeChat assets. */
function fixture() {
  const filename = 'dice.png';
  const png = Buffer.alloc(40);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(png);
  png.write('IHDR', 12); png.writeUInt32BE(128, 16); png.writeUInt32BE(128, 20);
  const asset = { resource: `gui/imgs/emoji/${filename}`, nodeIndex: 2, nameOffset: 10, flags: 0,
    dataOffset: 20, bytes: png.length, width: 128, height: 128, sha256: createHash('sha256').update(png).digest('hex') };
  const profile = { rcc: { treeRva: '0x1000', nameRva: '0x2000', dataRva: '0x3000', nameBytes: 1000 }, assets: [asset] };
  const node = Buffer.alloc(22); node.writeUInt32BE(asset.nameOffset); node.writeUInt16BE(0, 4); node.writeUInt32BE(asset.dataOffset, 10);
  const header = Buffer.alloc(6); header.writeUInt16BE(filename.length);
  const encoded = Buffer.from(filename, 'utf16le').swap16();
  const blob = Buffer.alloc(4 + png.length); blob.writeUInt32BE(png.length); png.copy(blob, 4);
  const chunks = new Map([[0x1000 + asset.nodeIndex * 22, node], [0x2000 + asset.nameOffset, header],
    [0x2000 + asset.nameOffset + 6, encoded], [0x3000 + asset.dataOffset, blob]]);
  const reads = [];
  const image = { async readRva(address, size) {
    reads.push({ address, size });
    const data = chunks.get(address); assert.equal(data?.length, size, 'only selected bounded chunks may be read'); return data;
  } };
  return { image, profile, asset, chunks, reads, node, header, blob };
}

test('default previews read only their declared nodes and blobs instead of all GUI resources', async () => {
  const { image, profile, asset, reads } = fixture();
  const items = await readSelectedResources(image, profile, [asset.resource, asset.resource]);
  assert.equal(items.size, 1);
  assert.equal(items.get(asset.resource).length, asset.bytes);
  assert.equal(reads.length, 4);
  assert.ok(reads.every(row => row.size <= asset.bytes + 4));
});

test('undeclared resources, changed node data, oversized names and changed bytes are rejected', async () => {
  const undeclared = fixture();
  await assert.rejects(readSelectedResources(undeclared.image, undeclared.profile, ['../fixture.png']), { code: 'DEFAULT_STICKER_RESOURCE_INVALID' });
  assert.equal(undeclared.reads.length, 0);
  for (const corrupt of [value => value.node.writeUInt32BE(99, 10), value => value.header.writeUInt16BE(300), value => { value.blob[30] ^= 1; }]) {
    const value = fixture(); corrupt(value);
    await assert.rejects(readSelectedResources(value.image, value.profile, [value.asset.resource]), { code: 'DEFAULT_STICKER_RESOURCE_INVALID' });
  }
});

test('version profiles isolate default game stickers and unknown versions never fall back', async () => {
  const profile = await loadDefaultStickerProfile('4.2.0.11');
  assert.deepEqual(profile.defaults.map(item => item.id), ['dice', 'rock-paper-scissors']);
  assert.equal(profile.nativeSendValidated, false);
  await assert.rejects(loadDefaultStickerProfile('../4.2.0.11'), { code: 'DEFAULT_STICKERS_UNSUPPORTED' });
  await assert.rejects(loadDefaultStickerProfile('99.99.99.99'), { code: 'DEFAULT_STICKERS_UNSUPPORTED' });
});
