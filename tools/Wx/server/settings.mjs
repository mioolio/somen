import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

/** Boundary: persist local WeChat preferences independently of account or send state. */
export async function openSettings(directory) {
  const file = join(directory, 'settings.json');
  let current = Object.freeze({ traceEnabled: true });
  let pending = Promise.resolve();
  try {
    const saved = JSON.parse(await readFile(file, 'utf8'));
    if (typeof saved.traceEnabled === 'boolean') current = Object.freeze({ traceEnabled: saved.traceEnabled });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return {
    get: () => current,
    update({ traceEnabled } = {}) {
      if (typeof traceEnabled !== 'boolean') throw Object.assign(new Error('留痕设置无效。'), { statusCode: 400, code: 'INVALID_SETTINGS' });
      const next = Object.freeze({ traceEnabled });
      const write = pending.then(async () => {
        const temporary = join(directory, `settings.${randomUUID()}.tmp`);
        await mkdir(directory, { recursive: true });
        try {
          await writeFile(temporary, JSON.stringify(next), { flag: 'wx', mode: 0o600 });
          await rename(temporary, file);
          current = next;
        } finally { await unlink(temporary).catch(() => {}); }
        return next;
      });
      pending = write.catch(() => {});
      return write;
    },
  };
}

export function registerSettingsRoutes(router, settings) {
  router.get('/settings', () => settings.get());
  router.post('/settings', async ({ readJson }) => settings.update(await readJson()));
}
