import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Boundary: classify native conversation identifiers and load the locally authorized test recipient. */
const services = new Set(['filehelper', 'weixin', 'newsapp', 'fmessage', 'medianote', 'qqmail', 'qmessage', 'tmessage', 'floatbottle', 'shakeapp', 'facebookapp', 'feedsapp', 'voiceinputapp', 'notification_messages', 'brandsessionholder', 'brandsessionholder_weapp']);
const internalUser = /^[A-Za-z][A-Za-z0-9_.:-]{0,255}$/;

export function contactKind(contact, accountId) {
  const { id } = contact;
  if (contact.isGroup === true || /@(?:im\.)?chatroom$/.test(id)) return 'group';
  if (contact.isOfficial === true || id.startsWith('gh_')) return 'official';
  if (contact.isEnterprise === true || id.endsWith('@openim')) return 'enterprise';
  if (id === accountId || services.has(id)) return 'service';
  // Older adapters have no native friendship bit and retain their existing list scope.
  return internalUser.test(id) && contact.isFriend !== false ? 'friend' : 'other';
}

export async function readTestContact(directory) {
  let saved;
  try { saved = JSON.parse(await readFile(join(directory, 'send-test-contact.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (typeof saved.contactId !== 'string' || !internalUser.test(saved.contactId)) {
    throw Object.assign(new Error('测试联系人配置无效。'), { code: 'TEST_CONTACT_INVALID' });
  }
  return saved.contactId;
}
