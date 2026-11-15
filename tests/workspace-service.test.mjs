import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createWorkspaceService } from '../tools/Wx/server/workspace-service.mjs';
import { createContactService } from '../tools/Wx/server/contacts/service.mjs';
import { createFeatureStore } from '../tools/Wx/server/feature-store.mjs';
import { registerRecentChats } from '../tools/Wx/server/chats/recent.mjs';

/** Boundary: workspace authorization and lifecycle tests use only synthetic scans and native doubles, never Weixin. */
const identity = { pid: 32100, startedAt: '2026-10-30T01:00:00.1234567Z' };
const self = 'wxid_fixture_self';
const contact = id => ({ id, displayName: `fixture-${id}`, isFriend: true });
const current = { ...identity, role: 'main', status: 'identified', account: { id: self, verified: true }, version: '4.2.0.7', executablePath: 'C:\\fixture\\Weixin.exe', processName: 'Weixin.exe' };
const bindingKey = ({ binding }) => `${binding.pid}:${binding.startedAt}:${binding.accountId}`;
const bindTo = (service, contactId = 'fixture_alice') => service.bindTarget({ contactId, bindingKey: bindingKey(service.getState()) });
const sendScope = state => ({ bindingKey: bindingKey(state), contactId: state.target.id, targetKey: state.targetKey });
async function prepareSend(service) {
  await service.readContacts();
  return sendScope(await bindTo(service));
}
async function fixture(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'somen-workspace-service-'));
  const calls = { created: 0, sent: [], targets: [], contacts: 0, disposed: 0, events: [], scans: 0 };
  let target = null;
  let rows = [contact('fixture_alice')];
  let instance = options.manualFriendTarget ? { ...current, version: '4.2.0.13' } : current;
  const failingTargets = new Set();
  const capabilities = { ...(options.manualFriendTarget ? { manualFriendTarget: true } : {}) };
  const runtime = {
    async contacts() { calls.contacts++; return { contacts: rows, capabilities, complete: false }; },
    async bindTarget(value) { if (failingTargets.has(value.id)) throw new Error('fixture bind failed'); target = value; calls.targets.push(value.id); return { bound: true, capabilities: { ...capabilities, text: true, image: true } }; },
    async sendText(input) { calls.sent.push({ target: target?.id, input }); return { status: 'accepted', deliveryConfirmed: true }; },
    async sendImage(input) { calls.sent.push({ target: target?.id, input }); return { status: 'accepted', deliveryConfirmed: true }; },
    async dispose() { calls.disposed++; return { disposed: true }; },
  };
  const service = createWorkspaceService({ directory, testContactId: options.testContactId ?? 'fixture_alice',
    scan: async () => { calls.scans++; return { instances: [{ ...instance }] }; },
    runtimeFactory: async input => { calls.created++; calls.events.push(input.onEvent); return options.factory ? options.factory(input, runtime) : runtime; } });
  t.after(async () => {
    await service.dispose();
    // The generated disposable directory must remain directly under the intended temp root.
    assert.equal(resolve(dirname(directory)), resolve(tmpdir()));
    await rm(directory, { recursive: true, force: true });
  });
  return { service, directory, calls, runtime, rows: value => { rows = value; }, instance: value => { instance = value; }, failingTargets };
}
test('one pinned friend is the only send target even when other contacts are listed', async t => {
  const { service, calls, rows } = await fixture(t);
  await service.select(identity);
  await assert.rejects(service.sendText({ requestId: 'fixture-no-target', content: 'fixture' }), { outcome: 'not-sent' });
  rows([contact('fixture_alice'), contact('fixture_bob'), contact('gh_fixture'), contact('corp@openim'),
    { ...contact('fixture_unknown'), isFriend: false }, contact('group@im.chatroom')]);
  const { items } = await service.readConversations();
  assert.deepEqual(items.map(row => [row.kind, row.isSendTarget]), [
    ['friend', true], ['friend', false], ['official', false], ['enterprise', false], ['other', false], ['group', false],
  ]);
  assert.equal(service.getState().target, null);
  for (const contactId of ['fixture_bob', 'gh_fixture', 'corp@openim']) {
    await assert.rejects(bindTo(service, contactId), { code: 'CONTACT_SCOPE' });
  }
  assert.equal((await bindTo(service)).target.id, 'fixture_alice');
  assert.equal(calls.sent.length, 0);
});
test('manual friend binding requires verified unique friends and rejects stale send scopes', async t => {
  const { service, calls, rows } = await fixture(t, { manualFriendTarget: true });
  await service.select(identity);
  rows([contact('fixture_alice'), contact('fixture_bob'), contact('fixture_self@chatroom'), contact('gh_fixture'), contact('corp@openim'),
    contact('fixture_duplicate'), contact('fixture_duplicate'), { ...contact('fixture_unknown'), isFriend: undefined }, { ...contact('fixture_other'), isFriend: false }]);
  assert.deepEqual((await service.readConversations()).items.filter(row => row.isSendTarget).map(row => row.id), ['fixture_alice', 'fixture_bob']);
  assert.deepEqual(calls.targets, []);
  await assert.rejects(service.bindTarget({ contactId: 'fixture_bob', bindingKey: 'stale' }), { code: 'WORKSPACE_BINDING_CHANGED', outcome: 'not-sent' });
  await assert.rejects(bindTo(service, 'fixture_unknown'), { code: 'CONTACT_SCOPE' });

  const first = sendScope(await bindTo(service));
  const second = sendScope(await bindTo(service, 'fixture_bob'));
  await service.readContacts();
  assert.deepEqual(sendScope(service.getState()), second);
  assert.deepEqual(calls.targets, ['fixture_alice', 'fixture_bob']);
  for (const send of [service.sendText, service.sendImage, service.sendSticker, service.sendEmoticon]) {
    await assert.rejects(send({ ...first, requestId: 'stale-fixture' }), { code: 'CONTACT_SCOPE', outcome: 'not-sent' });
    await assert.rejects(send({ ...second, targetKey: undefined, requestId: 'missing-fixture' }), { code: 'CONTACT_SCOPE', outcome: 'not-sent' });
    await assert.rejects(send({ ...second, bindingKey: 'stale-process', requestId: 'old-process-fixture' }), { code: 'WORKSPACE_BINDING_CHANGED', outcome: 'not-sent' });
  }
  assert.equal(calls.sent.length, 0);
  assert.equal((await service.sendText({ ...second, requestId: 'fixture-manual', content: 'fixture' })).status, 'sent');
  assert.equal(calls.sent[0].target, 'fixture_bob');
  assert.equal(calls.sent[0].input.contactId, 'fixture_bob');

  const rebound = sendScope(await bindTo(service));
  assert.notEqual(rebound.targetKey, first.targetKey);
  await assert.rejects(service.sendText({ ...first, requestId: 'fixture-earlier-approval', content: 'fixture' }), { code: 'CONTACT_SCOPE' });
  assert.equal(calls.sent.length, 1);
});
test('contact browsing does not prepare a sender and can open any listed profile', async t => {
  const { service, directory, calls, rows, runtime, failingTargets } = await fixture(t);
  const aliases = { fixture_alice: 'fixture_alice', fixture_bob: 'wxid_fixtureopaque' };
  runtime.contactProfile = async ({ contactId }) => ({ username: contactId, alias: aliases[contactId] });
  const contacts = createContactService({ workspace: service, store: createFeatureStore({ directory }) });
  await service.select(identity);

  failingTargets.add('fixture_alice');
  assert.deepEqual((await contacts.list()).items, [contact('fixture_alice')]);
  assert.equal(service.getState().target, null);

  rows([contact('fixture_alice'), contact('fixture_bob'), contact('fixture_no_alias')]);
  await contacts.list({ refresh: true });
  for (const [contactId, alias] of [['fixture_alice', 'fixture_alice'], ['fixture_bob', ''], ['fixture_no_alias', '']]) {
    const profile = await contacts.profile(contactId, { refresh: true });
    assert.equal(profile.username, contactId);
    assert.equal(profile.alias, alias);
    assert.deepEqual(await contacts.profile(contactId), profile);
  }
  await assert.rejects(bindTo(service, 'fixture_bob'), { code: 'CONTACT_SCOPE' });
  assert.equal(calls.sent.length, 0);

  rows([contact('fixture_alice')]);
  await contacts.list({ refresh: true });
  failingTargets.clear();
  assert.equal((await bindTo(service)).capabilities.text, true);
  await contacts.list({ refresh: true });
  assert.equal(service.getState().target.id, 'fixture_alice');
  assert.equal(service.getState().capabilities.text, true);
});
test('initial chat list shares one read and refresh or instance switch reloads it', async t => {
  const { service, calls, instance, rows } = await fixture(t);
  await service.select(identity);
  assert.equal(calls.scans, 1);
  rows([contact('fixture_alice'), contact('fixture@chatroom')]);
  const [first, second] = await Promise.all([service.readConversations(), service.readConversations()]);
  assert.equal(first, second);
  assert.equal(calls.contacts, 1);
  assert.deepEqual(first.items.map(item => item.isFriend), [true, false]);
  assert.equal(service.getState().contacts.length, 1);
  assert.equal(service.getState().target, null);
  await service.readConversations({ refresh: true });
  assert.equal(calls.contacts, 2);
  instance({ ...current, pid: current.pid + 1 });
  await service.select({ ...identity, pid: identity.pid + 1 });
  rows([contact('fixture_bob')]);
  assert.equal((await service.readConversations()).items[0].id, 'fixture_bob');
  assert.equal(calls.contacts, 3);
});
test('cached conversations bypass unrelated native work but remain scoped to the active identity', async t => {
  const { service, calls, instance } = await fixture(t);
  await service.select(identity);
  const snapshot = await service.readConversations();
  let release, begin;
  const blocked = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { begin = resolve; });
  const native = service.readNative(() => { begin(); return blocked; });
  try {
    await started;
    assert.equal(await Promise.race([
      service.readConversations(),
      new Promise(resolve => setImmediate(resolve, null)),
    ]), snapshot);
    assert.equal(calls.contacts, 1);
  } finally {
    release();
    await native;
  }

  instance({ ...current, account: { id: 'wxid_fixture_other', verified: true } });
  await assert.rejects(bindTo(service), { code: 'WORKSPACE_NOT_READY' });
  await assert.rejects(service.readConversations(), { code: 'WORKSPACE_NOT_READY' });
  assert.equal(calls.contacts, 1);
});
test('existing-only native reads wait for the normal workspace runtime', async t => {
  const { service, calls, runtime } = await fixture(t);
  await service.select(identity);
  const useRuntime = ({ runtime: current }) => current;
  await assert.rejects(service.readNative(useRuntime, { attach: false }), { code: 'WORKSPACE_RUNTIME_REQUIRED' });
  assert.equal(calls.created, 0);
  await service.readConversations();
  assert.equal(await service.readNative(useRuntime, { attach: false }), runtime);
  assert.equal(calls.created, 1);
});
test('recent chats remember activity order for the selected account across process changes', async t => {
  const { service, directory, instance, calls, rows } = await fixture(t);
  const store = createFeatureStore({ directory });
  let post, get;
  const recent = registerRecentChats({ post: (_path, handler) => { post = handler; }, get: (_path, handler) => { get = handler; } }, { workspace: service, store });
  const touch = (contactId, key = `${identity.pid}:${identity.startedAt}:${self}`) => post({ readJson: async () => ({ contactId, bindingKey: key }) });
  await service.select(identity);
  await store.write({ accountId: self }, 'recent-chats', 'order', ['fixture_bob'], { accountScoped: true });
  const contacts = [contact('fixture_alice'), contact('fixture_bob')];
  rows(contacts);
  await recent.remember({ accountId: self }, { ...await service.readConversations(), selfAvatarUrl: 'fixture-avatar' });
  assert.equal((await get()).items[0].displayName, contacts[1].displayName);
  await assert.rejects(touch('fixture_unknown'), { code: 'RECENT_CHAT_REQUIRED' });
  await Promise.all([touch('fixture_alice'), touch('fixture_bob')]);
  assert.deepEqual((await get()).recentIds, ['fixture_bob', 'fixture_alice']);
  assert.deepEqual((await touch('fixture_alice')).recentIds, ['fixture_alice', 'fixture_bob']);

  const next = { ...identity, pid: identity.pid + 1 };
  instance({ ...current, ...next });
  await service.select(next);
  const cached = await get();
  assert.deepEqual(cached.items.map(row => row.id), ['fixture_alice', 'fixture_bob']);
  assert.equal(cached.selfAvatarUrl, 'fixture-avatar');
  assert.ok(cached.items.every(row => !row.isSendTarget));
  assert.equal(calls.contacts, 1);
  await service.readConversations();
  await assert.rejects(touch('fixture_bob'), { code: 'RECENT_CHAT_REQUIRED' });
  assert.deepEqual((await get()).recentIds, ['fixture_alice', 'fixture_bob']);
  const otherIdentity = { ...next, pid: next.pid + 1 };
  instance({ ...current, ...otherIdentity, account: { id: 'wxid_fixture_other', verified: true } });
  await service.select(otherIdentity);
  assert.deepEqual((await get()).items, []);
  assert.equal(calls.sent.length, 0);
});
test('a repeated request id cannot submit native text twice or change its content', async t => {
  const { service, calls } = await fixture(t);
  await service.select(identity);
  const request = { ...await prepareSend(service), requestId: 'fixture-once', content: 'fixture' };
  assert.equal((await service.sendText(request)).status, 'sent');
  assert.equal((await service.sendText(request)).status, 'sent');
  await assert.rejects(service.sendText({ ...request, content: 'different' }), { code: 'REQUEST_ID_CONFLICT' });
  assert.equal(calls.sent.length, 1);
});

