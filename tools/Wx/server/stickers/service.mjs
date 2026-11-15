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
    async loadChat(id) {
      try {
        return await workspace.readNative(({ runtime }) => runtime.acquireChatSticker({ id }), { attach: false });
      } catch (error) {
        if (!/^E_PROLOGUE:(6b087c0|56e5fb8)$/.test(error.message)) throw error;
        throw Object.assign(new Error('微信表情读取入口已变化。请在微信正常退出并重新打开后重试。'), {
          code: 'STICKER_CAPTURE_ENTRY_CHANGED', statusCode: 409,
        });
      }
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
