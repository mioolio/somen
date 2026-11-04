/** Boundary: selected-contact Moments collection and explicit interactions; snapshots are private and account-scoped. */
export function createMomentsService({ workspace, store }) {
  const requireContact = (contacts, contactId) => {
    if (!contacts.some(row => row.id === contactId)) throw Object.assign(new Error('请选择已读取的好友。'), { code: 'CONTACT_REQUIRED', statusCode: 400 });
  };
  async function storedPost(binding, contactId, postId) {
    const snapshot = await store.read(binding, 'moments', contactId);
    const post = snapshot?.items.find(row => row.postId === postId);
    if (!post) throw Object.assign(new Error('请先采集这条朋友圈。'), { code: 'MOMENT_REQUIRED', outcome: 'not-sent', statusCode: 400 });
    return post;
  }
  function interact(kind, input) {
    return workspace.nativeAction({ requestId: input.requestId, kind, contactId: input.contactId,
      payload: { postId: input.postId, ...(kind === 'momentsComment' ? { content: input.content } : {}) } }, async ({ runtime, binding }) => {
      await storedPost(binding, input.contactId, input.postId);
      return kind === 'momentsLike' ? runtime.likeMoment(input) : runtime.commentMoment(input);
    });
  }
  return {
    read(contactId) {
      return workspace.readNative(async ({ binding, contacts }) => {
        requireContact(contacts, contactId);
        return await store.read(binding, 'moments', contactId) || { contactId, items: [] };
      });
    },
    collect({ contactId, cursor = null }) {
      return workspace.readNative(async ({ runtime, binding, contacts }) => {
        requireContact(contacts, contactId);
        const result = await runtime.moments({ contactId, cursor });
        const previous = cursor ? await store.read(binding, 'moments', contactId) : null;
        const posts = new Map((previous?.items || []).map(row => [row.postId, row]));
        for (const post of result.items) posts.set(post.postId, post);
        return store.write(binding, 'moments', contactId, { ...result, items: [...posts.values()], collectedAt: new Date().toISOString() });
      });
    },
    like: input => interact('momentsLike', input),
    comment(input) {
      if (typeof input.content !== 'string' || !input.content.trim()) throw Object.assign(new Error('请输入评论。'), { code: 'COMMENT_REQUIRED', outcome: 'not-sent', statusCode: 400 });
      return interact('momentsComment', input);
    },
  };
}
