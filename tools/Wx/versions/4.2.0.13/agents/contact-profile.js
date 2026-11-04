/** Boundary: 4.2.0.13 profile for an exact contact already read under this account.
 * Uses the existing verified contact lookup and owners; no profile changes.
 * Append after contacts.js. Region and avatar field evidence is version-local. */
function nativeContactProfile(contactId) {
 const captured = binding, task = currentTask(), owner = pair(), after = pair();
 const registry = pair(), service = pair(), contact = pair(), username = Memory.alloc(32);
 let constructed = false;
 try {
  fn(0x47220, 'pointer', ['pointer'])(owner);
  const proof = identityFromOwner(owner);
  if (proof.account !== captured.account || proof.self !== captured.self) throw Error('E_ACCOUNT_CHANGED');
  fn(0x88ad0, 'pointer', ['pointer', 'pointer'])(username, Memory.allocUtf8String(contactId)); constructed = true;
  fn(0x384e40, 'pointer', ['pointer', 'pointer'])(owner.readPointer(), registry);
  fn(0x47b5c0, 'pointer', ['pointer', 'pointer'])(registry.readPointer(), service);
  fn(0x10544e0, 'pointer', ['pointer', 'pointer', 'pointer'])(service.readPointer(), contact, username);
  const value = readable(contact.readPointer(), 0x460, 'contact-profile');
  const control = readable(contact.add(8).readPointer(), 16, 'contact-profile-owner');
  if (control.add(8).readS32() <= 0 || text(value.add(8), 256) !== contactId) throw Error('E_CONTACT_PROFILE_IDENTITY');
  const result = { username: contactId, alias: text(value.add(0x28)), remark: text(value.add(0x78)), nickname: text(value.add(0xd8)),
   avatar: { bigUrl: text(value.add(0x138)), smallUrl: text(value.add(0x158)), md5: text(value.add(0x178), 256) } };
  const presence = value.add(0x304).readU32();
  for (const [field, offset, bit] of [['country', 0x208, 0x10], ['province', 0x210, 0x20], ['city', 0x218, 0x40]]) {
   if (presence & bit) result[field] = text(readable(value.add(offset).readPointer(), 32, 'contact-profile-region'), 256);
  }
  const contactCreateTime = value.add(0x2ec).readU32();
  if ((value.add(0x308).readU32() & 0x100) && contactCreateTime > 0) {
   result.addedAt = new Date(contactCreateTime * 1000).toISOString();
   result.addedDate = new Date((contactCreateTime + 8 * 3600) * 1000).toISOString().slice(0, 10);
  }
  fn(0x47220, 'pointer', ['pointer'])(after);
  const current = identityFromOwner(after);
  if (binding !== captured || current.account !== proof.account || current.self !== proof.self || text(value.add(8), 256) !== contactId) throw Error('E_ACCOUNT_CHANGED');
  return result;
 } finally {
  try { if (constructed) fn(0x2010, 'void', ['pointer'])(username); }
  finally { releaseMany([contact, service, registry, after, owner, task]); }
 }
}
rpc.exports.contactProfile = input => readRequest(async () => {
 if (!binding || runtimeBlocked) throw Error('E_READ_NOT_READY');
 if (typeof input?.contactId !== 'string' || !knownContacts.has(input.contactId)) throw Error('E_CONTACT_PROFILE_SCOPE');
 return queue(() => nativeContactProfile(input.contactId));
});
