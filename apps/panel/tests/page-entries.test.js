/** Boundary: verify migrated page imports through Vite without a listener or native access. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import viteConfig from '../../../tools/core/vite.config.mjs';

test('the WeChat registration discovers its pages and lazy-loads their components', async t => {
  const vite = await createServer({
    ...viteConfig,
    optimizeDeps: { noDiscovery: true },
    ssr: { resolve: { conditions: ['module', 'development|production'] } },
    server: { ...viteConfig.server, hmr: false },
  });
  t.after(() => vite.close());
  const { default: registration } = await vite.ssrLoadModule(fileURLToPath(new URL('../../../tools/Wx/panel/register.js', import.meta.url)));
  assert.equal(registration.layout, 'desk');
  const routes = new Set(registration.routes.map(route => route.path));
  for (const { path } of registration.navigation) assert.ok(routes.has(path));
  assert.ok(routes.has(registration.settings));
  for (const route of registration.routes) {
    const component = await route.component();
    assert.equal(typeof component.default.setup, 'function');
  }
});
