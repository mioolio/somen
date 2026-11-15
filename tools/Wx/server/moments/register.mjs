import { createMomentsService } from './service.mjs';
import { sendMomentsMedia } from './response.mjs';

/** Boundary: Moments feature routes; no friend-profile or sticker logic. */
export function registerMomentsRoutes(router, context) {
  const moments = createMomentsService(context);
  router.get('/moments', ({ url }) => moments.read(url.searchParams.get('contactId'), { archive: url.searchParams.get('archive') === '1' }));
  router.get('/moments/media', async ({ request, url, response }) => {
    const media = await moments.media({ contactId: url.searchParams.get('contactId'), postId: url.searchParams.get('postId'),
      index: Number(url.searchParams.get('index')), size: url.searchParams.get('size') });
    sendMomentsMedia(request, response, media);
  });
  router.post('/moments/collect', async ({ readJson }) => moments.collect(await readJson()));
  router.post('/moments/check-deletion', async ({ readJson }) => moments.checkDeletion(await readJson()));
  router.post('/moments/check-like', async ({ readJson }) => moments.checkLike(await readJson()));
  router.post('/moments/like', async ({ readJson }) => moments.like(await readJson()));
  router.post('/moments/comment', async ({ readJson }) => moments.comment(await readJson()));
}
