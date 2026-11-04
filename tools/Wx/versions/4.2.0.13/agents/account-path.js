/** Boundary: 4.2.0.13 current-account cached emoticon root (native path-kind 11).
 * Reads the account's existing path map; never creates directories or downloads. */
Object.assign(PREFIX, {
 '469e0': '55 41 56 56 57 53 48 83 ec 50 48 8d 6c 24 50 48 c7 45 f8 fe ff ff ff',
 '7a60': '48 83 ec 28 48 8b 41 18 48 83 f8 08 72 3b',
});
function currentAccountEmoticonRoot() {
 const root = Memory.alloc(32), kind = Memory.alloc(4); let constructed = false;
 try {
  kind.writeU32(11);
  // 469e0 -> current account+370 -> ef9ea0: lookup and wide-string copy.
  fn(0x469e0, 'pointer', ['pointer', 'pointer', 'pointer'])(fn(0x45d10, 'pointer', [])(), root, kind);
  constructed = true;
  const length = root.add(16).readU64().toNumber(), capacity = root.add(24).readU64().toNumber();
  if (!length) return '';
  const data = capacity < 8 ? root : readable(root.readPointer(), (length + 1) * 2, 'account-emoticon-root');
  return data.readUtf16String(length);
 } finally { if (constructed) fn(0x7a60, 'void', ['pointer'])(root); }
}