test('a known native preflight rejection keeps sending available and reserves the failed request', async t => {
  const { service, runtime, calls } = await fixture(t);
  const bind = runtime.bindTarget;
  runtime.bindTarget = async contact => {
    const result = await bind(contact);
    return { ...result, capabilities: { ...result.capabilities, sticker: true } };
  };
  runtime.sendSticker = async () => {
    throw Object.assign(new Error('fixture native busy'), { code: 'NATIVE_BUSY', outcome: 'not-sent' });
  };
  await service.select(identity);
  const scope = await prepareSend(service);
  const sticker = { ...scope, requestId: 'fixture-busy-sticker', emoticonId: 'sticker:fixture' };
  await assert.rejects(service.sendSticker(sticker), { code: 'NATIVE_BUSY', outcome: 'not-sent' });
  assert.equal(service.getState().lastReceipt.status, 'failed');
  assert.equal(service.getState().capabilities.sticker, true);
  assert.equal((await service.sendSticker(sticker)).status, 'failed');
  runtime.sendSticker = async input => {
    calls.sent.push(input);
    return { status: 'submitted' };
  };
  assert.equal((await service.sendSticker({ ...sticker, requestId: 'fixture-later-sticker' })).status, 'submitted');
  assert.equal((await service.sendText({ ...scope, requestId: 'fixture-later-text', content: 'fixture' })).status, 'sent');
  assert.equal(calls.sent.length, 2);
});

