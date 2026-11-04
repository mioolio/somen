import { createMomentsMedia } from './media.mjs';

/** Boundary: selected-contact Moments collection and explicit interactions; snapshots are private and account-scoped. */
export function createMomentsService({ workspace, store, media = createMomentsMedia() }) {
  const publicSnapshot = ({ _resource, ...snapshot }) => ({ ...snapshot, items: snapshot.items.map(post => ({ ...post,
    media: (post.media || []).map(({ _resource, ...item }, index) => {
      if (!_resource?.mediaId) return item;
      const query = new URLSearchParams({ contactId: snapshot.contactId, postId: post.postId, index: String(index) });
      // The same-origin endpoint serves only magic-verified raster images; nativeType is preserved.
      return { ...item, kind: 'image', previewUrl: `/api/wechat/moments/media?${query}&size=preview`,
        contentUrl: `/api/wechat/moments/media?${query}&size=content` };
    }) })) });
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
      return workspace.readSnapshot(async ({ binding, contacts }) => {
        requireContact(contacts, contactId);
        return publicSnapshot(await store.read(binding, 'moments', contactId) || { contactId, items: [] });
      });
    },
    collect({ contactId, cursor = null }) {
      return workspace.readNative(async ({ runtime, binding, contacts }) => {
        requireContact(contacts, contactId);
        const result = await runtime.moments({ contactId, cursor });
        const previous = cursor ? await store.read(binding, 'moments', contactId) : null;
        const posts = new Map((previous?.items || []).map(row => [row.postId, row]));
        for (const post of result.items) posts.set(post.postId, post);
        return publicSnapshot(await store.write(binding, 'moments', contactId, { ...result, items: [...posts.values()], collectedAt: new Date().toISOString() }));
      });
    },
    media({ contactId, postId, index, size }) {
      return workspace.readSnapshot(async ({ binding, contacts, runtime }) => {
        requireContact(contacts, contactId);
        const post = await storedPost(binding, contactId, postId), resource = post.media?.[index]?._resource;
        return media.read(binding, resource, { runtime, contactId, postId, mediaIndex: index,
          kind: size === 'preview' ? 'preview' : 'content' });
      });
    },
    like: input => interact('momentsLike', input),
    comment(input) {
      if (typeof input.content !== 'string' || !input.content.trim()) throw Object.assign(new Error('请输入评论。'), { code: 'COMMENT_REQUIRED', outcome: 'not-sent', statusCode: 400 });
      return interact('momentsComment', input);
    },
  };
}
