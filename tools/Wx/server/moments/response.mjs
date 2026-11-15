/** Boundary: same-origin raster and MP4 responses, with byte ranges for the browser video player. */
export function sendMomentsMedia(request, response, { mimeType, bytes, source }) {
  const video = mimeType === 'video/mp4';
  const headers = { 'Content-Type': mimeType, 'Content-Length': bytes.length,
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (source === 'wechat-network') headers['X-Somen-Media-Source'] = source;
  if (!video) {
    response.writeHead(200, headers).end(bytes);
    return;
  }
  headers['Accept-Ranges'] = 'bytes';
  if (!request.headers.range) {
    response.writeHead(200, headers).end(bytes);
    return;
  }
  const length = bytes.length;
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range);
  const start = range?.[1] ? Number(range[1]) : Math.max(0, length - Number(range?.[2]));
  const end = range?.[1] && range[2] ? Math.min(length - 1, Number(range[2])) : length - 1;
  if (!range || !Number.isSafeInteger(start) || start >= length || start > end) {
    response.writeHead(416, { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes */${length}` }).end();
    return;
  }
  response.writeHead(206, { ...headers, 'Content-Length': end - start + 1,
    'Content-Range': `bytes ${start}-${end}/${length}` }).end(bytes.subarray(start, end + 1));
}