test('a repeated native feature action reserves once and never repeats the operation', async t => {
  const { service, runtime } = await fixture(t);
  runtime.bindTarget = async () => ({ bound: true, capabilities: { emojiAdd: true } });
  runtime.status = async () => ({ capabilities: { emojiAdd: true } });
  await service.select(identity); await service.readContacts();
  const input = { requestId: 'fixture-add-once', kind: 'emojiAdd', contactId: 'fixture_alice', payload: 'fixture-source' };
  let called = 0;
  const operation = async () => { called++; return { status: 'submitted', nativeEntryCalled: true }; };
  assert.equal((await service.nativeAction(input, operation)).status, 'submitted');
  assert.equal((await service.nativeAction(input, operation)).status, 'submitted');
  assert.equal(called, 1);
});

test('each new send performs one fresh identity check immediately before native submission', async t => {
  const { service, calls, instance } = await fixture(t);
  await service.select(identity);
  const scope = await prepareSend(service);
  const before = calls.scans;
  await service.sendText({ ...scope, requestId: 'fixture-one-fresh-scan', content: 'fixture' });
  assert.equal(calls.scans - before, 1);
  assert.equal(calls.sent.length, 1);
  instance({ ...current, startedAt: '2026-10-30T02:00:00.1234567Z' });
  await assert.rejects(service.sendText({ ...scope, requestId: 'fixture-reused-pid', content: 'fixture' }), { outcome: 'not-sent' });
  assert.equal(calls.sent.length, 1);
});
test('a failed rebind cannot expose a ready recipient or send to an old native target', async t => {
  const { service, calls, rows, failingTargets } = await fixture(t, { manualFriendTarget: true });
  await service.select(identity);
  rows([contact('fixture_alice'), contact('fixture_bob')]);
  const scope = await prepareSend(service);
  failingTargets.add('fixture_bob');
  await assert.rejects(bindTo(service, 'fixture_bob'), /fixture bind failed/);
  assert.equal(service.getState().target, null);
  assert.equal(service.getState().targetKey, null);
  assert.equal(service.getState().capabilities.text, false);
  await assert.rejects(service.sendText({ ...scope, requestId: 'fixture-after-bind-failure', content: 'fixture' }), { code: 'CONTACT_SCOPE' });
  assert.equal(calls.sent.length, 0);
});
test('events from a disposed runtime cannot revoke a replacement workspace', async t => {
  const { service, calls, instance } = await fixture(t);
  await service.select(identity); await prepareSend(service);
  const previousEvent = calls.events[0];
  instance({ ...current, pid: current.pid + 1 });
  await service.select({ ...identity, pid: identity.pid + 1 }); await prepareSend(service);
  previousEvent({ type: 'native.worker-exit', code: 0 });
  assert.equal(service.getState().capabilities.text, true);
});
for (const cleanup of ['legacy-retained', 'failed', 'rejected', 'unresponsive']) {
  test(`selection succeeds while previous native cleanup is ${cleanup}`, { timeout: 3000 }, async t => {
    const { service, runtime, instance, calls } = await fixture(t);
    await service.select(identity);
    const scope = await prepareSend(service);
    const previousEvent = calls.events[0];
    runtime.dispose = () => {
      if (cleanup === 'failed') throw Object.assign(new Error('fixture cleanup failure'), { code: 'FIXTURE_IPC_FAILED' });
      if (cleanup === 'rejected') return Promise.reject(Object.assign(new Error('fixture cleanup rejection'), { code: 'FIXTURE_IPC_FAILED' }));
      return cleanup === 'unresponsive' ? new Promise(() => {}) : Promise.resolve({ retained: true });
    };
    instance({ ...current, pid: current.pid + 1 });
    const next = await service.select({ ...identity, pid: identity.pid + 1 });
    assert.equal(next.binding.pid, identity.pid + 1);
    assert.equal(next.status, 'active');
    assert.equal(next.target, null);
    assert.deepEqual(next.contacts, []);
    assert.equal(next.capabilities.text, false);
    assert.equal(next.diagnostics.retainedRuntimeCount, 1);
    previousEvent({ type: 'native.worker-exit', code: 1 });
    assert.equal(service.getState().status, 'active');
    await assert.rejects(service.sendText({ ...scope, requestId: 'fixture-after-switch', content: 'fixture' }), { code: 'WORKSPACE_BINDING_CHANGED' });
    assert.equal(calls.sent.length, 0);
  });
}
test('selecting the same active instance is idempotent and keeps its work context', async t => {
  const { service, calls } = await fixture(t);
  await service.select(identity); await prepareSend(service);
  const previous = service.getState();
  const selected = await service.select(identity);
  assert.deepEqual(selected.target, previous.target);
  assert.equal(selected.targetKey, previous.targetKey);
  assert.equal(selected.capabilities.text, true);
  assert.equal(calls.created, 1);
  assert.equal(calls.disposed, 0);
});

