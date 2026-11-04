import { createContactService } from './service.mjs';

/** Boundary: contact feature HTTP registration; selected account comes from the shared workspace. */
export function registerContactRoutes(router, context) {
  const contacts = createContactService(context);
  router.get('/contacts', ({ url }) => contacts.list({ refresh: url.searchParams.get('refresh') === '1' }));
  router.get('/contacts/profile', ({ url }) => contacts.profile(url.searchParams.get('contactId'), { refresh: url.searchParams.get('refresh') === '1' }));
}
