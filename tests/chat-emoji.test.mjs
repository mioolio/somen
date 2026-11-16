import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerBuiltinEmojiRoutes } from '../tools/Wx/server/stickers/builtin.mjs';
import { hasChatEmoji, splitChatEmoji } from '../tools/Wx/panel/utils/chat-emoji.js';

/** Boundary: check verified-catalog token presentation and HTTP bytes without opening Weixin or sending. */
test('built-in chat emoji serve exact keys and localized names as same-origin PNGs', async () => {
  const routes = new Map();
  const version = '4.2.0.13';
  const binding = { version, executablePath: 'C:\\fixture\\Weixin.exe' };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9f8AAAAASUVORK5CYII=', 'base64');
  const item = (index, token, title, english) => ({ id: `builtin:${index}`, token, title, english, previewUrl: `data:image/png;base64,${png.toString('base64')}` });
  let reads = 0;
  registerBuiltinEmojiRoutes({ get: (path, read) => routes.set(path, read) }, {
    workspace: { getState: () => ({ binding }) },
    async readCatalog(input) {
      reads++;
      assert.equal(input.binding, binding);
      return { items: [item(0, '[Lol]', '破涕为笑', 'Laugh'), item(1, '/::)', '微笑', 'Smile'), item(94, '/:bome', '炸弹', 'Bomb')] };
    },
  });
  const url = path => new URL(path, 'http://localhost');
  const { tokens } = await routes.get('/emoticons/builtin')({ url: url(`/?version=${version}`) });
  assert.deepEqual(Object.keys(tokens).sort(), ['[Laugh]', '[Lol]', '[Smile]', '[微笑]', '[破涕为笑]', '/::)', '/:bome', '[炸弹]', '[Bomb]'].sort());
  assert.equal(tokens['[破涕为笑]'], tokens['[Lol]']);
  assert.notEqual(tokens['[微笑]'], tokens['[Lol]']);
  assert.equal(tokens['/::)'], tokens['[微笑]']);
  assert.equal(tokens['/:bome'], tokens['[炸弹]']);
  assert.equal(tokens['/:bome'], tokens['[Bomb]']);
  assert.match(tokens['[破涕为笑]'], /^\/api\/wechat\/emoticons\/builtin\/image\?/);

  const headers = {}, response = {
    writeHead(status, values) { assert.equal(status, 200); Object.assign(headers, values); },
    end(bytes) { assert.deepEqual(bytes, png); },
  };
  const readImage = routes.get('/emoticons/builtin/image');
  await readImage({ url: url(tokens['[破涕为笑]']), response });
  await readImage({ url: url(tokens['[微笑]']), response });
  await readImage({ url: url(tokens['/:bome']), response });
  assert.equal(reads, 1);
  assert.equal(headers['Content-Type'], 'image/png');
  await assert.rejects(readImage({ url: url('/?version=4.2.0.11&id=builtin:0') }), { code: 'BUILTIN_EMOJI_UNAVAILABLE' });
  await assert.rejects(readImage({ url: url(`/?version=${version}&id=../../Weixin.dll`) }), { code: 'BUILTIN_EMOJI_UNAVAILABLE' });
  await assert.rejects(readImage({ url: url(`/?version=${version}&id=builtin:999`) }), { code: 'BUILTIN_EMOJI_UNAVAILABLE' });
});

test('only exact tokens in type 1 text are replaced while spacing, Unicode, and other brackets stay literal', () => {
  const first = '[破涕为笑]', second = '[微笑]';
  const index = new Map([[first, '/image/0'], [second, '/image/1']]);
  const text = `开头😀 ${first}${second}\n[普通备注] [微笑 ] 原文`;
  assert.equal(hasChatEmoji({ type: '1', content: text }), true);
  assert.equal(hasChatEmoji({ type: 47, content: first }), false);
  assert.equal(hasChatEmoji({ type: 1 }), false);
  assert.deepEqual(splitChatEmoji(text, index), [
    { text: '开头😀 ' }, { text: first, src: '/image/0' }, { text: second, src: '/image/1' }, { text: '\n[普通备注] [微笑 ] 原文' },
  ]);
  assert.deepEqual(splitChatEmoji(text, new Map()), [{ text }]);
  assert.deepEqual(splitChatEmoji('[普通备注]', index), [{ text: '[普通备注]' }]);
});

test('legacy slash codes render next to text and each other without matching a longer word prefix', () => {
  const index = new Map([
    ['/:bome', '/bomb'], ['/:v', '/victory'], ['/::)', '/smile'], ['/::)X', '/longer'], ['[炸弹]', '/bomb'],
  ]);
  const text = '开头/:bome下一句/::)hello/:bome/:v！/:v2 /:bomeastic /:bome_1 /:miss [炸弹]/::)X';
  assert.equal(hasChatEmoji({ type: 1, content: '群消息/:bome' }), true);
  assert.equal(hasChatEmoji({ type: 47, content: '/:bome' }), false);
  assert.equal(hasChatEmoji({ type: 49, content: '/:bome' }), false);
  assert.equal(hasChatEmoji({ type: 49, content: '/:bome', quote: { content: '原消息' } }), true);
  assert.equal(hasChatEmoji({ type: 1, content: 'https://example.test/: http://example.test/path' }), false);
  assert.deepEqual(splitChatEmoji(text, index), [
    { text: '开头' }, { text: '/:bome', src: '/bomb' }, { text: '下一句' }, { text: '/::)', src: '/smile' },
    { text: 'hello' }, { text: '/:bome', src: '/bomb' }, { text: '/:v', src: '/victory' },
    { text: '！/:v2 /:bomeastic /:bome_1 /:miss ' }, { text: '[炸弹]', src: '/bomb' }, { text: '/::)X', src: '/longer' },
  ]);
  assert.deepEqual(splitChatEmoji('/::)Xextra', index), [{ text: '/::)Xextra' }]);
});
