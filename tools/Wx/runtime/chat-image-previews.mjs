import { createHash } from 'node:crypto';

/** Boundary: keep image identifiers and paths private to the current native worker. */
export function createChatImagePreviews({ generation, read }) {
  const sources = new Map();
  return {
    register(source) {
      const id = createHash('sha256').update(JSON.stringify([generation, source.contactId, source.serverId, source.createTime])).digest('hex');
      const item = sources.get(id) ?? { source };
      sources.delete(id);
      sources.set(id, item);
      if (sources.size > 512) sources.delete(sources.keys().next().value);
      return `/api/wechat/chats/image?id=${id}`;
    },
    read(id) {
      const item = sources.get(id);
      if (!item) throw unavailableChatImage();
      item.pending ||= read(item.source).finally(() => { item.pending = null; });
      return item.pending;
    },
  };
}

export function unavailableChatImage() {
  return Object.assign(new Error('聊天图片暂不可用。'), { code: 'CHAT_IMAGE_UNAVAILABLE', statusCode: 404 });
}
