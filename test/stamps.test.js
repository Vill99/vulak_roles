import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers/fake-worker.js';

const signup = (call, player, toon) => call('POST', '/submit', { player, roles: [{ roleId: 'cleric', modes: ['me'], toon }] });

test('a stamp keeps the sheet as it was, whatever changes later', async () => {
  const call = setup();
  await signup(call, 'Alice', 'Heals');
  const { status, body: { id } } = await call('POST', '/stamps', { lastId: 0 });
  assert.equal(status, 200);
  await call('DELETE', '/submission?player=Alice');
  await call('PUT', '/admin/roles', { roles: [{ name: 'Only role', min: 1, modes: ['me'] }] });

  const { body } = await call('GET', '/stamps/' + id);
  const filled = body.sheet.slots.filter((s) => s.player);
  assert.deepEqual(filled.map((s) => [s.roleId, s.n, s.player, s.toon]), [['cleric', 1, 'Alice', 'Heals']]);
  assert.ok(body.sheet.roles.some((r) => r.id === 'cleric'));
});

test('stamping needs the newest stamp to be known, so two people cannot stamp at once', async () => {
  const call = setup();
  await signup(call, 'Alice', 'Heals');
  const first = (await call('POST', '/stamps', { lastId: 0 })).body.id;
  assert.equal((await call('POST', '/stamps', { lastId: 0 })).status, 409);
  const second = (await call('POST', '/stamps', { lastId: first })).body.id;
  const { stamps } = (await call('GET', '/stamps')).body;
  assert.deepEqual(stamps.map((s) => [s.id, s.players]), [[second, 1], [first, 1]]);
  assert.ok(stamps[0].ageSeconds < 5);
});

test('bad stamps are refused', async () => {
  const call = setup();
  assert.match((await call('POST', '/stamps', { lastId: 0 })).body.error, /Nobody/);
  assert.equal((await call('POST', '/stamps', {})).status, 400);
  assert.equal((await call('GET', '/stamps/99')).status, 404);
});

test('only an admin can delete a stamp', async () => {
  const call = setup();
  await signup(call, 'Alice', 'Heals');
  const first = (await call('POST', '/stamps', { lastId: 0 })).body.id;
  const second = (await call('POST', '/stamps', { lastId: first })).body.id;
  assert.equal((await call('DELETE', `/admin/stamps/${second}`, undefined, 'nope')).status, 401);
  assert.equal((await call('DELETE', `/admin/stamps/${second}`)).status, 200);
  assert.equal((await call('DELETE', `/admin/stamps/${second}`)).status, 404);
  assert.deepEqual((await call('GET', '/stamps')).body.stamps.map((s) => s.id), [first]);
  // Someone with the dialog open when a stamp is deleted can still stamp, and ids are never reused.
  assert.equal((await call('POST', '/stamps', { lastId: second })).body.id, second + 1);
});
