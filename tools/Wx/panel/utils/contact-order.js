/** 边界：按显示名为通讯录分组，最近聊天的活动顺序由服务端提供。 */
const collator = new Intl.Collator('zh-CN-u-co-pinyin', { sensitivity: 'base', numeric: true });
const initials = [...'ABCDEFGHJKLMNOPQRSTWXYZ'];
const hanBoundaries = [...'吖八擦搭妸发旮哈讥咔垃妈拏噢趴七呥仨他哇夕丫帀'];

function contactInitial(name) {
  const first = name.normalize('NFKD').match(/[a-z]|\p{Unified_Ideograph}/iu)?.[0];
  if (!first) return '#';
  if (/[a-z]/i.test(first)) return first.toUpperCase();
  // Use the same pinyin collation for the initial and order within a section.
  const boundary = hanBoundaries.findLastIndex(character => collator.compare(first, character) >= 0);
  return initials[Math.max(0, boundary)];
}

export function contactSections(contacts) {
  const sections = new Map();
  for (const contact of contacts.toSorted((a, b) => collator.compare(a.displayName, b.displayName))) {
    const letter = contactInitial(contact.displayName);
    if (!sections.has(letter)) sections.set(letter, []);
    sections.get(letter).push(contact);
  }
  return Array.from(sections).sort(([a], [b]) => a === '#' ? 1 : b === '#' ? -1 : collator.compare(a, b));
}
