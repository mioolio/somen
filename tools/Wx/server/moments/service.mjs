import { momentsMediaUnavailable, readMomentsNetworkMedia } from './media.mjs';

/** Boundary: account-scoped Moments timeline, compatible album reads and explicit post actions. */
export function createMomentsService({ workspace, store, settings }) {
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
  const currentPage = (binding, contactId) => pagesFor(binding).get(contactId || null);
  const publicSnapshot = (snapshot, archived = false) => {
    return { ...snapshot, traceEnabled: traceEnabled(), items: snapshot.items.map(post => ({
      ...post,
      archived,
      media: archived ? [] : (post.media || []).map(({ _resource, url, ...item }, index) => {
        if (!_resource?.mediaId) return { ...item, url };
        const query = new URLSearchParams({ postId: post.postId, index: String(index) });
        if (snapshot.contactId) query.set('contactId', snapshot.contactId);
        const sameOrigin = `/api/wechat/moments/media?${query}`;
        if (item.nativeType === 6) {
          return { ...item, kind: 'video', contentUrl: `${sameOrigin}&size=video` };
        }
        if (item.nativeType != null && item.nativeType !== 2) return { ...item, url };
        return { ...item, kind: 'image', previewUrl: `${sameOrigin}&size=preview`, contentUrl: `${sameOrigin}&size=content` };
      }),
    })) };
  };
  const requireContact = (contacts, contactId) => {
    if (contactId && !contacts.some(row => row.id === contactId)) throw Object.assign(new Error('请选择已读取的好友。'), { code: 'CONTACT_REQUIRED', statusCode: 400 });
  };
  const findPost = (snapshot, postId) => snapshot?.items.find(row => row.postId === postId);
  const missingPost = () => Object.assign(new Error('请先采集这条朋友圈。'), { code: 'MOMENT_REQUIRED', outcome: 'not-sent', statusCode: 400 });
  function collectedPost(binding, contactId, postId) {
    const post = findPost(currentPage(binding, contactId), postId);
    if (!post) throw missingPost();
    return post;
  }
  function interact(kind, input) {
    return workspace.nativeAction({ requestId: input.requestId, kind, contactId: input.contactId,
      payload: { postId: input.postId, ...(kind === 'momentsComment' ? { content: input.content } : {}) } }, async ({ runtime, binding }) => {
      const timelinePost = findPost(currentPage(binding, null), input.postId);
      const post = timelinePost?.author === input.contactId ? timelinePost : collectedPost(binding, input.contactId, input.postId);
      if (post.deleted) throw Object.assign(new Error('这条动态已删除。'), { code: 'MOMENT_DELETED', statusCode: 409, outcome: 'not-sent' });
      return kind === 'momentsLike' ? runtime.likeMoment(input) : runtime.commentMoment(input);
    });
  }
  function collect({ contactId, cursor = null }) {
    return workspace.readNative(async ({ runtime, binding, contacts }) => {
      requireContact(contacts, contactId);
      const pages = pagesFor(binding);
      const key = contactId || null;
      if (!cursor) pages.delete(key);
      const result = await runtime.moments({ contactId, cursor });
      if (result?.source !== 'wechat-network' || result.nativeStatus?.type !== 0 || result.nativeStatus.code !== 0 || !Array.isArray(result.items)) {
        throw Object.assign(new Error('微信未返回本次朋友圈网络采集结果。'), { code: 'MOMENTS_FRESH_REQUIRED', statusCode: 502 });
      }
      const collectedAt = new Date().toISOString();
      const live = { ...result, collectedAt };
      const previousPage = pages.get(key);
      pages.set(key, previousPage ? { ...live, items: mergeMoments(previousPage, result.items) } : live);
      if (traceEnabled()) {
        try {
          const retained = await readArchive(binding, contactId);
          await store.write(binding, ...location(contactId), { items: mergeMoments(retained, result.items), collectedAt }, { accountScoped: true });
        } catch {
          return publicSnapshot({ ...live, traceWarning: '本次采集未能保存留痕。' });
        }
      }
      return publicSnapshot(live);
    });
  }
  return {
    read(contactId, { archive = false } = {}) {
      if (!archive) return collect({ contactId });
      return workspace.readSnapshot(async ({ binding, contacts }) => {
        requireContact(contacts, contactId);
        const retained = await readArchive(binding, contactId);
        return publicSnapshot({ ...(contactId ? { contactId } : {}), source: 'retained-records', items: retained?.items || [] }, true);
      });
    },
    collect,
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
        const post = collectedPost(binding, contactId, postId);
        const result = await runtime.momentsDetail({ postId, author: post.author });
        if (!result.available) return { status: 'unknown' };
        const likes = { likedBySelf: result.likedBySelf, likes: result.likes };
        if (traceEnabled()) {
          const archive = await readArchive(binding, contactId);
          if (findPost(archive, postId)) {
            const items = archive.items.map(item => item.postId === postId ? { ...item, ...likes } : item);
            await store.write(binding, ...location(contactId), { ...archive, items }, { accountScoped: true });
          }
        }
        Object.assign(post, likes);
        return { status: result.likedBySelf ? 'liked' : 'unconfirmed', likes: result.likes };
      });
    },
    media({ contactId, postId, index, size }) {
      return workspace.readNative(async ({ binding, contacts, runtime }) => {
        requireContact(contacts, contactId);
        const post = collectedPost(binding, contactId, postId);
        const item = post.media?.[index];
        const video = item?.nativeType === 6;
        if (video && size === 'preview') throw momentsMediaUnavailable();
        return readMomentsNetworkMedia(runtime, { mediaId: item?._resource?.mediaId, contactId: post.author, postId, mediaIndex: index,
          kind: size === 'preview' ? 'preview' : video ? 'video' : 'content' });
      }, { attach: false });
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
