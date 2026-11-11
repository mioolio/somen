import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createEventLog } from '../tools/Wx/monitor/event-log.mjs';
import { createWorkspaceStore } from '../tools/Wx/monitor/workspace-store.mjs';

/** Boundary: diagnostic privacy, bounded retention, local selection persistence and graceful disk failures. */
async function temporary(t) {
  const directory = await mkdtemp(join(tmpdir(), 'somen-monitor-'));
  assert.equal(resolve(directory).startsWith(resolve(tmpdir())), true);
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
test('logs rotate within a fixed file count and never serialize content, account IDs or raw error messages', async t => {
  const directory = await temporary(t);
  const logger = createEventLog({ directory, maxBytes: 256, maxFiles: 3 });
  const sensitive = 'wxid_synthetic_private';
  for (let index = 0; index < 14; index++) {
    await logger.record('send.failed', { pid: 123, attempt: index, accountId: sensitive, message: sensitive,
      error: Object.assign(new Error(sensitive), { code: 'NATIVE_FAILURE' }) });
  }
  logger.recordSync('host.exit', { exitCode: 1 });
  await logger.dispose();
  const files = await readdir(directory);
  assert.ok(files.length <= 3);
  const contents = await Promise.all(files.map(file => readFile(join(directory, file), 'utf8')));
  assert.equal(contents.join('').includes(sensitive), false);
  assert.equal(contents.join('').includes('NATIVE_FAILURE'), true);
  for (const text of contents) for (const line of text.trim().split('\n')) assert.doesNotThrow(() => JSON.parse(line));
});
test('unwritable logging reports health without throwing out of the host', async t => {
  const directory = await temporary(t);
  const blocked = join(directory, 'blocked');
  await writeFile(blocked, 'not a directory');
  const logger = createEventLog({ directory: blocked });
  assert.equal(await logger.record('host.started'), true);
  assert.equal(await logger.record('host.uncaught'), false);
  assert.equal(logger.getStatus().available, false);
  await logger.dispose();
});
test('workspace persistence saves only an explicit selection and preserves stopped intent', async t => {
  const directory = await temporary(t);
  const store = createWorkspaceStore({ directory });
  const identity = { pid: 123, startedAt: '2026-10-30T08:00:00.1234567Z', accountId: 'wxid_synthetic_owner' };
  assert.equal(await store.read(), null);
  await store.write(identity, true);
  assert.deepEqual(await store.read(), { identity, enabled: true });
  await store.write(identity, false);
  assert.equal((await store.read()).enabled, false);
  assert.equal((await readdir(directory)).length, 1);
});

test('diagnostics preserve agent locations and crash context across log rotation and host restart', async t => {
  const directory = await temporary(t);
  const logger = createEventLog({ directory, maxBytes: 512, maxFiles: 3 });
  const context = { pid: 123, version: '4.2.0.13', startedAt: '2026-10-30T08:00:00.1234567Z',
    sessionRef: 'a'.repeat(24), lastOperation: 'image', lastOperationAt: '2026-10-30T08:01:00.000Z', lastOperationStatus: 'started' };
  await logger.record('send.completed', { ...context, code: 'SUBMITTED' });
  await logger.record('native.agent-error', { ...context, agent: 'send', lineNumber: 312, columnNumber: 7,
    accountId: 'wxid_private_fixture', content: 'private body', requestId: 'private-request' });
  await logger.record('native.detached', { ...context, reason: 'process-terminated', crashed: true });
  await logger.record('workspace.crash.event', { ...context, code: '0xc0000005', faultModule: 'Weixin.dll', faultOffset: '0x1234' });
  await logger.dispose();
  assert.equal((await readFile(join(directory, 'monitor.jsonl'), 'utf8')).includes('SUBMITTED'), false);
  await appendFile(join(directory, 'monitor.jsonl'), '{"type":"workspace.heartbeat","at":"2026-10-30T08:10:26.000Z"}\n');
  await appendFile(join(directory, 'monitor.jsonl'), '{"type":');
  const restored = createEventLog({ directory, maxBytes: 512, maxFiles: 3 });
  const events = await restored.readRecent();
  assert.equal(events.length, 3);
  assert.ok(events.every(event => event.level === 'error'));
  assert.deepEqual([events[0].agent, events[0].lineNumber, events[0].columnNumber], ['send', 312, 7]);
  assert.equal(events[0].startedAt, context.startedAt);
  assert.equal(events[1].reason, 'process-terminated');
  assert.equal(events[1].crashed, true);
  assert.equal(events[2].faultOffset, '0x1234');
  assert.equal(events[2].lastOperation, 'image');
  assert.equal(JSON.stringify(events).includes('private'), false);
  await restored.dispose();
});
