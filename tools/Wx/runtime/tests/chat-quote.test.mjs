import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';

/** Boundary: exercise the .13 quote parser and DTO with in-memory native fields. */
const source = readFileSync(new URL('../../versions/4.2.0.13/agents/chat-history.js', import.meta.url), 'utf8');
const fixture = `<?xml version="1.0"?><msg><appmsg appid="" sdkver="0"><title><![CDATA[回复 & 例子]]></title><type>57</type>
  <refermsg><type>1</type><displayname>示例 &amp; 好友</displayname><content>原文 &lt;button&gt; &#x1F642;</content><svrid>123</svrid></refermsg>
  <appattach><content>fixture private metadata</content></appattach></appmsg></msg>`;
const normalized = { content: '回复 & 例子', quote: { author: '示例 & 好友', content: '原文 <button> 🙂' } };
const plain = value => JSON.parse(JSON.stringify(value));
const { historyQuote, decodeHistory } = runInNewContext(`${source}
  flag = value => value;
  vector = value => value;
  ({ historyQuote, decodeHistory });`, {
  PREFIX: {}, rpc: { exports: {} }, Process: { id: 1 }, binding: { self: 'fixture-self', generation: 'fixture' }, bindingRevision: 1,
  readable() {}, text: value => typeof value === 'string' ? value : value.text,
});

test('quote extraction uses only the direct app message and referenced text fields', () => {
  assert.deepEqual(plain(historyQuote('fixture-group-sender:\n' + fixture)), normalized);
  assert.equal(historyQuote(fixture.replace('<type>57</type>', '<type>5</type>')), null);
  assert.equal(historyQuote(fixture.replace('</refermsg>', '</extra>')), null);
  assert.equal(historyQuote(fixture.replace('<refermsg>', '<other><refermsg>').replace('</refermsg>', '</refermsg></other>')), null);
  assert.equal(historyQuote('<appmsg><title><![CDATA[<refermsg>literal keeps XML structure separate</refermsg>]]></title><type>57</type></appmsg>'), null);
});

test('non-text quote previews omit structured media payloads', () => {
  const media = '<appmsg><title>收到</title><type>57</type><refermsg><type>3</type><displayname>示例</displayname><content><![CDATA[<img key="secret"/>]]></content></refermsg></appmsg>';
  assert.deepEqual(plain(historyQuote(media)), { content: '收到', quote: { author: '示例', content: '[图片]' } });
});

test('native type-49 replies emit plain DTO fields and the other subtypes skip optional XML', () => {
  const u64 = value => ({ readU64: () => ({ toString: () => String(value), toNumber: () => Number(value) }) });
  let xmlReads = 0;
  const row = (subType, content, xml, length = xml.length) => ({ ...u64(1), add(offset) {
    if (offset === 0x98) { xmlReads++; return { text: xml, add: () => u64(length) }; }
    return { 8: u64(49), 0x10: u64(subType), 0x18: true, 0x20: u64(2), 0x28: content, 0x48: true,
      0x50: 'fixture-other', 0x90: false, 0xb8: true }[offset];
  } });
  const rows = [row(57, fixture, ''), row(57, '摘要', fixture), row(5, '<appmsg><key>metadata</key></appmsg>', fixture), row(57, '摘要', '', 300000)];
  const group = { text: 'fixture-chat', add: () => ({ count: rows.length, begin: { add: index => rows[index / 0xc0] } }) };
  const result = { add: offset => ({ 0x30: 'fixture-self', 0x50: { count: 1, begin: { add: () => group } } })[offset] };
  const messages = plain(decodeHistory(result, { to: 'fixture-chat', limit: rows.length }).messages);
  const shown = ({ content, subType, quote }) => ({ content, subType, ...(quote ? { quote } : {}) });
  assert.deepEqual(messages.map(shown), [{ ...normalized, subType: '57' }, { ...normalized, subType: '57' }, { content: '', subType: '5' }, { content: '', subType: '57' }]);
  assert.equal(xmlReads, 2);
});
