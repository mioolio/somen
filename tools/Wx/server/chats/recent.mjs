/** Boundary: account-scoped chat order in the local feature store; never reads or sends messages. */
export function registerRecentChats(router, { workspace, store }) {
  const feature = 'recent-chats';
  const options = { accountScoped: true };
  const list = async binding => await store.read(binding, feature, 'order', options) ?? [];
  let updates = Promise.resolve();

  router.post('/chats/recent', async ({ readJson }) => {
    const { contactId, bindingKey } = await readJson();
    const binding = workspace.readSnapshot(({ binding, conversations }) => {
      const key = `${binding.pid}:${binding.startedAt}:${binding.accountId}`;
      if (key !== bindingKey || !conversations.some(contact => contact.id === contactId)) {
        throw Object.assign(new Error('请重新选择聊天。'), { code: 'RECENT_CHAT_REQUIRED', statusCode: 409 });
      }
      return binding;
    });
    const result = updates.then(async () => {
      const previous = await list(binding);
      if (previous[0] === contactId) return previous;
      return store.write(binding, feature, 'order', [contactId, ...previous.filter(id => id !== contactId)], options);
    });
    updates = result.catch(() => {});
    return { recentIds: await result };
  });
  return { list };
}
