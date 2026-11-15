/** Boundary: exact-version chat XML to local sticker cache candidates; no downloads or raw XML export. */
function chatStickerMd5(xml) {
 const attributes = /<emoji\s((?:[^'">]|"[^"]*"|'[^']*')*)>/i.exec(xml)?.[1];
 if (!attributes) return;
 for (const [, name, , value] of attributes.matchAll(/(?:^|\s)([a-z][\w-]*)\s*=\s*(['"])([\s\S]*?)\2/gi)) {
  if (name.toLowerCase() === 'md5' && /^[a-f0-9]{32}$/i.test(value)) return value.toLowerCase();
 }
}

function chatStickerPaths(md5, root, directories) {
 if (!root) return [];
 const address = `${md5.slice(0, 2)}\\${md5}`;
 return [...directories.map(directory => `${directory}\\${address}`), `${root}\\Thumb\\${address}.thumb`];
}
