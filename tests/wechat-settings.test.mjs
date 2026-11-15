import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openSettings } from '../tools/Wx/server/settings.mjs';

/** Boundary: defaults and persisted trace preference in an isolated temporary directory. */
test('trace defaults to on and explicit changes persist in order', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'somen-settings-'));
  try {
    const settings = await openSettings(directory);
    assert.equal(settings.get().traceEnabled, true);
    await settings.update({ traceEnabled: false });
    assert.equal((await openSettings(directory)).get().traceEnabled, false);
    const [disabled, enabled] = await Promise.all([settings.update({ traceEnabled: false }), settings.update({ traceEnabled: true })]);
    assert.deepEqual([disabled.traceEnabled, enabled.traceEnabled, settings.get().traceEnabled], [false, true, true]);
    assert.throws(() => settings.update({ traceEnabled: 'false' }), { code: 'INVALID_SETTINGS' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
