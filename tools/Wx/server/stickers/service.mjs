/** Boundary: received-sticker source enumeration; native identifiers and XML remain inside the resident runtime. */
export function createStickerService({ workspace }) {
  return {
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
