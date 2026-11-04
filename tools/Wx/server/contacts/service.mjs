/** Boundary: current-work-account contact list and profile collection; no message sending or Moments operations. */
export function createContactService({ workspace, store }) {
  return {
    async list() {
      const state = await workspace.readContacts();
      return { items: state.contacts, complete: state.contactsComplete };
    },
    profile(contactId) {
      return workspace.readNative(async ({ runtime, binding, contacts }) => {
        if (!contacts.some(row => row.id === contactId)) throw Object.assign(new Error('请选择已读取的好友。'), { code: 'CONTACT_REQUIRED', statusCode: 400 });
        const profile = await runtime.contactProfile({ contactId });
        return store.write(binding, 'contacts', contactId, { ...profile, collectedAt: new Date().toISOString() });
      });
    },
  };
}
