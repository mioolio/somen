import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { agentSource, versionDefinition } from '../agent-sources.mjs';

/** Boundary: .13 recipient changes with simulated native proofs and ownership counters. */
test('recipient changes preserve the account and fence the old target on failed proof', async () => {
  const version = '4.2.0.13';
  const manifest = await versionDefinition(version);
  assert.equal(manifest.capabilities.manualFriendTarget, true);
  const proof = { account: 'fixture-native-account', self: 'fixture_self', displayNameMatches: true, isFriend: true };
  const context = vm.createContext({ rpc: {}, Process: { id: 42, getCurrentThreadId: () => 32 }, proof });
  const run = (source) => vm.runInContext(source, context);
  run(await agentSource('send', version));
  run(`
    lookup = chatId => ({ ...proof, chatId });
    queue = callback => Promise.resolve().then(() => callback(() => false));
    moduleVerified = () => {};
    fn = () => {};
    currentTask = () => ({ readPointer: () => ({ add: () => ({ readU32: () => 1 }) }) });
    release = () => {};
  `);
  const api = context.rpc.exports;
  const config = (chatId, displayName = `Fixture ${chatId}`) => ({ pid: 42, self: proof.self, generation: 'abcdef12-1234-1234-1234-abcdef123456',
    chatId, sessionId: chatId, displayName, validatedBinarySha256: manifest.dllSha256, validatedImageBinarySha256: manifest.dllSha256 });

  assert.equal(run("matchesSendName('（未命名）', '', '')"), true);
  assert.equal(run("matchesSendName('（未命名）', null, '')"), false);
  assert.equal(run("matchesSendName('（未命名）', 'fixture name', '')"), false);
  assert.equal((await api.prepare(config('fixture_alice', 'fixture_alice'))).chatId, 'fixture_alice');
  run("stickerPending.add('fixture-sticker'); imageResources.set('fixture-image', {});");
  await assert.rejects(api.prepare(config('fixture_bob')), /E_NATIVE_SEND_BUSY/);
  assert.equal(api.inspect().chatId, 'fixture_alice');
  run("stickerPending.clear(); tasks.set('completed', { completed: true });");
  assert.equal((await api.prepare(config('fixture_bob'))).chatId, 'fixture_bob');
  assert.equal(run('imageResources.size'), 0);
  assert.equal(run("tasks.has('completed')"), true);
  assert.throws(() => run("validateRequest({to:'fixture_alice',requestId:'fixture-old',text:'fixture'})"), /E_CHAT_SCOPE/);

  proof.isFriend = false;
  const imageResource = 'wxcc-image-abcdef12-1234-1234-1234-abcdef123456';
  const imageSha256 = 'a'.repeat(64);
  run(`imageResources.set('${imageResource}', { sha256: '${imageSha256}', used: false });`);
  const results = [
    await api.sendText({ to: 'fixture_bob', requestId: 'fixture-text', text: 'fixture' }),
    await api.sendImage({ to: 'fixture_bob', requestId: 'fixture-image', imageResource, imageSha256 }),
    await api.sendSticker({ to: 'fixture_bob', requestId: 'fixture-sticker', key: 'fixture' }),
  ];
  for (const result of results) {
    assert.equal(result.status, 'failed');
    assert.equal(result.nativeEntryCalled, false);
  }
  await assert.rejects(api.prepare(config('fixture_alice')), /E_TARGET_IDENTITY/);
  assert.equal(api.inspect().ready, false);
  proof.isFriend = true;
  proof.account = 'fixture-other-native-account';
  await assert.rejects(api.prepare(config('fixture_alice')), /E_ACCOUNT_CHANGED/);
  assert.equal(api.inspect().ready, false);
});
