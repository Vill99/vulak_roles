import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GROUPS } from '../src/groups.js';
import { arrange, placesOf } from '../public/sheet-view.js';
import { setup } from './helpers/fake-worker.js';

const signup = (call, player, roleId, toon) =>
  call('POST', '/submit', { player, roles: [{ roleId, modes: [toon ? 'me' : 'bot'], toon }] });

test('migration adds a critical Safety Mage and Furious War 13-16, in the live order and the Default template', async () => {
  const { roles, steps, templates } = (await setup()('GET', '/admin/state')).body;
  const role = (id) => roles.find((r) => r.id === id);
  assert.equal(role('safety-mage').min, 1);
  assert.deepEqual(role('safety-mage').bots, ['Wilhelme']);
  assert.deepEqual(role('generic-mage').bots, ['Robox', 'Lobox', 'Wilma']);
  assert.equal(roles.indexOf(role('safety-mage')), roles.indexOf(role('generic-mage')) + 1);
  const critical = steps.filter((s) => s.tier === 'critical');
  assert.deepEqual(critical.at(-1), { tier: 'critical', roleId: 'safety-mage', target: 1 });
  assert.deepEqual(steps.filter((s) => s.tier === 'extra').slice(-3).map((s) => [s.roleId, s.target]),
    [['furious-war', 16], ['dps', null], ['wizard', null]]);
  assert.deepEqual(templates.map((t) => [t.name, t.starred, t.active]), [['Default', true, true]]);
});

test('every place in the groups is a slot that can be filled, and only group starters appear twice', async () => {
  const { slots } = (await setup()('GET', '/sheet')).body;
  const places = GROUPS.flatMap((g) => g.places);
  for (const p of places) assert.ok(slots.some((s) => s.roleId === p.roleId && s.n === p.n), `${p.roleId} ${p.n}`);
  const once = places.filter((p) => p.coth !== 'start').map((p) => p.roleId + p.n);
  assert.equal(new Set(once).size, once.length);
  for (const p of places.filter((p) => p.coth === 'start')) assert.ok(once.includes(p.roleId + p.n));
});

test('players see their group and CoTH order', async () => {
  const call = setup();
  await signup(call, 'Mia', 'generic-mage', 'Miamage');
  await signup(call, 'Ann', 'anchor');
  for (const n of [1, 2, 3]) await signup(call, `Cleric${n}`, 'cleric', `Toon${n}`);
  const arranged = arrange((await call('GET', '/sheet')).body);
  assert.deepEqual(placesOf(arranged, 'mia'), ['Group 2 as Mage 3 on Miamage, CoTH #3', 'then you start Group 3']);
  assert.deepEqual(placesOf(arranged, 'ann'), ['Group 1 as Anchor 1 on a bot, do NOT take a CoTH']);
  assert.deepEqual(placesOf(arranged, 'cleric1'), ['Group 4 as Cleric 1 on Toon1, CoTH #4']);
  // No group has a place for Cleric 3, but the player still shows up.
  assert.deepEqual(placesOf(arranged, 'cleric3'), ['Cleric 3 on Toon3, no group yet']);
  assert.deepEqual(placesOf(arranged, ''), []);
});

test('a role the admin removed disappears from the groups', async () => {
  const call = setup();
  const { roles } = (await call('GET', '/admin/state')).body;
  await call('PUT', '/admin/roles', { roles: roles.filter((r) => r.id !== 'tash-chanter') });
  const { groups } = arrange((await call('GET', '/sheet')).body);
  assert.deepEqual(groups[5].rows.map((r) => r.label), ['Mage 6', 'Mage 7']);
});
