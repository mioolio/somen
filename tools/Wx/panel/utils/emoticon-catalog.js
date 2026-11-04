/** 边界：归一化服务端真实表情目录和分组；旧目录仅按实际存在的类型分组，不生成收藏或默认表情包。 */
export function normalizeEmoticonCatalog(result) {
  if (!Array.isArray(result?.items)) throw new Error('表情列表无效');
  const items = result.items.filter(item => item && typeof item.id === 'string' && item.id.trim())
    .map(item => ({ ...item, kind: item.kind || 'emoji' }));
  const ids = new Set();
  const groups = (Array.isArray(result.groups) ? result.groups : []).filter(group => {
    if (!group || typeof group.id !== 'string' || !group.id.trim()
      || typeof group.label !== 'string' || !group.label.trim() || ids.has(group.id)) return false;
    ids.add(group.id);
    return true;
  }).map(({ id, label }) => ({ id, label }));
  if (groups.length) return { items, groups };
  const labels = { emoji: '表情', sticker: '表情包' };
  for (const kind of ['emoji', 'sticker']) {
    if (items.some(item => item.kind === kind)) groups.push({ id: kind, label: labels[kind] });
  }
  return { items: items.map(item => ({ ...item, groupId: item.kind })), groups };
}

export function emoticonCapability(item) {
  return item?.kind === 'emoji' ? 'emoticon' : item?.kind === 'sticker' ? 'sticker' : null;
}
