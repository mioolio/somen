import { readdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Boundary: check source size, root hygiene, bridge dependency direction and independent page registration; no compilation. */
const root = fileURLToPath(new URL('../../', import.meta.url));
const excluded = new Set(['.git', 'node_modules', '.local', 'dist', 'coverage']);
const sourceExtensions = new Set(['.mjs', '.js', '.vue', '.css', '.ps1', '.cs', '.html']);
const failures = [], sources = new Map();
const top = await readdir(root, { withFileTypes: true });
const rootFiles = top.filter(item => item.isFile() && extname(item.name) !== '.md');
if (rootFiles.length > 4) failures.push('主目录有 ' + rootFiles.length + ' 个非 Markdown 文件，最多 4 个');
const bridges = (await readdir(join(root, 'tools'), { withFileTypes: true }))
  .filter(item => item.isDirectory() && item.name !== 'core' && !excluded.has(item.name)).map(item => item.name);
const bridgeOf = name => name.startsWith('tools/') && bridges.includes(name.split('/')[1]) ? name.split('/')[1] : null;

async function visit(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (excluded.has(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) { await visit(path); continue; }
    if (!sourceExtensions.has(extname(path))) continue;
    const source = await readFile(path, 'utf8');
    const name = relative(root, path).replaceAll('\\', '/');
    sources.set(name, source);
    const lines = source.split(/\r?\n/).length;
    if (lines > 2000) failures.push(name + ': ' + lines + ' 行，超过 2000 行');
    if (!/Boundary|边界/.test(source)) failures.push(name + ': 缺少文件职责边界注释');
    for (const match of source.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)['"]([^'"]+)['"]/g)) {
      if (!match[1].startsWith('.')) continue;
      const target = relative(root, resolve(dirname(path), match[1])).replaceAll('\\', '/');
      const bridge = bridgeOf(name), targetBridge = bridgeOf(target);
      if ((name.startsWith('tools/core/') || name.startsWith('apps/')) && targetBridge) failures.push(name + ': 核心和应用不能引用具体桥接器实现');
      if (!bridge) continue;
      if (target.startsWith('tools/core/') || target.startsWith('apps/')) failures.push(name + ': 桥接器不应反向依赖核心或应用');
      if (targetBridge && targetBridge !== bridge) failures.push(name + ': 桥接器不能互相依赖');
    }
  }
}

function checkPages(scope, aggregator) {
  const prefix = scope + '/pages/';
  const pages = new Set();
  for (const name of sources.keys()) {
    if (!name.startsWith(scope + '/')) continue;
    if (name.endsWith('/routes.js')) failures.push(name + ': 页面应使用各自的 route.js，不使用集中 routes.js');
    if (!name.startsWith(prefix)) continue;
    const parts = name.slice(prefix.length).split('/');
    if (parts.length < 2) failures.push(name + ': 页面应放在 pages/<page>/');
    else pages.add(parts[0]);
  }
  if (!pages.size && !sources.has(aggregator)) return;
  if (!/import\.meta\.glob\s*\(\s*['"]\.\/pages\/\*\/route\.js['"]/.test(sources.get(aggregator) || '')) {
    failures.push(aggregator + ': 应自动聚合 ./pages/*/route.js');
  }
  for (const page of pages) {
    if (!sources.has(prefix + page + '/route.js')) failures.push(prefix + page + ': 缺少独立 route.js');
  }
}

await visit(root);
checkPages('apps/panel', 'apps/panel/main.js');
for (const bridge of bridges) checkPages('tools/' + bridge + '/panel', 'tools/' + bridge + '/panel/register.js');
if (failures.length) { console.error(failures.join('\n')); process.exitCode = 1; }
else console.log('边界检查通过：主目录 ' + rootFiles.length + '/4 个非 Markdown 文件；源文件均 ≤2000 行；桥接器与页面独立。');