test('reselecting the same binding permits navigation without clearing an unknown send outcome', async t => {
  const { service, calls, runtime } = await fixture(t);
  await service.select(identity);
  const scope = await prepareSend(service);
  runtime.sendText = async input => { calls.sent.push(input); return { status: 'unknown' }; };
  await service.sendText({ ...scope, requestId: 'fixture-unknown-once', content: 'fixture' });
  const previous = service.getState();
  const selected = await service.select(identity);
  assert.equal(selected.status, 'error');
  assert.deepEqual(selected.lastReceipt, previous.lastReceipt);
  assert.deepEqual(selected.target, previous.target);
  assert.equal(selected.capabilities.text, false);
  assert.equal(calls.created, 1);
  assert.equal(calls.disposed, 0);
  await assert.rejects(service.sendText({ ...scope, requestId: 'fixture-unknown-again', content: 'fixture' }), { code: 'SEND_OUTCOME_UNKNOWN' });
  await assert.rejects(bindTo(service), { code: 'SEND_OUTCOME_UNKNOWN' });
  assert.equal(calls.sent.length, 1);
});

test('switching away and back cannot clear an unknown result for that exact binding', async t => {
  const { service, calls, runtime, instance } = await fixture(t);
  await service.select(identity);
  const scope = await prepareSend(service);
  runtime.sendText = async input => { calls.sent.push(input); return { status: 'unknown' }; };
  await service.sendText({ ...scope, requestId: 'fixture-unknown-before-switch', content: 'fixture' });
  const previous = service.getState().lastReceipt;
  instance({ ...current, pid: current.pid + 1 });
  assert.equal((await service.select({ ...identity, pid: identity.pid + 1 })).status, 'active');
  instance(current);
  const selected = await service.select(identity);
  assert.equal(selected.binding.pid, identity.pid);
  assert.equal(selected.status, 'error');
  assert.deepEqual(selected.lastReceipt, previous);
  assert.equal(selected.target, null);
  await assert.rejects(service.readContacts(), { code: 'SEND_OUTCOME_UNKNOWN' });
  await assert.rejects(service.sendText({ ...scope, requestId: 'fixture-unknown-after-switch', content: 'fixture' }), { code: 'SEND_OUTCOME_UNKNOWN' });
  assert.equal(calls.sent.length, 1);
  assert.equal(calls.created, 1);
});

