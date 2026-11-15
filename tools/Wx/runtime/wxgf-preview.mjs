import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

/** Boundary: still preview or animated sticker from existing WXGF HEVC bytes, using the bundled
 * Windows decoder through memory pipes. No files, URLs or native worker changes. */
const require = createRequire(import.meta.url);
export function extractWxgfFrame(bytes) {
  let largest;
  for (let offset = Math.max(bytes[4], 4); offset + 6 < bytes.length; offset++) {
    const prefix = bytes[offset] === 0 && bytes[offset + 1] === 0
      ? bytes[offset + 2] === 0 && bytes[offset + 3] === 1 ? 4 : bytes[offset + 2] === 1 ? 3 : 0 : 0;
    if (!prefix) continue;
    const size = bytes.readUInt32BE(offset - 4), type = (bytes[offset + prefix] >> 1) & 63;
    if (size <= prefix + 2 || size > bytes.length - offset || ![32, 33, 34].includes(type)) continue;
    if (!largest || size > largest.length) largest = bytes.subarray(offset, offset + size);
    offset += size - 1;
  }
  if (!largest) throw decodeError();
  return largest;
}
export function renderWxgfPreview(bytes) {
  return renderWxgf(bytes, ['-frames:v', '1', '-threads', '1', '-c:v', 'png', '-f', 'image2pipe']);
}
export function renderWxgfSticker(bytes) {
  return renderWxgf(bytes, ['-threads', '1', '-c:v', 'gif', '-loop', '0', '-f', 'gif']);
}
function renderWxgf(bytes, output) {
  const stream = extractWxgfFrame(bytes);
  return new Promise((resolve, reject) => {
    const child = spawn(require.resolve('@ffmpeg-installer/win32-x64/ffmpeg.exe'),
      ['-hide_banner', '-loglevel', 'error', '-threads', '1', '-protocol_whitelist', 'pipe', '-f', 'hevc', '-i', 'pipe:0',
        ...output, 'pipe:1'],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks = [];
    child.on('error', () => reject(decodeError()));
    child.stdout.on('data', chunk => chunks.push(chunk));
    child.stdin.on('error', () => {});
    child.on('close', code => code === 0 ? resolve(Buffer.concat(chunks)) : reject(decodeError()));
    child.stdin.end(stream);
  });
}
function decodeError() { return Object.assign(new Error('表情预览解码失败。'), { code: 'IMAGE_PREVIEW_DECODE_FAILED' }); }
