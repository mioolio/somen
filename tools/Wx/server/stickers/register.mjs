import { createStickerService } from './service.mjs';

/** Boundary: sticker catalog, received sources and native sends; no platform/global route table. */
export function registerStickerRoutes(router, context) {
  const { workspace } = context;
  const stickers = createStickerService(context);
  router.get('/emoticons', ({ url }) => workspace.listEmoticons(url.searchParams.get('query') || ''));
  router.get('/emoticons/received', ({ url }) => stickers.received({
    contactId: url.searchParams.get('contactId'), limit: Number(url.searchParams.get('limit') || 50),
  }));
  router.post('/emoticons/add', async ({ readJson }) => stickers.add(await readJson()));
  router.post('/send/emoticon', async ({ readJson }) => workspace.sendEmoticon(await readJson()));
  router.post('/send/sticker', async ({ readJson }) => workspace.sendSticker(await readJson()));
}