test('reselecting a verified existing binding restores monitoring without replacing its native context', async t => {
  const { service, calls, instance } = await fixture(t);
  await service.select(identity);
  const scope = await prepareSend(service);
  instance({ ...current, account: { ...current.account, verified: false } });
  await assert.rejects(service.sendText({ ...scope, requestId: 'fixture-identity-paused', content: 'fixture' }));
  assert.equal(service.getState().status, 'lost');
  instance(current);
  const selected = await service.select(identity);
  assert.equal(selected.status, 'active');
  assert.equal(selected.capabilities.text, false);
  assert.equal(selected.targetKey, null);
  assert.notEqual((await bindTo(service)).targetKey, scope.targetKey);
  assert.equal(calls.created, 1);
  assert.equal(calls.disposed, 0);
  assert.equal(calls.sent.length, 0);
});
test('a quiesced native owner stays retained while selecting a different work instance', async t => {
  const { service, calls, runtime, instance } = await fixture(t);
  await service.select(identity); await prepareSend(service);
  const previousEvent = calls.events[0];
  runtime.dispose = async () => ({ disposed: false, retained: true, quiesced: true });
  instance({ ...current, pid: current.pid + 1 });
  const next = await service.select({ ...identity, pid: identity.pid + 1 });
  assert.equal(next.binding.pid, identity.pid + 1);
  assert.equal(next.target, null);
  assert.equal(next.capabilities.text, false);
  assert.equal(next.diagnostics.retainedRuntimeCount, 1);
  await prepareSend(service);
  previousEvent({ type: 'native.detached' });
  assert.equal(service.getState().status, 'active');
  assert.equal(service.getState().capabilities.text, true);
});
test('shutdown during asynchronous runtime creation releases the late runtime without reading contacts', async t => {
  let finishFactory, started;
  const factoryStarted = new Promise(resolve => { started = resolve; });
  const { service, calls } = await fixture(t, { factory: (_input, runtime) => {
    started(); return new Promise(resolve => { finishFactory = () => resolve(runtime); });
  } });
  await service.select(identity);
  const pending = service.readContacts();
  await factoryStarted;
  await service.dispose();
  finishFactory();
  await assert.rejects(pending);
  assert.equal(calls.contacts, 0);
  assert.equal(calls.disposed, 1);
});
test('restoring monitoring never restores a sending target or attaches a native runtime', async t => {
  const { service, directory } = await fixture(t);
  await service.select(identity); await prepareSend(service); await service.dispose();
  let attachments = 0;
  const restored = createWorkspaceService({ directory, scan: async () => ({ instances: [{ ...current }] }),
    runtimeFactory: async () => { attachments++; throw new Error('must not attach'); } });
  t.after(() => restored.dispose());
  await restored.restore();
  assert.equal(restored.getState().status, 'active');
  assert.equal(restored.getState().target, null);
  assert.deepEqual(restored.getState().contacts, []);
  assert.equal(restored.getState().capabilities.text, false);
  assert.equal(attachments, 0);
});
