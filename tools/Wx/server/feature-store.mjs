import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { join, dirname } from 'node:path';

/** Boundary: private feature snapshots keyed by account or by the exact process lifetime. */
export function createFeatureStore({ directory }) {
  const digest = value => createHash('sha256').update(value).digest('hex');
  const path = (binding, feature, id, accountScoped) => join(directory, 'features',
    digest(JSON.stringify(accountScoped ? [binding.accountId] : [binding.pid, binding.startedAt, binding.accountId])),
    feature, `${digest(id)}.json`);
  return {
    async read(binding, feature, id, { accountScoped = false } = {}) {
      try { return JSON.parse(await readFile(path(binding, feature, id, accountScoped), 'utf8')); }
      catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    },
    async write(binding, feature, id, value, { accountScoped = false } = {}) {
      const file = path(binding, feature, id, accountScoped), temporary = `${file}.${randomUUID()}.tmp`;
      await mkdir(dirname(file), { recursive: true });
      await writeFile(temporary, JSON.stringify(value), { flag: 'wx' });
      await rename(temporary, file);
      return value;
    },
  };
}
