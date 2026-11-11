import { createMomentsMedia } from './media.mjs';

/** Boundary: account-scoped Moments timeline, compatible album reads and explicit post actions. */
export function createMomentsService({ workspace, store, media = createMomentsMedia() }) {
  const readStored = (binding, contactId) => contactId ? store.read(binding, 'moments', contactId) : store.read(binding, 'moments-timeline', 'home');
  const writeStored = (binding, contactId, snapshot) => contactId ? store.write(binding, 'moments', contactId, snapshot) : store.write(binding, 'moments-timeline', 'home', snapshot);
  const publicSnapshot = ({ _resource, ...snapshot }) => ({ ...snapshot, items: snapshot.items.map(post => ({ ...post,
    media: (post.media || []).map(({ _resource, ...item }, index) => {
      if (!_resource?.mediaId) return item;
      const query = new URLSearchParams({ postId: post.postId, index: String(index) });
      if (snapshot.contactId) query.set('contactId', snapshot.contactId);
      // The same-origin endpoint serves only magic-verified raster images; nativeType is preserved.
      return { ...item, kind: 'image', previewUrl: `/api/wechat/moments/media?${query}&size=preview`,
        contentUrl: `/api/wechat/moments/media?${query}&size=content` };
    }) })) });
  const requireContact = (contacts, contactId) => {
    if (contactId && !contacts.some(row => row.id === contactId)) throw Object.assign(new Error('请选择已读取的好友。'), { code: 'CONTACT_REQUIRED', statusCode: 400 });
  };
  const findPost = (snapshot, postId) => snapshot?.items.find(row => row.postId === postId);
  const missingPost = () => Object.assign(new Error('请先采集这条朋友圈。'), { code: 'MOMENT_REQUIRED', outcome: 'not-sent', statusCode: 400 });
  async function storedPost(binding, contactId, postId) {
    const post = findPost(await readStored(binding, contactId), postId);
    if (!post) throw missingPost();
    return post;
  }
  function interact(kind, input) {
    return workspace.nativeAction({ requestId: input.requestId, kind, contactId: input.contactId,
      payload: { postId: input.postId, ...(kind === 'momentsComment' ? { content: input.content } : {}) } }, async ({ runtime, binding }) => {
      const timelinePost = findPost(await readStored(binding, null), input.postId);
      if (timelinePost?.author !== input.contactId) await storedPost(binding, input.contactId, input.postId);
      return kind === 'momentsLike' ? runtime.likeMoment(input) : runtime.commentMoment(input);
    });
  }
  return {
    read(contactId) {
      return workspace.readSnapshot(async ({ binding, contacts }) => {
        requireContact(contacts, contactId);
        return publicSnapshot(await readStored(binding, contactId) || { ...(contactId ? { contactId } : {}), items: [] });
      });
    },
    collect({ contactId, cursor = null }) {
      return workspace.readNative(async ({ runtime, binding, contacts }) => {
        requireContact(contacts, contactId);
        const result = await runtime.moments({ contactId, cursor });
        const previous = cursor ? await readStored(binding, contactId) : null;
        const posts = new Map((previous?.items || []).map(row => [row.postId, row]));
        for (const post of result.items) posts.set(post.postId, post);
        return publicSnapshot(await writeStored(binding, contactId, { ...result, items: [...posts.values()], collectedAt: new Date().toISOString() }));
      });
    },
    media({ contactId, postId, index, size }) {
      return workspace.readSnapshot(async ({ binding, contacts, runtime }) => {
        requireContact(contacts, contactId);
        const post = await storedPost(binding, contactId, postId), resource = post.media?.[index]?._resource;
        return media.read(binding, resource, { runtime, contactId: post.author, postId, mediaIndex: index,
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
