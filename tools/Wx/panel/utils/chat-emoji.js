/** 边界：按已验证微信版本加载内置表情索引，匹配完整的括号表情和原生斜杠编码。 */
import { workspaceRequest } from '../api/workspace.js';

const brackets = /\[[^\[\]\r\n]+\]/u;
const candidates = new RegExp([brackets.source, /\/:\S/u.source].join('|'), 'u');
const asciiWord = /[A-Za-z0-9_]/u;
const matchers = new WeakMap();
let cached;

export function hasChatEmoji({ type, content, quote }) {
  const kind = String(type);
  return (kind === '1' || (kind === '49' && Boolean(quote))) && candidates.test(String(content ?? ''));
}

export function loadChatEmoji(version) {
  if (cached?.version !== version) {
    const pending = workspaceRequest(`/emoticons/builtin?${new URLSearchParams({ version })}`)
      .then(({ tokens }) => new Map(Object.entries(tokens))).catch(error => {
        if (cached?.pending === pending) cached = undefined;
        throw error;
      });
    cached = { version, pending };
  }
  return cached.pending;
}

function matcherFor(index) {
  if (!matchers.has(index)) {
    const legacy = [...index.keys()].filter(key => key.startsWith('/:'))
      .sort((left, right) => right.length - left.length)
      .map(key => key.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&'));
    matchers.set(index, new RegExp([brackets.source, ...legacy].join('|'), 'gu'));
  }
  return matchers.get(index);
}

export function splitChatEmoji(text, index) {
  if (!index.size) return [{ text }];
  const parts = [];
  let start = 0;
  for (const { 0: token, index: position } of text.matchAll(matcherFor(index))) {
    const end = position + token.length;
    if (token.startsWith('/:') && asciiWord.test(token.at(-1)) && asciiWord.test(text.charAt(end))) continue;
    const src = index.get(token);
    if (!src) continue;
    if (start < position) parts.push({ text: text.slice(start, position) });
    parts.push({ text: token, src });
    start = end;
  }
  if (start < text.length) parts.push({ text: text.slice(start) });
  return parts;
}
