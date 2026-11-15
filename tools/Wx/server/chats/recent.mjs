/** Boundary: account-scoped chat order in the local feature store; never reads or sends messages. */
const recentContact = ({ id, displayName, alias, avatarUrl, kind, isFriend }) => ({ id, displayName, alias, avatarUrl, kind, isFriend });

export function registerRecentChats(router, { workspace, store }) {
  const feature = 'recent-chats';
  const options = { accountScoped: true };
  const bindingKeyFor = binding => `${binding.pid}:${binding.startedAt}:${binding.accountId}`;
  async function read(binding) {
    const saved = await store.read(binding, feature, 'order', options);
    return Array.isArray(saved) || !saved ? { recentIds: saved ?? [], items: [], selfAvatarUrl: '' } : saved;
  }
  let updates = Promise.resolve();

  function save(binding, change) {
    const result = updates.then(async () => {
      const previous = await read(binding);
      const next = change(previous);
      return JSON.stringify(previous) === JSON.stringify(next) ? previous : store.write(binding, feature, 'order', next, options);
    });
    updates = result.catch(() => {});
    return result;
  }

  router.get('/chats/recent', async () => {
    const binding = workspace.readSnapshot(({ binding }) => binding);
    const saved = await read(binding);
    return { bindingKey: bindingKeyFor(binding), ...saved, items: saved.items.map(recentContact) };
  });

  router.post('/chats/recent', async ({ readJson }) => {
    const { contactId, bindingKey } = await readJson();
    const scope = workspace.readSnapshot(value => value);
    const invalid = () => Object.assign(new Error('请重新选择聊天。'), { code: 'RECENT_CHAT_REQUIRED', statusCode: 409 });
    if (bindingKeyFor(scope.binding) !== bindingKey) throw invalid();
    const result = await save(scope.binding, previous => {
      const contact = scope.conversations.find(row => row.id === contactId) ?? previous.items.find(row => row.id === contactId);
      if (!contact) throw invalid();
      return { recentIds: [contactId, ...previous.recentIds.filter(id => id !== contactId)],
        items: [recentContact(contact), ...previous.items.filter(row => row.id !== contactId)],
        selfAvatarUrl: scope.selfAvatarUrl || previous.selfAvatarUrl };
    });
    return { recentIds: result.recentIds };
  });
  return {
    remember: (binding, { items, complete, selfAvatarUrl = '' }) => save(binding, previous => {
      if (!previous.recentIds.length) return previous;
      const byId = new Map([...(complete ? [] : previous.items), ...items].map(row => [row.id, row]));
      return { recentIds: previous.recentIds, items: previous.recentIds.map(id => byId.get(id)).filter(Boolean).map(recentContact), selfAvatarUrl };
    }),
  };
}
