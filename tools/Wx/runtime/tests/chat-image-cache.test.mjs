import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { createChatImageCacheReader } from '../../versions/4.2.0.13/chat-image-cache.mjs';

/** Boundary: synthetic type 3 XML and exact local image cache matching. No real accounts or processes. */
const md5 = bytes => createHash('md5').update(bytes).digest('hex');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yuoIAAAAASUVORK5CYII=', 'base64');
const gif = Buffer.from('R0lGODlhAQABAIABAAAAAP///yH/C05FVFNDQVBFMi4wAwEAAAAh+QQECgAAACwAAAAAAQABAAACAkQBADs=', 'base64');

function v2(bytes, aesKey, xorKey) {
  const header = Buffer.alloc(15);
  Buffer.from('070856320807', 'hex').copy(header);
  header.writeUInt32LE(16, 6);
  header.writeUInt32LE(8, 10);
  const cipher = createCipheriv('aes-128-ecb', aesKey, null);
  const encrypted = Buffer.concat([cipher.update(bytes.subarray(0, 16)), cipher.final()]);
  return Buffer.concat([header, encrypted, bytes.subarray(16, -8), bytes.subarray(-8).map(value => value ^ xorKey)]);
}

test('image preview hashes decoded bytes and never searches another conversation', async () => {
  const fixtureDirectory = fileURLToPath(new URL('../../../../.local/', import.meta.url));
  await mkdir(fixtureDirectory, { recursive: true });
  const root = await mkdtemp(join(fixtureDirectory, 'somen-chat-image-'));
  const cacheRoot = join(root, 'cache');
  const aesKey = Buffer.alloc(16, 6), xorKey = 77;
  const imageDirectory = (contact, month) => join(root, 'msg', 'attach', md5(contact), month, 'Img');
  const ownMonth = imageDirectory('fixture-peer-a', '2025-02');
  const ownOtherMonth = imageDirectory('fixture-peer-a', '2025-03');
  const other = imageDirectory('fixture-peer-b', '2025-02');
  const source = { contactId: 'fixture-peer-a', createTime: Date.parse('2025-02-10T12:00:00Z') / 1000,
    imageMd5: md5(png), imageSize: png.length };
  let credentialReads = 0;
  const read = createChatImageCacheReader(async () => { credentialReads++; return { cacheRoot, aesKey, xorKey }; });
  try {
    for (const directory of [ownMonth, ownOtherMonth, other]) await mkdir(directory, { recursive: true });
    // A misleading filename and true bytes elsewhere must both be ignored.
    await writeFile(join(ownMonth, `${md5(png)}.dat`), v2(gif, aesKey, xorKey));
    await writeFile(join(other, `${md5(png)}.dat`), v2(png, aesKey, xorKey));
    await assert.rejects(read(source), { code: 'CHAT_IMAGE_UNAVAILABLE', statusCode: 404 });
    const target = join(ownOtherMonth, `${'b'.repeat(32)}_h.dat`);
    await writeFile(target, v2(png, aesKey, xorKey));
    assert.deepEqual(await read({ ...source, imageSize: 123 }), { mimeType: 'image/png', base64: png.toString('base64') });
    assert.deepEqual(await read({ ...source, imageThumbMd5: md5(gif), imageThumbSize: gif.length }),
      { mimeType: 'image/gif', base64: gif.toString('base64') });
    await writeFile(target, v2(gif, aesKey, xorKey));
    await assert.rejects(read(source), { code: 'CHAT_IMAGE_UNAVAILABLE', statusCode: 404 });
    await writeFile(join(ownMonth, `${md5(png)}.dat`), v2(png, aesKey, xorKey));
    assert.deepEqual(await read(source), { mimeType: 'image/png', base64: png.toString('base64') });
    assert.equal(credentialReads, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('version-local image XML extraction retains only supported exact digests and sizes', async () => {
  const agent = await readFile(new URL('../../versions/4.2.0.13/agents/chat-image-resource.js', import.meta.url), 'utf8');
  const xml = `<msg><img md5="${md5(png)}" cdnthumbmd5='${md5(gif).toUpperCase()}' length="25" cdnthumblength="7" aeskey="fixture-key" /></msg>`;
  const context = { PREFIX: {}, rpc: { exports: {} }, xml };
  const result = runInNewContext(`${agent}\nJSON.stringify(chatImageDigests(xml))`, context);
  assert.deepEqual(JSON.parse(result), { imageMd5: md5(png), imageThumbMd5: md5(gif), imageSize: 25, imageThumbSize: 7 });
  const other = runInNewContext('chatImageDigests(`<other md5="${"1".repeat(32)}"/>`)', context);
  assert.equal(other, null);
  context.xml = `<img cdnmidimgurl='test md5="${md5(png)}"' /><img-preview md5="${md5(png)}" />`;
  assert.equal(runInNewContext('chatImageDigests(xml)', context), null);
});
