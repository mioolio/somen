import { createStickerService } from './service.mjs';
import { registerBuiltinEmojiRoutes } from './builtin.mjs';

/** Boundary: sticker catalog, received sources and native sends; no platform/global route table. */
export function registerStickerRoutes(router, context) {
  const { workspace } = context;
  const stickers = createStickerService(context);
  registerBuiltinEmojiRoutes(router, context);
  router.get('/emoticons', ({ url }) => workspace.listEmoticons(url.searchParams.get('query') || '', { refresh: url.searchParams.get('refresh') === '1' }));
  router.get('/emoticons/preview', async ({ url, response }) => {
    const media = await stickers.preview(url.searchParams.get('id'));
    response.writeHead(200, { 'Content-Type': media.mimeType, 'Content-Length': media.bytes.length,
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    response.end(media.bytes);
  });
  router.get('/emoticons/received', ({ url }) => stickers.received({
    contactId: url.searchParams.get('contactId'), limit: Number(url.searchParams.get('limit') || 50),
  }));
  router.post('/emoticons/chat/load', async ({ readJson }) => {
    const { id, automatic } = await readJson();
    return stickers.loadChat(id, { automatic: automatic === true });
  });
  router.post('/emoticons/add', async ({ readJson }) => stickers.add(await readJson()));
  router.post('/send/emoticon', async ({ readJson }) => workspace.sendEmoticon(await readJson()));
  router.post('/send/sticker', async ({ readJson }) => workspace.sendSticker(await readJson()));
}
