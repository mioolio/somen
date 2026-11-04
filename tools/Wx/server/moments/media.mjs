import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Boundary: lazy raster reads from the resident native runtime and an
 * account-scoped .local cache. Native paths and credentials never enter HTTP. */
export function createMomentsMedia({ directory = fileURLToPath(new URL('../../../../.local/wechat/moments-media/', import.meta.url)) } = {}) {
  const pending = new Map();
  async function load(file, runtime, input) {
    try { return await readFile(file); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!runtime) throw unavailable();
    let result;
    try { result = await runtime.momentsImage(input); }
    catch { throw unavailable(); }
    const bytes = Buffer.from(result.base64, 'base64');
    if (!imageType(bytes)) throw unavailable();
    await mkdir(directory, { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    await writeFile(temporary, bytes);
    await rename(temporary, file);
    return bytes;
  }
  return {
    async read(binding, resource, { runtime, contactId, postId, mediaIndex, kind }) {
      if (!resource?.mediaId) throw unavailable();
      const input = { contactId, postId, mediaIndex, mediaId: resource.mediaId, kind };
      const id = createHash('sha256').update(JSON.stringify([binding.pid, binding.startedAt, binding.accountId, input])).digest('hex');
      if (!pending.has(id)) pending.set(id, load(join(directory, `${id}.bin`), runtime, input).finally(() => pending.delete(id)));
      const bytes = await pending.get(id), mimeType = imageType(bytes);
      if (!mimeType) throw unavailable();
      return { bytes, mimeType };
    },
  };
}
function imageType(bytes) {
  return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png'
    : ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)) ? 'image/gif'
    : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'image/jpeg'
    : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : null;
}
function unavailable() { return Object.assign(new Error('朋友圈图片暂不可用。'), { code: 'MOMENTS_MEDIA_UNAVAILABLE', statusCode: 404 }); }
