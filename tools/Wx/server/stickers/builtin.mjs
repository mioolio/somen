import { readBuiltinCatalog } from '../../emoticons/builtin-catalog.mjs';

/** Boundary: expose exact text-emoji names and version-scoped PNGs from the selected, verified installation. */
function buildAssets(version, items) {
  const keys = new Map(), names = new Map(), images = new Map();
  for (const { id, token, title, english, previewUrl } of items) {
    const src = `/api/wechat/emoticons/builtin/image?${new URLSearchParams({ version, id })}`;
    images.set(id, Buffer.from(previewUrl.slice('data:image/png;base64,'.length), 'base64'));
    if (token.startsWith('[') || token.startsWith('/:')) keys.set(token, src);
    for (const label of new Set([title, english])) {
      const name = `[${label}]`;
      names.set(name, names.has(name) ? null : src);
    }
  }
  // Canonical client keys take precedence. An ambiguous translated name stays text.
  return { tokens: Object.fromEntries([...names].filter(([, src]) => src).concat([...keys])), images };
}

export function registerBuiltinEmojiRoutes(router, { workspace, readCatalog = readBuiltinCatalog }) {
  const unavailable = () => Object.assign(new Error('微信内置表情暂不可用。'), { code: 'BUILTIN_EMOJI_UNAVAILABLE', statusCode: 404 });
  let cached;

  async function assets(version) {
    const { binding } = workspace.getState();
    if (binding?.version !== version || !binding.executablePath) throw unavailable();
    if (cached?.version !== version || cached.executablePath !== binding.executablePath) {
      const entry = { version, executablePath: binding.executablePath };
      entry.pending = readCatalog({ binding }).then(({ items }) => buildAssets(version, items)).catch(error => {
        if (cached === entry) cached = undefined;
        throw error;
      });
      cached = entry;
    }
    const result = await cached.pending;
    const current = workspace.getState().binding;
    if (current?.version !== version || current.executablePath !== binding.executablePath) throw unavailable();
    return result;
  }

  router.get('/emoticons/builtin', async ({ url }) => ({ tokens: (await assets(url.searchParams.get('version'))).tokens }));
  router.get('/emoticons/builtin/image', async ({ url, response }) => {
    const id = url.searchParams.get('id');
    if (!/^builtin:\d{1,3}$/.test(id)) throw unavailable();
    const bytes = (await assets(url.searchParams.get('version'))).images.get(id);
    if (!bytes) throw unavailable();
    response.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': bytes.length,
      'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    response.end(bytes);
  });
}
