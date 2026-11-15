import { createMomentsMedia } from './media.mjs';

/** Boundary: account-scoped Moments timeline, compatible album reads and explicit post actions. */
export function createMomentsService({ workspace, store, settings, media = createMomentsMedia() }) {
  let currentKey, currentPages = new Map();
  const traceEnabled = () => settings?.get().traceEnabled !== false;
  const pagesFor = binding => {
    const key = JSON.stringify([binding.pid, binding.startedAt, binding.accountId]);
    if (key !== currentKey) { currentKey = key; currentPages = new Map(); }
    return currentPages;
  };
  const location = contactId => contactId ? ['moments', contactId] : ['moments-timeline', 'home'];
  const readArchive = async (binding, contactId) => {
    const key = location(contactId);
    return await store.read(binding, ...key, { accountScoped: true }) || store.read(binding, ...key);
  };
  const readStored = async (binding, contactId) => {
    const active = pagesFor(binding).get(contactId || null);
    const archive = await readArchive(binding, contactId);
    if (!active) return archive;
    return { ...active, items: mergeMoments(archive, active.items) };
  };
  const publicSnapshot = ({ observedIds = [], ...snapshot }) => {
    const recent = new Set(observedIds);
    return { ...snapshot, traceEnabled: traceEnabled(), items: snapshot.items.map(post => ({
      ...post,
      archived: !recent.has(post.postId),
      media: (post.media || []).map(({ _resource, url, ...item }, index) => {
        if (!_resource?.mediaId) return { ...item, url };
        const query = new URLSearchParams({ postId: post.postId, index: String(index) });
        if (snapshot.contactId) query.set('contactId', snapshot.contactId);
        const sameOrigin = `/api/wechat/moments/media?${query}`;
        if (item.nativeType === 6) {
          return { ...item, kind: 'video', posterUrl: `${sameOrigin}&size=preview`, contentUrl: `${sameOrigin}&size=video` };
        }
        if (item.nativeType != null && item.nativeType !== 2) return { ...item, url };
        return { ...item, ...(url ? { url } : {}), kind: 'image', previewUrl: `${sameOrigin}&size=preview`, contentUrl: `${sameOrigin}&size=content` };
      }),
    })) };
  };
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
      const post = timelinePost?.author === input.contactId ? timelinePost : await storedPost(binding, input.contactId, input.postId);
      if (post.deleted) throw Object.assign(new Error('这条动态已删除。'), { code: 'MOMENT_DELETED', statusCode: 409, outcome: 'not-sent' });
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
        const archive = await readArchive(binding, contactId);
        const pages = pagesFor(binding);
        const key = contactId || null;
        const collectedAt = new Date().toISOString();
        const observedIds = [...new Set([...(cursor ? (pages.get(key) || archive)?.observedIds || [] : []), ...result.items.map(item => item.postId)])];
        if (traceEnabled()) {
          const posts = mergeMoments(archive, result.items);
          const snapshot = { ...result, items: posts, observedIds, collectedAt };
          const stored = await store.write(binding, ...location(contactId), snapshot, { accountScoped: true });
          pages.delete(key);
          return publicSnapshot(stored);
        }
        const active = { ...result, items: mergeMoments(cursor ? pages.get(key) : null, result.items), observedIds, collectedAt };
        pages.set(key, active);
        return publicSnapshot({ ...active, items: mergeMoments(archive, active.items) });
      });
    },
    checkDeletion({ contactId, postId }) {
      return workspace.readNative(async ({ runtime, binding, contacts }) => {
        if (!traceEnabled()) throw Object.assign(new Error('请先开启留痕。'), { code: 'TRACE_DISABLED', statusCode: 409 });
        requireContact(contacts, contactId);
        const archive = await readArchive(binding, contactId);
        const post = findPost(archive, postId);
        if (!post) throw missingPost();
        if (post.deleted) return { status: 'deleted' };
        const result = await runtime.momentsDetail({ postId, author: post.author });
        if (result.available) return { status: 'available' };
        if ((result.type !== 0 || result.code !== 0) && explicitlyDeleted(result.message) && traceEnabled()) {
          const items = archive.items.map(item => item.postId === postId ? { ...item, deleted: true } : item);
          await store.write(binding, ...location(contactId), { ...archive, items }, { accountScoped: true });
          return { status: 'deleted' };
        }
        return { status: 'unknown' };
      });
    },
    checkLike({ contactId, postId }) {
      return workspace.readNative(async ({ runtime, binding, contacts }) => {
        requireContact(contacts, contactId);
        const post = await storedPost(binding, contactId, postId);
        const result = await runtime.momentsDetail({ postId, author: post.author });
        if (!result.available) return { status: 'unknown' };
        const archive = await readArchive(binding, contactId);
        if (traceEnabled() && findPost(archive, postId)) {
          const items = archive.items.map(item => item.postId === postId
            ? { ...item, likedBySelf: result.likedBySelf, likes: result.likes } : item);
          await store.write(binding, ...location(contactId), { ...archive, items }, { accountScoped: true });
        }
        return { status: result.likedBySelf ? 'liked' : 'unconfirmed', likes: result.likes };
      });
    },
    media({ contactId, postId, index, size }) {
      return workspace.readSnapshot(async ({ binding, contacts, runtime }) => {
        requireContact(contacts, contactId);
        const post = await storedPost(binding, contactId, postId);
        const item = post.media?.[index];
        const resource = item?._resource;
        const video = item?.nativeType === 6;
        return media.read(binding, resource, { runtime, contactId: post.author, postId, mediaIndex: index, persist: traceEnabled,
          kind: size === 'preview' ? 'preview' : video ? 'video' : 'content', previewOnly: video && size === 'preview' });
      });
    },
    like: input => interact('momentsLike', input),
    comment(input) {
      if (typeof input.content !== 'string' || !input.content.trim()) throw Object.assign(new Error('请输入评论。'), { code: 'COMMENT_REQUIRED', outcome: 'not-sent', statusCode: 400 });
      return interact('momentsComment', input);
    },
  };
}

function mergeMoments(previous, items) {
  const posts = new Map((previous?.items || []).map(post => [post.postId, post]));
  for (const post of items) {
    const old = posts.get(post.postId);
    if (!old?.deleted) posts.set(post.postId, { ...post, avatarUrl: post.avatarUrl || old?.avatarUrl });
  }
  return [...posts.values()].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

function explicitlyDeleted(message) {
  const text = (message || '').trim().replace(/[。.!！]$/, '');
  return /^(?:(?:此|这|该)条?)?(?:朋友圈(?:动态)?|动态|内容)已(?:被)?删除$/.test(text)
    || /^(?:(?:this|the) )?(?:moments? post|post) (?:has been|was|is) deleted$/i.test(text);
}
