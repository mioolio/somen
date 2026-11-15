/** Boundary: 4.2.0.13 current-account cached roots used by the emoticon path builders.
 * Reads the account's existing path map; never creates directories or downloads. */
Object.assign(PREFIX, {
 '469e0': '55 41 56 56 57 53 48 83 ec 50 48 8d 6c 24 50 48 c7 45 f8 fe ff ff ff',
 '7a60': '48 83 ec 28 48 8b 41 18 48 83 f8 08 72 3b',
});
function nativeWidePath(header, label) {
 const length = header.add(16).readU64().toNumber(), capacity = header.add(24).readU64().toNumber();
 if (!length) return '';
 const data = capacity < 8 ? header : readable(header.readPointer(), (length + 1) * 2, label);
 return data.readUtf16String(length);
}
function currentAccountCachedPath(pathKind) {
 const root = Memory.alloc(32), kind = Memory.alloc(4); let constructed = false;
 try {
  kind.writeU32(pathKind);
  // 469e0 -> current account+370 -> ef9ea0: lookup and wide-string copy.
  fn(0x469e0, 'pointer', ['pointer', 'pointer', 'pointer'])(fn(0x45d10, 'pointer', [])(), root, kind);
  constructed = true;
  return nativeWidePath(root, 'account-cached-root');
 } finally { if (constructed) fn(0x7a60, 'void', ['pointer'])(root); }
}
function currentAccountEmoticonRoot() { return currentAccountCachedPath(11); }
function currentAccountStickerCacheRoot() { return currentAccountCachedPath(15); }
