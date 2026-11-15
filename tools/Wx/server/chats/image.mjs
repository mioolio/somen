/** Boundary: deliver a private worker's account-scoped chat image by opaque preview id. */
export function registerChatImageRoute(router, workspace) {
  router.get('/chats/image', async ({ url, response }) => {
    const id = url.searchParams.get('id');
    const unavailable = () => Object.assign(new Error('聊天图片暂不可用。'), { code: 'CHAT_IMAGE_UNAVAILABLE', statusCode: 404 });
    const runtime = workspace.readSnapshot(value => value.runtime);
    if (!runtime) throw unavailable();
    const media = await runtime.chatImage({ id });
    if (workspace.readSnapshot(value => value.runtime) !== runtime) throw unavailable();
    const bytes = Buffer.from(media.base64, 'base64');
    response.writeHead(200, { 'Content-Type': media.mimeType, 'Content-Length': bytes.length,
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      ...(media.source && { 'X-Somen-Media-Source': media.source }) });
    response.end(bytes);
  });
}
