/** Boundary: serve only recognized media received from the current native network request. */
export async function readMomentsNetworkMedia(runtime, input) {
  if (!input.mediaId) throw momentsMediaUnavailable();
  const result = await runtime.momentsImage(input);
  if (result?.source !== 'wechat-network' || typeof result.base64 !== 'string') throw momentsMediaUnavailable();
  const bytes = Buffer.from(result.base64, 'base64');
  const mimeType = mediaType(bytes, input.kind);
  if (!mimeType || result.mimeType !== mimeType) throw momentsMediaUnavailable();
  return { bytes, mimeType, source: result.source };
}

function mediaType(bytes, kind) {
  if (kind === 'video') return bytes.toString('ascii', 4, 8) === 'ftyp' ? 'video/mp4' : null;
  return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png'
    : ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)) ? 'image/gif'
    : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'image/jpeg'
    : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : null;
}

export function momentsMediaUnavailable() {
  return Object.assign(new Error('微信未返回可用的朋友圈媒体。'), { code: 'MOMENTS_MEDIA_UNAVAILABLE', statusCode: 404 });
}
