/** Boundary: current-work-account contact list and profile collection; no message sending or Moments operations. */
import { publicWechatAlias } from '../../runtime/contact-alias.mjs';

const publicProfile = profile => ({ ...profile, alias: publicWechatAlias(profile.alias) });

export function createContactService({ workspace, store }) {
  return {
    async list({ refresh = false } = {}) {
      const cached = workspace.getState().contacts;
      if (!refresh && cached.length) return { items: cached, complete: false };
      const state = await workspace.readContacts({ prepareTarget: false });
      return { items: state.contacts, complete: state.contactsComplete };
    },
    async profile(contactId, { refresh = false } = {}) {
      if (!refresh) {
        const cached = await workspace.readSnapshot(({ binding }) => store.read(binding, 'contacts', contactId));
        if (cached) return publicProfile(cached);
      }
      return workspace.readNative(async ({ runtime, binding, contacts }) => {
        if (!contacts.some(row => row.id === contactId)) throw Object.assign(new Error('请选择已读取的好友。'), { code: 'CONTACT_REQUIRED', statusCode: 400 });
        const profile = publicProfile(await runtime.contactProfile({ contactId }));
        return store.write(binding, 'contacts', contactId, { ...profile, collectedAt: new Date().toISOString() });
      });
    },
  };
}
