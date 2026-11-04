import { createContactService } from './service.mjs';

/** Boundary: contact feature HTTP registration; selected account comes from the shared workspace. */
export function registerContactRoutes(router, context) {
  const contacts = createContactService(context);
  router.get('/contacts', () => contacts.list());
  router.get('/contacts/profile', ({ url }) => contacts.profile(url.searchParams.get('contactId')));
}
