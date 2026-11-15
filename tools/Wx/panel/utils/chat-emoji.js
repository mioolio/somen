/** 边界：按已验证微信版本加载一次内置表情索引，只替换完整的括号 token。 */
import { workspaceRequest } from '../api/workspace.js';

const brackets = /\[[^\[\]\r\n]+\]/gu;
let cached;

export const hasChatEmoji = message => String(message.type) === '1' && String(message.content ?? '').search(brackets) !== -1;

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

export function splitChatEmoji(text, index) {
  if (!index.size) return [{ text }];
  const parts = [];
  let start = 0;
  for (const { 0: token, index: position } of text.matchAll(brackets)) {
    const src = index.get(token);
    if (!src) continue;
    if (start < position) parts.push({ text: text.slice(start, position) });
    parts.push({ text: token, src });
    start = position + token.length;
  }
  if (start < text.length) parts.push({ text: text.slice(start) });
  return parts;
}
