/** Boundary: received-sticker source enumeration; native identifiers and XML remain inside the resident runtime. */
export function createStickerService({ workspace }) {
  return {
    preview(id) {
      return workspace.readSnapshot(async ({ runtime }) => {
        if (!runtime) throw Object.assign(new Error('请刷新表情目录。'), { code: 'STICKER_PREVIEW_UNAVAILABLE', statusCode: 404 });
        try {
          const media = await runtime.stickerPreview({ id });
          return { mimeType: media.mimeType, bytes: Buffer.from(media.base64, 'base64') };
        } catch (error) { if (error.code === 'STICKER_PREVIEW_UNAVAILABLE') error.statusCode = 404; throw error; }
      });
    },
    loadChat(id) {
      return workspace.readNative(({ runtime }) => runtime.acquireChatSticker({ id }), { attach: false });
    },
    add(input) {
      return workspace.nativeAction({ requestId: input.requestId, kind: 'emojiAdd', contactId: input.contactId,
        payload: input.sourceId }, ({ runtime }) => runtime.addSticker(input));
    },
    received({ contactId, limit = 50 }) {
      return workspace.readNative(({ runtime, contacts }) => {
        if (!contacts.some(row => row.id === contactId)) throw Object.assign(new Error('请选择已读取的好友。'), { code: 'CONTACT_REQUIRED', statusCode: 400 });
        return runtime.receivedStickers({ contactId, limit });
      });
    },
  };
}
