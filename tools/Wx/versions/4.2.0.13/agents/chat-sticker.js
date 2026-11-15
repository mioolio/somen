/** Boundary: exact-version chat XML to local sticker cache candidates; no downloads or raw XML export. */
function chatStickerAttributes(attributes = '') {
 const values = Object.create(null);
 for (const [, name, , value] of attributes.matchAll(/(?:^|\s)([a-z][\w-]*)\s*=\s*(['"])([\s\S]*?)\2/gi)) {
  values[name.toLowerCase()] = value;
 }
 return values;
}

function chatStickerMd5(xml) {
 const { md5 } = chatStickerAttributes(/<emoji\s((?:[^'">]|"[^"]*"|'[^']*')*)>/i.exec(xml)?.[1]);
 if (/^[a-f0-9]{32}$/i.test(md5)) return md5.toLowerCase();
}

function chatStickerGame(xml) {
 const { type, content } = chatStickerAttributes(/<gameext\s((?:[^'">]|"[^"]*"|'[^']*')*)>/i.exec(xml)?.[1]);
 // 0x2410460 reads gameext attributes and 0xf1bbf0 validates the result ranges.
 const result = /^\d+$/.test(content) ? Number(content) : NaN;
 if (type === '1') return { id: 'rock-paper-scissors', result: result >= 1 && result <= 3 ? result : null };
 if (type === '2') return { id: 'dice', result: result >= 4 && result <= 9 ? result : null };
}

function chatStickerPaths(md5, root, directories) {
 if (!root) return [];
 const address = `${md5.slice(0, 2)}\\${md5}`;
 return [...directories.map(directory => `${directory}\\${address}`), `${root}\\Thumb\\${address}.thumb`];
}
