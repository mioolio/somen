import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Boundary: lazy media reads from the resident native runtime and an
 * account-scoped .local cache. Native paths and credentials never enter HTTP. */
export function createMomentsMedia({ directory = fileURLToPath(new URL('../../../../.local/wechat/moments-media/', import.meta.url)) } = {}) {
  const pending = new Map();
  async function load(file, legacyFile, runtime, input, persist) {
    for (const candidate of [file, legacyFile]) {
      try { return await readFile(candidate); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if (!runtime) throw unavailable();
    let result;
    try { result = await runtime.momentsImage(input); }
    catch { throw unavailable(); }
    const bytes = Buffer.from(result.base64, 'base64');
    if (!mediaType(bytes, input.kind)) throw unavailable();
    if (!persist()) return bytes;
    await mkdir(directory, { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    await writeFile(temporary, bytes);
    await rename(temporary, file);
    return bytes;
  }
  return {
    async read(binding, resource, { runtime, contactId, postId, mediaIndex, kind, previewOnly, persist = () => true }) {
      if (!resource?.mediaId) throw unavailable();
      const input = { contactId, postId, mediaIndex, mediaId: resource.mediaId, kind };
      const cacheFile = (...scope) => join(directory, `${createHash('sha256').update(JSON.stringify([...scope, input])).digest('hex')}.bin`);
      const file = cacheFile(binding.accountId);
      const legacyFile = cacheFile(binding.pid, binding.startedAt, binding.accountId);
      if (!pending.has(file)) pending.set(file, load(file, legacyFile, runtime, { ...input, previewOnly }, persist).finally(() => pending.delete(file)));
      const bytes = await pending.get(file), mimeType = mediaType(bytes, kind);
      if (!mimeType) throw unavailable();
      return { bytes, mimeType };
    },
  };
}
function mediaType(bytes, kind) {
  if (kind === 'video') return bytes.toString('ascii', 4, 8) === 'ftyp' ? 'video/mp4' : null;
  return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png'
    : ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)) ? 'image/gif'
    : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'image/jpeg'
    : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : null;
}
function unavailable() { return Object.assign(new Error('朋友圈媒体暂不可用。'), { code: 'MOMENTS_MEDIA_UNAVAILABLE', statusCode: 404 }); }
