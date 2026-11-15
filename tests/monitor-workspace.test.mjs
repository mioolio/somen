import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createWorkspaceMonitor } from '../tools/Wx/monitor/workspace-monitor.mjs';

/** Boundary: workspace identity, failure latching, restoration and child lifecycle without real OS or account access. */
const identity = { pid: 123, startedAt: '2026-10-30T08:00:00.1234567Z', accountId: 'wxid_synthetic_owner' };
const snapshot = (overrides = {}) => ({ instances: [{ ...identity, status: 'identified',
  account: { id: identity.accountId, verified: true }, ...overrides }] });
function fixture(scan = async () => snapshot(), options = {}) {
  const records = [];
  let saved = null;
  const logger = { record: async (type, details) => { records.push({ type, details }); return true; },
    recordSync(type, details) { records.push({ type, details }); },
    readRecent: async (limit = 200, filter = () => true) => records.map(({ type, details }) => ({ ...details, type })).filter(filter).slice(-limit),
    getStatus: () => ({ available: true, code: null }), dispose: async () => {} };
  const store = { read: async () => saved, write: async (selected, enabled) => { saved = { identity: selected, enabled }; } };
  const host = new EventEmitter();
  const monitor = createWorkspaceMonitor({ scan, logger, store, processRef: host, readCrashEvents: async () => [], ...options });
  return { monitor, records, store, host, logger };
}
test('selecting binds exact creation timestamp and account; detached return values cannot mutate binding', async t => {
  const { monitor } = fixture();
  t.after(() => monitor.dispose());
  assert.equal(monitor.getState().canSend, false);
  const state = await monitor.select(identity);
  assert.equal(state.status, 'active');
  assert.equal(state.canSend, true);
  state.selected.accountId = 'wxid_other';
  assert.equal(monitor.getState().selected.accountId, identity.accountId);
});
test('a reused PID, account change and unverifiable account revoke work instead of switching sessions', async t => {
  for (const [overrides, code] of [
    [{ startedAt: '2026-10-30T08:00:00.1234568Z' }, 'WORKSPACE_PROCESS_REPLACED'],
    [{ account: { id: 'wxid_other', verified: true } }, 'WORKSPACE_ACCOUNT_CHANGED'],
    [{ status: 'unidentified', account: null }, 'WORKSPACE_ACCOUNT_UNVERIFIED'],
  ]) {
    let next = snapshot();
    const { monitor } = fixture(async () => next);
    t.after(() => monitor.dispose());
    await monitor.select(identity);
    next = snapshot(overrides);
    const state = await monitor.checkNow();
    assert.equal(state.status, 'interrupted');
    assert.equal(state.reason.code, code);
    assert.equal(state.canSend, false);
    next = snapshot();
    assert.equal((await monitor.checkNow()).canSend, false, 'a later matching scan cannot silently resume sending');
  }
});
test('process disappearance is recorded as missing, not an invented crash', async t => {
  let next = snapshot();
  const { monitor, records } = fixture(async () => next);
  t.after(() => monitor.dispose());
  await monitor.select(identity);
  next = { instances: [] };
  assert.equal((await monitor.checkNow()).reason.code, 'WORKSPACE_PROCESS_MISSING');
  assert.equal(records.at(-1).details.code, 'WORKSPACE_PROCESS_MISSING');
});
test('failed selection and a monitoring scan error leave sending disabled with logs', async t => {
  let failed = true;
  const { monitor, records } = fixture(async () => { if (failed) throw new Error('private error payload'); return snapshot(); });
  t.after(() => monitor.dispose());
  await assert.rejects(monitor.select(identity), { code: 'WORKSPACE_SCAN_FAILED' });
  assert.equal(monitor.getState().status, 'interrupted');
  failed = false;
  await monitor.select(identity);
  failed = true;
  assert.equal((await monitor.checkNow()).canSend, false);
  assert.equal(records.some(item => item.type === 'workspace.scan.failed'), true);
});
test('restore verifies the same session and does not reacquire a replacement process with the same account', async t => {
  const { monitor, store } = fixture(async () => snapshot({ pid: 456 }));
  t.after(() => monitor.dispose());
  await store.write(identity, true);
  const state = await monitor.restore();
  assert.equal(state.status, 'interrupted');
  assert.equal(state.reason.code, 'WORKSPACE_PROCESS_MISSING');
  assert.equal(state.canSend, false);
});
test('only an unexpected native exit is logged and revokes the selected workspace', async t => {
  const { monitor, records, host } = fixture();
  t.after(() => monitor.dispose());
  await monitor.select(identity);
  const child = Object.assign(new EventEmitter(), { pid: 999 });
  const release = monitor.trackChild(child, 'send-text');
  child.emit('exit', 0, null);
  assert.equal(monitor.getState().canSend, true);
  assert.equal(records.some(item => item.type === 'child.exit'), false);
  child.emit('exit', 1, null);
  assert.equal(monitor.getState().canSend, false);
  assert.equal(records.some(item => item.type === 'child.exit' && item.details.exitCode === 1), true);
  host.emit('uncaughtExceptionMonitor', new TypeError('payload'), 'uncaughtException');
  assert.equal(records.some(item => item.type === 'host.uncaught'), true);
  assert.equal(records.find(item => item.type === 'host.uncaught').details.startedAt, identity.startedAt);
  release();
  assert.equal(child.listenerCount('error'), 0);
});
test('concurrent selections cannot race persisted bindings', async t => {
  let resolveScan;
  const { monitor } = fixture(() => new Promise(resolve => { resolveScan = resolve; }));
  t.after(() => monitor.dispose());
  const first = monitor.select(identity);
  await assert.rejects(monitor.select({ ...identity, pid: 456 }), { code: 'WORKSPACE_SELECTION_BUSY' });
  resolveScan(snapshot());
  assert.equal((await first).selected.pid, identity.pid);
});
test('an old native child cannot revoke a newly selected workspace', async t => {
  const { monitor } = fixture();
  t.after(() => monitor.dispose());
  await monitor.select(identity);
  const child = Object.assign(new EventEmitter(), { pid: 999 });
  monitor.trackChild(child);
  await monitor.select(identity);
  child.emit('exit', 1, null);
  assert.equal(monitor.getState().status, 'active');
});
test('interrupted work keeps collecting a later crash and deduplicates repeated system records', async t => {
  let next = snapshot({ version: '4.2.0.13' });
  const crash = { eventId: 1000, code: '0xc0000005', time: '2026-10-30T08:10:26.000Z', faultModule: 'ntdll.dll', faultOffset: '0x1234' };
  let current = Date.parse(crash.time) - 1000;
  const { monitor, records } = fixture(async () => next, { now: () => current, readCrashEvents: async () => [crash] });
  t.after(() => monitor.dispose());
  await monitor.select(identity);
  await monitor.recordEvent('send.started', { operation: 'image' });
  await monitor.recordEvent('native.agent-error', { agent: 'send', lineNumber: 312, columnNumber: 7 });
  current += 2000;
  await monitor.recordEvent('native.operation-start', { operation: 'contacts' });
  const child = Object.assign(new EventEmitter(), { pid: 999 });
  monitor.trackChild(child);
  child.emit('exit', 1, null);
  assert.equal(monitor.getState().canSend, false);
  next = { instances: [] };
  await monitor.checkNow();
  await monitor.checkNow();
  assert.equal(monitor.getState().reason.code, 'WORKSPACE_PROCESS_MISSING');
  assert.equal(records.filter(item => item.type === 'workspace.crash.event').length, 1);
  const recorded = records.find(item => item.type === 'workspace.crash.event').details;
  assert.equal(recorded.pid, identity.pid);
  assert.equal(recorded.startedAt, identity.startedAt);
  assert.equal(recorded.version, '4.2.0.13');
  assert.equal(recorded.faultOffset, '0x1234');
  assert.equal(recorded.lastOperation, 'image');
  assert.equal(recorded.lastOperationStatus, 'started');
  assert.equal(monitor.getState().canSend, false);
});
test('observed process termination is tracked immediately and delayed Windows reports are checked on a bounded schedule', async t => {
  let next = snapshot({ version: '4.2.0.13' }), current = Date.parse('2026-10-30T08:10:00Z');
  const inputs = [];
  const crash = { eventId: 1000, code: '0xc0000005', time: '2026-10-30T08:10:00.000Z', faultModule: 'Weixin.dll' };
  const { monitor, logger, records } = fixture(async () => next, { now: () => current,
    readCrashEvents: async input => { inputs.push(input); return inputs.length > 1 ? [crash] : []; } });
  t.after(() => monitor.dispose());
  // Existing log was written by an earlier monitoring run for the same native lifetime.
  await logger.record('workspace.crash.event', { ...crash, pid: identity.pid, startedAt: identity.startedAt });
  await monitor.select(identity);
  await monitor.recordEvent('native.detached', { reason: 'process-terminated' });
  assert.equal(monitor.getState().reason.code, 'WORKSPACE_PROCESS_TERMINATED');
  assert.equal(monitor.getState().canSend, false);
  next = { instances: [] };
  await monitor.checkNow();
  await monitor.checkNow();
  assert.equal((await monitor.getDiagnostics()).tracking.crashQuery.status, 'missing');
  current += 15000;
  await monitor.checkNow();
  current += 45000;
  await monitor.checkNow();
  current += 120000;
  await monitor.checkNow();
  const result = await monitor.getDiagnostics();
  assert.deepEqual(inputs.map(row => row.observedUntil), Array(3).fill('2026-10-30T08:10:00.000Z'));
  assert.equal(result.tracking.exitObservedAt, inputs[0].observedUntil);
  assert.equal(result.tracking.reason.code, 'WORKSPACE_PROCESS_TERMINATED');
  assert.equal(result.tracking.crashQuery.status, 'found');
  assert.deepEqual(result.crashEvents, [crash]);
  assert.equal(records.filter(row => row.type === 'workspace.crash.event').length, 1);
  assert.equal(JSON.stringify(result.tracking).includes(identity.accountId), false);
});
test('delayed Windows evidence remains attached to the exited process after selecting a new instance', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const crash = { eventId: 1000, time: '2026-10-30T08:10:00.000Z', code: '0xc0000005', faultModule: 'ntdll.dll' };
  let next = snapshot({ version: '4.2.0.13' }), current = Date.parse(crash.time);
  const inputs = [];
  const { monitor, logger } = fixture(async () => next, { now: () => current, readCrashEvents: async input => {
    inputs.push(input);
    return inputs.length > 1 ? [crash] : [];
  } });
  t.after(() => monitor.dispose());
  let recorded;
  const logged = new Promise(resolve => { recorded = resolve; });
  const record = logger.record;
  logger.record = async (...args) => {
    const written = await record(...args);
    if (args[0] === 'workspace.crash.event') recorded(args[1]);
    return written;
  };

  await monitor.select(identity);
  await monitor.recordEvent('native.detached', { reason: 'process-terminated' });
  await monitor.checkNow();
  assert.equal(inputs.length, 1);
  const newIdentity = { ...identity, pid: 456, startedAt: '2026-10-30T08:10:01.1234567Z' };
  next = snapshot(newIdentity);
  await monitor.select(newIdentity);
  current += 15000;
  t.mock.timers.tick(15000);

  const evidence = await logged;
  assert.equal(evidence.pid, identity.pid);
  assert.equal(evidence.startedAt, identity.startedAt);
  assert.equal(inputs[1].observedUntil, crash.time);
  const result = await monitor.getDiagnostics();
  assert.equal(result.tracking.pid, newIdentity.pid);
  assert.equal(result.tracking.status, 'active');
  assert.deepEqual(result.crashEvents, []);
});
test('retired runtime events retain their original session and failed logs cannot interrupt a new binding', async t => {
  let current = snapshot();
  const { monitor, records, logger } = fixture(async () => current);
  t.after(() => monitor.dispose());
  await monitor.select(identity);
  const oldScope = monitor.captureEventScope();
  assert.equal(Object.isFrozen(oldScope), true);
  const nextIdentity = { pid: 456, startedAt: '2026-10-30T09:00:00.1234567Z', accountId: 'wxid_synthetic_second' };
  current = snapshot({ ...nextIdentity, account: { id: nextIdentity.accountId, verified: true } });
  await monitor.select(nextIdentity);
  const currentScope = monitor.captureEventScope();
  assert.notEqual(oldScope.sessionRef, currentScope.sessionRef);
  logger.record = async (type, details) => { records.push({ type, details }); return type !== 'runtime.retirement.failed'; };
  assert.equal(await monitor.recordEvent('runtime.retirement.failed', { operation: 'dispose' }, oldScope), false);
  assert.equal(records.at(-1).details.sessionRef, oldScope.sessionRef);
  assert.equal(monitor.getState().status, 'active');
  assert.deepEqual(monitor.getState().selected, nextIdentity);
  assert.equal(monitor.getState().canSend, true);
});
test('reselecting the same identity also separates retired runtime log failures by generation', async t => {
  const { monitor, records, logger } = fixture();
  t.after(() => monitor.dispose());
  await monitor.select(identity);
  const oldScope = monitor.captureEventScope();
  await monitor.select(identity);
  const currentScope = monitor.captureEventScope();
  assert.equal(oldScope.sessionRef, currentScope.sessionRef);
  assert.notEqual(oldScope.generation, currentScope.generation);
  logger.record = async (type, details) => { records.push({ type, details }); return type !== 'runtime.error'; };
  await monitor.recordEvent('runtime.error', {}, oldScope);
  assert.equal(monitor.getState().status, 'active');
  await monitor.recordEvent('runtime.error', {}, currentScope);
  assert.equal(monitor.getState().reason.code, 'WORKSPACE_LOG_UNAVAILABLE');
});
test('unscoped current events keep their failure behavior and invalid scopes do not fall back to the current selection', async t => {
  const { monitor, records, logger } = fixture();
  t.after(() => monitor.dispose());
  await monitor.select(identity);
  const before = records.length;
  await assert.rejects(monitor.recordEvent('runtime.error', {}, null), { code: 'WORKSPACE_EVENT_SCOPE_INVALID' });
  assert.equal(records.length, before);
  assert.equal(monitor.getState().status, 'active');
  logger.record = async (type, details) => { records.push({ type, details }); return type !== 'runtime.error'; };
  await monitor.recordEvent('runtime.error');
  assert.equal(monitor.getState().reason.code, 'WORKSPACE_LOG_UNAVAILABLE');
});
