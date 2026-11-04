import { createMomentsService } from './service.mjs';

/** Boundary: Moments feature routes; no friend-profile or sticker logic. */
export function registerMomentsRoutes(router, context) {
  const moments = createMomentsService(context);
  router.get('/moments', ({ url }) => moments.read(url.searchParams.get('contactId')));
  router.get('/moments/media', async ({ url, response }) => {
    const media = await moments.media({ contactId: url.searchParams.get('contactId'), postId: url.searchParams.get('postId'),
      index: Number(url.searchParams.get('index')), size: url.searchParams.get('size') });
    response.writeHead(200, { 'Content-Type': media.mimeType, 'Content-Length': media.bytes.length,
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    response.end(media.bytes);
  });
  router.post('/moments/collect', async ({ readJson }) => moments.collect(await readJson()));
  router.post('/moments/like', async ({ readJson }) => moments.like(await readJson()));
  router.post('/moments/comment', async ({ readJson }) => moments.comment(await readJson()));
}
