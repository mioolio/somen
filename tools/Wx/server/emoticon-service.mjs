import { readBuiltinCatalog } from '../emoticons/builtin-catalog.mjs';
import { readDefaultStickerCatalog } from '../stickers/default-catalog.mjs';
import { searchCatalog } from '../emoticons/search-catalog.mjs';

/** Boundary: cache full catalogs within the exact account binding and resolve text tokens; previews never grant type-47 sending. */
export function createEmoticonService({ getBinding, sendToken,
  readEmoji = readBuiltinCatalog, readDefaults = readDefaultStickerCatalog, readStickers = async () => ({ items: [] }) }) {
  let availableScope = null, cached = null, catalogRevision = 0;
  const scopeOf = binding => binding && JSON.stringify([binding.pid, binding.startedAt, binding.accountId, binding.version, binding.executablePath]);
  async function loadCatalog(binding) {
    const [emoji, defaults, stickers] = await Promise.allSettled([readEmoji({ binding, query: '' }), readDefaults(binding), readStickers(binding)]);
    const items = [], groups = [];
    const nativeItems = stickers.status === 'fulfilled' ? stickers.value.items.map(({ id, title, kind, groupId, defaultId, previewUrl }) =>
      ({ id, title, kind, groupId, ...(defaultId ? { defaultId } : {}), ...(previewUrl ? { previewUrl } : {}), sendable: true })) : [];
    if (emoji.status === 'fulfilled') {
      items.push(...emoji.value.items.map(item => ({ ...item, groupId: 'builtin-emoji' })));
      groups.push({ id: 'builtin-emoji', label: '表情' });
    }
    const favorites = nativeItems.filter(item => item.groupId === 'favorites');
    if (favorites.length) { items.push(...favorites); groups.push({ id: 'favorites', label: '收藏' }); }
    const nativeDefaults = nativeItems.filter(item => item.groupId === 'default-games');
    const mergedDefaults = new Set();
    if (defaults.status === 'fulfilled') {
      // A genuine preview is clickable only when the same default has a current opaque native item.
      items.push(...defaults.value.items.map(({ native, ...item }) => {
        const defaultId = item.defaultId || item.id.replace(/^default-sticker:/, '');
        const current = nativeDefaults.find(entry => entry.defaultId === defaultId);
        if (current) mergedDefaults.add(current.id);
        return { ...item, ...(current || {}), sendable: Boolean(current) };
      }));
      groups.push(...defaults.value.groups);
    }
    items.push(...nativeDefaults.filter(item => !mergedDefaults.has(item.id)));
    if (nativeDefaults.length && !groups.some(group => group.id === 'default-games')) groups.push({ id: 'default-games', label: '默认' });
    if (!groups.length) {
      const errors = [emoji, defaults, stickers].map(result => result.reason);
      const failure = errors.find(error => !['BUILTIN_EMOJI_UNSUPPORTED', 'DEFAULT_STICKERS_UNSUPPORTED'].includes(error?.code));
      if (failure) throw failure;
      return { items: [], groups: [], supported: false, message: '当前版本尚未适配表情目录。' };
    }
    return { items, groups, total: items.length, supported: true,
      source: 'local-wechat-catalogs', kinds: [...new Set(items.map(item => item.kind))], stickerSupported: nativeItems.length > 0,
      ...(stickers.status === 'rejected' ? { message: '表情包读取失败，请刷新。' } : {}) };
  }
  return {
    available: version => version != null && getBinding()?.version === version && availableScope === scopeOf(getBinding()),
    invalidate() { cached = null; catalogRevision++; },
    async list(query = '', { refresh = false } = {}) {
      const binding = getBinding();
      if (!binding?.version || !binding.executablePath) return { items: [], supported: false, message: '先选择工作微信。' };
      const scope = scopeOf(binding), revision = catalogRevision;
      if (refresh || cached?.scope !== scope) cached = { scope, result: loadCatalog(binding) };
      const entry = cached;
      const result = await entry.result;
      if (revision !== catalogRevision || scopeOf(getBinding()) !== scope) {
        throw Object.assign(new Error('表情目录已变化，请刷新。'), { code: 'WORKSPACE_BINDING_CHANGED', statusCode: 409 });
      }
      if (cached === entry) availableScope = result.groups.some(group => group.id === 'builtin-emoji') ? scope : null;
      return { ...result, items: searchCatalog(result.items, query) };
    },
    async send(input) {
      const binding = getBinding();
      let catalog;
      try { catalog = await readEmoji({ binding, query: '' }); }
      catch (error) { error.outcome = 'not-sent'; throw error; }
      const item = catalog.items.find(entry => entry.id === input?.emoticonId && entry.kind === 'emoji');
      if (!item) throw Object.assign(new Error('表情不存在或尚未适配。'), { code: 'EMOTICON_NOT_FOUND', statusCode: 400, outcome: 'not-sent' });
      return sendToken({ requestId: input.requestId, bindingKey: input.bindingKey, contactId: input.contactId, targetKey: input.targetKey, content: item.token });
    },
  };
}
