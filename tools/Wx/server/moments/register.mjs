import { createMomentsService } from './service.mjs';

/** Boundary: Moments feature routes; no friend-profile or sticker logic. */
export function registerMomentsRoutes(router, context) {
  const moments = createMomentsService(context);
  router.get('/moments', ({ url }) => moments.read(url.searchParams.get('contactId')));
  router.post('/moments/collect', async ({ readJson }) => moments.collect(await readJson()));
  router.post('/moments/like', async ({ readJson }) => moments.like(await readJson()));
  router.post('/moments/comment', async ({ readJson }) => moments.comment(await readJson()));
}
