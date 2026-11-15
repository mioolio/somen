import { fileURLToPath } from 'node:url';
import { createEventLog } from './event-log.mjs';
import { createWorkspaceStore } from './workspace-store.mjs';
import { inspectWorkspaceIdentity, requireWorkspaceIdentity, sessionReference } from './identity.mjs';
import { observeHost } from './host-observer.mjs';
import { observeChild } from './child-observer.mjs';
import { readWindowsCrashEvents } from './crash-events.mjs';
import { crashEventSignature } from './crash-records.mjs';

const crashQueryDelays = [0, 15000, 60000];
const processLossCodes = new Set(['WORKSPACE_PROCESS_MISSING', 'WORKSPACE_PROCESS_REPLACED', 'WORKSPACE_PROCESS_TERMINATED']);

/**
 * Boundary: exact selected-account tracking, local persistence and revocation only.
 * The injected scan must be a fresh normalized snapshot. This module never sends,
 * reads contacts, switches accounts, or silently reacquires a replacement PID.
 */
export function createWorkspaceMonitor({
  scan,
  directory = fileURLToPath(new URL('../../../.local/wechat/', import.meta.url)),
  intervalMs = 10000,
  now = Date.now,
  onState = () => {},
  logger = createEventLog({ directory, now }),
  store = createWorkspaceStore({ directory }),
  processRef = process,
  readCrashEvents = readWindowsCrashEvents,
} = {}) {
  if (typeof scan !== 'function') throw new TypeError('A fresh workspace scan function is required.');
  let state = { status: 'idle', selected: null, canSend: false, selectedAt: null, lastCheckedAt: null, reason: null };
  let reference = null, timer, inFlight, inFlightGeneration, selectionInFlight, disposed = false, generation = 0;
  let processName = 'Weixin.exe', processVersion = null, executablePath = null, lastOperation = null;
  let recentOperations = [];
  let crashTracking = null;
  const crashTimers = new Map();
  const crashQueries = new AbortController();
  const childDisposers = new Set();
  const getState = () => structuredClone({ ...state, logStatus: logger.getStatus() });
  // A runtime captures this once at creation; identity hashes alone cannot distinguish reselections.
  const captureEventScope = () => Object.freeze({ sessionRef: reference, generation,
    pid: state.selected?.pid, startedAt: state.selected?.startedAt, version: processVersion });
  const emit = () => { try { onState(getState()); } catch { /* UI observers never own monitoring. */ } };
  const stopTimer = () => { clearTimeout(timer); timer = undefined; };
  function stopCrashTimers() {
    for (const timer of crashTimers.values()) clearTimeout(timer);
    crashTimers.clear();
  }
  const event = async (type, details = {}, scope) => {
    const source = scope === undefined ? captureEventScope() : scope;
    if (!source || !Number.isSafeInteger(source.generation) || source.generation < 0
      || !(source.sessionRef === null || (typeof source.sessionRef === 'string' && /^[a-f0-9]{24}$/.test(source.sessionRef)))) {
      throw Object.assign(new Error('运行事件归属无效。'), { code: 'WORKSPACE_EVENT_SCOPE_INVALID' });
    }
    // Copy before awaiting so even a mutable caller object cannot change event ownership mid-write.
    const { generation: eventGeneration, sessionRef: eventReference, pid, startedAt, version } = source;
    const current = generation === eventGeneration && reference === eventReference;
    if (current && type === 'native.detached' && details.reason === 'process-terminated') {
      interrupt({ code: 'WORKSPACE_PROCESS_TERMINATED', message: '工作微信进程已结束。' });
    }
    if (current && state.status === 'active' && ['send.started', 'send.completed', 'send.failed', 'native.send-start', 'native.send-result', 'native.operation-start', 'native.operation-failed',
      'action.started', 'action.completed', 'action.failed', 'native.action-start', 'native.action-result', 'native.action-error',
      'contacts.loaded', 'native.contacts-read', 'native.target-bound', 'native.ready'].includes(type)) {
      lastOperation = { lastOperation: details.operation || details.kind || (type.includes('contacts') ? 'contacts' : type === 'native.ready' ? 'initialize' : 'bind-target'),
        lastOperationAt: new Date(now()).toISOString(), lastOperationStatus: details.status || details.code || type.split('.').at(-1) };
      recentOperations.push(lastOperation);
      if (recentOperations.length > 64) recentOperations.shift();
    }
    const context = current && (type.startsWith('native.') || type === 'workspace.interrupted') ? lastOperation : null;
    const logged = await logger.record(type, { pid, startedAt, version, ...context, ...details, sessionRef: eventReference });
    if (!logged && generation === eventGeneration && reference === eventReference && state.status === 'active') {
      interrupt({ code: 'WORKSPACE_LOG_UNAVAILABLE', message: '运行日志暂不可写，已暂停工作微信。' });
    }
    return logged;
  };
  function scheduleCrashCheck(tracking) {
    const delay = crashQueryDelays[tracking.attempts];
    if (disposed || state.status === 'stopped' || delay === undefined) return;
    const timer = setTimeout(() => {
      crashTimers.delete(tracking);
      void collectCrashEvents(tracking);
    }, Math.max(0, tracking.observedAt + delay - now()));
    timer.unref?.();
    crashTimers.set(tracking, timer);
  }
  async function collectCrashEvents(tracking) {
    const delay = crashQueryDelays[tracking.attempts];
    if (tracking.status === 'pending' || delay === undefined || now() < tracking.observedAt + delay) return;
    clearTimeout(crashTimers.get(tracking));
    crashTimers.delete(tracking);
    const { pid, startedAt, ...context } = tracking.scope;
    const observedUntil = new Date(tracking.observedAt).toISOString();
    const until = new Date(now()).toISOString();
    tracking.attempts++;
    tracking.status = 'pending';
    tracking.code = null;
    try {
      if (tracking.attempts === 1) {
        const prior = await logger.readRecent(200, row => row.type === 'workspace.crash.event' && row.pid === pid && row.startedAt === startedAt).catch(() => []);
        for (const row of prior) tracking.logged.add(crashEventSignature(row));
      }
      const records = await readCrashEvents({ pid, startedAt, processName: tracking.processName, observedUntil, until }, { signal: crashQueries.signal });
      if (disposed || state.status === 'stopped') return;
      const faultTime = [...tracking.records.values(), ...records]
        .reduce((earliest, record) => Math.min(earliest, Date.parse(record.time)), Infinity);
      const operation = tracking.operations.findLast(item => Date.parse(item.lastOperationAt) <= faultTime);
      for (const record of records) {
        const details = { ...record, ...context, ...operation, pid, startedAt };
        const signature = crashEventSignature(details);
        tracking.records.set(signature, record);
        if (!tracking.logged.has(signature) && await logger.record('workspace.crash.event', details)) tracking.logged.add(signature);
      }
      tracking.status = tracking.records.size ? 'found' : 'missing';
    } catch (error) {
      tracking.status = 'failed';
      tracking.code = error.code || 'CRASH_QUERY_FAILED';
      if (!disposed && !tracking.queryErrorLogged) {
        tracking.queryErrorLogged = await logger.record('workspace.crash.query.failed', { ...context, pid, startedAt, error });
      }
    } finally {
      tracking.checkedAt = new Date(now()).toISOString();
      scheduleCrashCheck(tracking);
    }
  }
  function interrupt(reason) {
    if (disposed || !['active', 'interrupted'].includes(state.status)) return;
    if (processLossCodes.has(reason.code) && !crashTracking) {
      crashTracking = { observedAt: now(), scope: captureEventScope(), operations: [...recentOperations], processName,
        attempts: 0, status: 'idle', checkedAt: null, code: null, logged: new Set(), records: new Map() };
      scheduleCrashCheck(crashTracking);
    }
    if (state.reason?.code === 'WORKSPACE_PROCESS_TERMINATED' && processLossCodes.has(reason.code)) return;
    if (state.status === 'interrupted' && state.reason?.code === reason.code) return;
    stopTimer();
    state = { ...state, status: 'interrupted', canSend: false, reason };
    void event('workspace.interrupted', { pid: state.selected?.pid, code: reason.code });
    emit();
    schedule();
  }
  function schedule() {
    stopTimer();
    if (disposed || !['active', 'interrupted'].includes(state.status)) return;
    timer = setTimeout(() => { void checkNow().finally(schedule); }, Math.max(1000, intervalMs));
    timer.unref?.();
  }
  async function checkNow() {
    if (disposed || !['active', 'interrupted'].includes(state.status) || !state.selected) return getState();
    if (inFlight && inFlightGeneration === generation) return inFlight;
    const currentGeneration = generation;
    inFlightGeneration = currentGeneration;
    const operation = (async () => {
      try {
        const snapshot = await scan();
        if (disposed || currentGeneration !== generation) return getState();
        state.lastCheckedAt = new Date(now()).toISOString();
        const reason = inspectWorkspaceIdentity(snapshot, state.selected);
        if (reason) interrupt(reason);
        if (crashTracking) await collectCrashEvents(crashTracking);
      } catch (error) {
        if (!disposed && currentGeneration === generation) {
          state.lastCheckedAt = new Date(now()).toISOString();
          await event('workspace.scan.failed', { error });
          interrupt({ code: 'WORKSPACE_SCAN_FAILED', message: '工作微信状态查询失败，请重新选择。' });
        }
      }
      emit();
      return getState();
    })().finally(() => { if (inFlight === operation) inFlight = undefined; });
    inFlight = operation;
    return operation;
  }
  async function performSelection(value, freshSnapshot) {
    if (disposed) throw Object.assign(new Error('微信跟踪已停止。'), { code: 'MONITOR_DISPOSED' });
    const selected = requireWorkspaceIdentity(value);
    const currentGeneration = ++generation;
    stopTimer();
    state = { ...state, status: 'idle', selected, canSend: false, reason: null };
    reference = sessionReference(selected);
    processName = 'Weixin.exe';
    processVersion = null;
    executablePath = null;
    lastOperation = null;
    recentOperations = [];
    crashTracking = null;
    let snapshot;
    try { snapshot = freshSnapshot ?? await scan(); }
    catch (error) {
      if (!disposed && currentGeneration === generation) {
        state = { ...state, status: 'interrupted', reason: { code: 'WORKSPACE_SCAN_FAILED', message: '工作微信状态查询失败，请重新选择。' } };
        await event('workspace.select.failed', { pid: selected.pid, error }); emit();
      }
      throw Object.assign(new Error('工作微信状态查询失败，请重新选择。'), { code: 'WORKSPACE_SCAN_FAILED', cause: error });
    }
    if (disposed || currentGeneration !== generation) return getState();
    const reason = inspectWorkspaceIdentity(snapshot, selected);
    if (reason) {
      state = { ...state, status: 'interrupted', lastCheckedAt: new Date(now()).toISOString(), reason };
      if (processLossCodes.has(reason.code)) interrupt(reason);
      await event('workspace.select.rejected', { pid: selected.pid, code: reason.code });
      schedule();
      emit();
      throw Object.assign(new Error(reason.message), { code: reason.code });
    }
    const instance = snapshot.instances.find(row => row.pid === selected.pid);
    processName = instance.processName || 'Weixin.exe';
    processVersion = instance.version || null;
    executablePath = instance.executablePath || null;
    try {
      await store.write(selected, true);
      if (disposed || currentGeneration !== generation) return getState();
      state = { status: 'active', selected, canSend: true, selectedAt: new Date(now()).toISOString(),
        lastCheckedAt: new Date(now()).toISOString(), reason: null };
      schedule(); emit();
      return getState();
    } catch (error) {
      if (currentGeneration === generation) state = { ...state, status: 'interrupted', canSend: false,
        reason: { code: error.code || 'WORKSPACE_STORE_FAILED', message: '工作微信保存失败。' } };
      await event('workspace.select.failed', { pid: selected.pid, error });
      emit();
      throw error;
    }
  }
  async function select(value, freshSnapshot) {
    if (selectionInFlight) throw Object.assign(new Error('正在切换工作微信，请稍后。'), { code: 'WORKSPACE_SELECTION_BUSY' });
    const operation = performSelection(value, freshSnapshot);
    selectionInFlight = operation;
    try { return await operation; }
    finally { if (selectionInFlight === operation) selectionInFlight = undefined; }
  }
  async function restore() {
    try {
      const saved = await store.read();
      if (!saved || disposed) return getState();
      if (saved.enabled) return await select(saved.identity);
      state = { ...state, status: 'stopped', selected: saved.identity };
      reference = sessionReference(saved.identity);
    } catch (error) {
      if (state.status !== 'interrupted') state = { ...state, status: 'interrupted', canSend: false,
        reason: { code: error.code || 'WORKSPACE_RESTORE_FAILED', message: '工作微信未恢复，请重新选择。' } };
      await event('workspace.restore.failed', { error });
    }
    emit(); return getState();
  }
  const releaseHost = observeHost({ processRef, logger, reference: () => reference,
    context: () => ({ ...captureEventScope(), ...lastOperation }) });
  return {
    select, restore, checkNow, getState, captureEventScope,
    getProcessDetails: () => ({ version: processVersion, executablePath }),
    async getDiagnostics() {
      const seen = new Set();
      const events = await logger.readRecent(200, row => {
        if (row.type !== 'workspace.crash.event') return true;
        const signature = crashEventSignature(row);
        if (seen.has(signature)) return false;
        seen.add(signature);
        return true;
      });
      const crashQuery = crashTracking ?? { status: 'idle', checkedAt: null, code: null };
      const relevantEvents = events.map(event => {
        if (event.type !== 'workspace.crash.event' || !(Date.parse(event.lastOperationAt) > Date.parse(event.time))) return event;
        const { lastOperation, lastOperationStatus, lastOperationAt, ...record } = event;
        return record;
      });
      return { logStatus: logger.getStatus(), events: relevantEvents, crashEvents: structuredClone([...(crashTracking?.records.values() ?? [])]),
        tracking: { status: state.status, pid: state.selected?.pid ?? null, startedAt: state.selected?.startedAt ?? null,
          version: processVersion, lastCheckedAt: state.lastCheckedAt, reason: state.reason,
          exitObservedAt: crashTracking ? new Date(crashTracking.observedAt).toISOString() : null,
          crashQuery: { status: crashQuery.status, checkedAt: crashQuery.checkedAt, code: crashQuery.code } } };
    },
    recordEvent: event,
    trackChild(child, operation = 'native') {
      if (disposed) throw Object.assign(new Error('微信跟踪已停止。'), { code: 'MONITOR_DISPOSED' });
      const childGeneration = generation, childReference = reference;
      const release = observeChild({ child, operation, logger, reference: () => childReference,
        interrupt: reason => { if (childGeneration === generation) interrupt(reason); } });
      childDisposers.add(release);
      return () => { release(); childDisposers.delete(release); };
    },
    async stop() {
      generation++; stopTimer(); stopCrashTimers();
      state = { ...state, status: 'stopped', canSend: false, reason: null };
      if (state.selected) await store.write(state.selected, false);
      emit();
      return getState();
    },
    async dispose() {
      if (disposed) return;
      disposed = true; generation++; stopTimer(); stopCrashTimers();
      crashQueries.abort();
      state = { ...state, status: 'stopped', canSend: false };
      for (const release of childDisposers) release();
      childDisposers.clear(); releaseHost();
      await logger.dispose();
    },
  };
}
