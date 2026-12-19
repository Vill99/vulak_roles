import { test } from 'node:test';
import assert from 'node:assert/strict';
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
  const { slots, groups } = (await setup()('GET', '/sheet')).body;
  const places = groups.flatMap((g) => g.places);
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
  await signup(call, 'Dee', 'dps', 'Deetoon');
  const arranged = arrange((await call('GET', '/sheet')).body);
  assert.deepEqual(placesOf(arranged, 'mia'), ['Group 2 as Mage 3 on Miamage, CoTH #3', 'then you start Group 3']);
  assert.deepEqual(placesOf(arranged, 'ann'), ['Group 1 as Anchor 1 on a bot, do NOT take a CoTH']);
  assert.deepEqual(placesOf(arranged, 'cleric1'), ['Group 4 as Cleric 1 on Toon1, CoTH #4']);
  assert.deepEqual(placesOf(arranged, 'cleric3'), ['Group 6 as Cleric 3 on Toon3, CoTH #3']);
  // No group has a place for DPS, but the player still shows up.
  assert.deepEqual(placesOf(arranged, 'dee'), ['DPS 1 on Deetoon, no group yet']);
  assert.deepEqual(placesOf(arranged, ''), []);
});

test('a role the admin removed disappears from the groups', async () => {
  const call = setup();
  const { roles } = (await call('GET', '/admin/state')).body;
  await call('PUT', '/admin/roles', { roles: roles.filter((r) => r.id !== 'tash-chanter') });
  const { groups } = arrange((await call('GET', '/sheet')).body);
  assert.deepEqual(groups[5].rows.map((r) => r.label), ['Mage 6', 'Mage 7', 'Furious War 13', 'Cleric 3', 'Cleric 8', 'Cleric 13']);
});

test('every numbered position but Mage 8 has a group to start with', async () => {
  const { groups, slots } = (await setup()('GET', '/sheet')).body;
  const placed = new Set(groups.flatMap((g) => g.places).map((p) => p.roleId + p.n));
  assert.deepEqual(slots.filter((s) => !s.unlimited && !placed.has(s.roleId + s.n)).map((s) => s.roleId + s.n), ['generic-mage6']);
});

test('an admin can add, change and remove groups', async () => {
  const call = setup();
  const { groups } = (await call('GET', '/admin/state')).body;
  groups.push({ start: { roleId: 'generic-mage', n: 5 }, places: [{ roleId: 'dps', n: 1, tag: ' Puller ' }, { roleId: 'dps', n: 2, coth: 'no' }] });
  assert.equal((await call('PUT', '/admin/groups', { groups })).status, 200);
  let sheet = (await call('GET', '/sheet')).body;
  assert.deepEqual(sheet.groups[7], {
    name: 'Group 8',
    places: [{ roleId: 'generic-mage', n: 5, coth: 'start' }, { roleId: 'dps', n: 1, tag: 'Puller' }, { roleId: 'dps', n: 2, coth: 'no' }],
  });
  await call('PUT', '/admin/groups', { groups: groups.slice(0, 2) });
  sheet = (await call('GET', '/sheet')).body;
  assert.equal(sheet.groups.length, 2);
});

test('broken groups are refused', async () => {
  const call = setup();
  const put = async (groups) => (await call('PUT', '/admin/groups', { groups })).body.error;
  const tank = { roleId: 'tank', n: 1 };
  assert.match(await put([{ start: null, places: [tank] }, { start: null, places: [tank] }]), /Tank #1 is in the groups twice/);
  assert.match(await put([{ start: tank, places: [] }, { start: null, places: [{ roleId: 'cleric', n: 1 }] }]), /Group 1 begins with someone/);
  assert.match(await put([{ start: null, places: [] }]), /at least one position/);
  assert.match(await put([{ start: null, places: [{ roleId: 'nope', n: 1 }] }]), /Unknown role/);
  assert.equal((await call('PUT', '/admin/groups', { groups: [] }, 'wrong')).status, 401);
});

test('group templates: no duplicates, and using one changes the sheet', async () => {
  const call = setup();
  const state = async () => (await call('GET', '/admin/state')).body;
  let s = await state();
  assert.deepEqual(s.groupTemplates.map((t) => [t.name, t.starred, t.active]), [['Default', true, true]]);
  const copy = await call('POST', '/admin/group-templates', { name: 'Copy', layout: s.groups });
  assert.equal(copy.status, 409);
  assert.match(copy.body.error, /same layout as the template "Default"/);

  const layout = [{ start: null, places: [{ roleId: 'tank', n: 1 }, { roleId: 'dps', n: 1 }] }];
  const { body: { id } } = await call('POST', '/admin/group-templates', { name: 'Tiny', layout });
  assert.deepEqual((await call('POST', `/admin/group-templates/${id}/use`)).body, { skipped: 0 });
  s = await state();
  assert.deepEqual(s.groups, layout);
  assert.deepEqual(s.groupTemplates.map((t) => t.active), [false, true]);
  // The priority templates are separate and untouched.
  assert.deepEqual(s.templates.map((t) => [t.name, t.active]), [['Default', true]]);

  await call('PUT', '/admin/roles', { roles: s.roles.filter((r) => r.id !== 'dps') });
  assert.deepEqual((await call('POST', `/admin/group-templates/${id}/use`)).body, { skipped: 1 });
  assert.equal((await state()).groupTemplates[1].active, true);
});
