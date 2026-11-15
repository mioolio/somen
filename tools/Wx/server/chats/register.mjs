import { createChatArchive } from './archive.mjs';
import { registerChatImageRoute } from './image.mjs';

/** Boundary: read local chat history for the selected account, independent of the sending recipient. */
function verifyHistoryBinding(binding, requested) {
  if (requested !== `${binding.pid}:${binding.startedAt}:${binding.accountId}`) {
    throw Object.assign(new Error('工作微信已变化，请重新选择聊天。'), { code: 'CHAT_BINDING_CHANGED', statusCode: 409 });
  }
}

export function registerChatRoutes(router, workspace, directory, settings, recents) {
  const archive = createChatArchive(directory);
  const pageSize = 50;
  registerChatImageRoute(router, workspace);
  router.get('/chats', async ({ url }) => {
    const { accountId, ...result } = await workspace.readConversations({ refresh: url.searchParams.get('refresh') === '1' });
    const { recentIds, items: recentItems } = await recents.remember({ accountId }, result);
    return { ...result, recentIds, recentItems };
  });
  router.get('/chats/history/cached', ({ url }) => {
    const contactId = url.searchParams.get('contactId');
    const bindingKey = url.searchParams.get('bindingKey');
    if (!contactId || !bindingKey) throw Object.assign(new Error('聊天参数无效。'), { code: 'INVALID_CHAT_QUERY', statusCode: 400 });
    return workspace.readSnapshot(({ binding }) => {
      verifyHistoryBinding(binding, bindingKey);
      return { items: archive.latest(binding.accountId, contactId, pageSize) };
    });
  });
  router.get('/chats/history', async ({ url }) => {
    const contactId = url.searchParams.get('contactId');
    const bindingKey = url.searchParams.get('bindingKey');
    const end = url.searchParams.get('before');
    const endTime = end === null ? undefined : Number(end);
    if (!contactId || (end !== null && (!/^\d{1,10}$/.test(end) || endTime < 1 || endTime > 0xffffffff))) {
      throw Object.assign(new Error('聊天或时间游标无效。'), { code: 'INVALID_CHAT_QUERY', statusCode: 400 });
    }
    if (bindingKey !== null) workspace.readSnapshot(({ binding }) => verifyHistoryBinding(binding, bindingKey));
    const page = await workspace.readNative(async ({ runtime, binding }) => {
      if (bindingKey !== null) verifyHistoryBinding(binding, bindingKey);
      let limit = pageSize;
      const read = () => runtime.chatHistory({ contactId, limit, endTime });
      let messages = await read();
      if (messages.length === limit && messages.every(row => row.createTime === messages[0].createTime)) {
        limit = 200;
        messages = await read();
      }
      return { accountId: binding.accountId, messages: messages.map(row => ({ ...row, isSelf: row.senderUsername === binding.accountId })), limit };
    });
    const items = archive.remember(page.accountId, contactId, page.messages, settings.get().traceEnabled);
    if (items.length < page.limit) return { items, nextCursor: null };
    // end_time is inclusive. Pass the complete boundary second to the next page.
    const oldest = Math.min(...items.map(row => Number(row.createTime)));
    const newer = items.filter(row => Number(row.createTime) > oldest);
    if (newer.length) return { items: newer, nextCursor: oldest || null };
    return { items, nextCursor: oldest > 1 ? oldest - 1 : null, truncatedTimestamp: oldest };
  });
  return () => archive.close();
}
