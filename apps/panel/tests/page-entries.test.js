/** Boundary: verify migrated page imports through Vite without a listener or native access. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import viteConfig from '../../../tools/core/vite.config.mjs';

test('the migrated registration discovers both pages and lazy-loads their components', async t => {
  const vite = await createServer({ ...viteConfig, server: { ...viteConfig.server, hmr: false } });
  t.after(() => vite.close());
  const { default: registration } = await vite.ssrLoadModule(fileURLToPath(new URL('../../../tools/Wx/panel/register.js', import.meta.url)));
  assert.equal(registration.routes.length, 2);
  for (const route of registration.routes) {
    const component = await route.component();
    assert.equal(typeof component.default.setup, 'function');
  }
});
