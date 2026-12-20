import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrange, placesOf } from '../public/sheet-view.js';
import { setup } from './helpers/fake-worker.js';

const signup = (call, player, roleId, toon) =>
  call('POST', '/submit', { player, roles: [{ roleId, modes: [toon ? 'me' : 'bot'], toon }] });

test('Generic Mage and Safety Mage are one role, Mage; the safety mage is a tag in the groups', async () => {
  const { roles, steps, templates, groups } = (await setup()('GET', '/admin/state')).body;
  const role = (id) => roles.find((r) => r.id === id);
  assert.equal(role('safety-mage'), undefined);
  assert.equal(role('generic-mage').name, 'Mage');
  assert.equal(role('generic-mage').min, 6);
  assert.deepEqual(role('generic-mage').bots, ['Robox', 'Lobox', 'Wilma', 'Wilhelme']);
  assert.equal(role('oos-bard').name, 'Bard');
  // Generic Mage up to 4, then the Safety Mage last of the critical steps, then 6 generic + 1 safety.
  assert.deepEqual(steps.filter((s) => s.roleId === 'generic-mage').map((s) => [s.tier, s.target]),
    [['critical', 4], ['critical', 5], ['extra', 7]]);
  assert.deepEqual(templates.map((t) => [t.name, t.active]), [['Default', true]]);
  assert.deepEqual(groups[0].places[3], { roleId: 'generic-mage', n: 5, tag: 'Safety Mage' });
  assert.deepEqual(groups.slice(5).map((g) => g.start), [{ roleId: 'generic-mage', n: 4 }, { roleId: 'generic-mage', n: 6 }]);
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
  assert.deepEqual(groups[5].rows.map((r) => r.label), ['Mage 6', 'Mage 8', 'Furious War 13', 'Cleric 3', 'Cleric 8', 'Cleric 13']);
});

test('every numbered position but Mage 9 has a group to start with', async () => {
  const { groups, slots } = (await setup()('GET', '/sheet')).body;
  const placed = new Set(groups.flatMap((g) => g.places).map((p) => p.roleId + p.n));
  assert.deepEqual(slots.filter((s) => !s.unlimited && !placed.has(s.roleId + s.n)).map((s) => s.roleId + s.n), ['generic-mage7']);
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
  assert.match(await put([{ start: null, places: [{ roleId: 'nope', n: 1 }] }]), /Unknown role/);
  assert.equal((await call('PUT', '/admin/groups', { groups: [] }, 'wrong')).status, 401);
});

test('every group can be removed, and then everyone is "no group yet"', async () => {
  const call = setup();
  await signup(call, 'Ann', 'anchor');
  assert.equal((await call('PUT', '/admin/groups', { groups: [] })).status, 200);
  const sheet = (await call('GET', '/sheet')).body;
  assert.deepEqual(sheet.groups, []);
  assert.deepEqual(placesOf(arrange(sheet), 'ann'), ['Anchor 1 on a bot, no group yet']);
  // Saved as the group template of the priority order in use, too.
  const { groupTemplates } = (await call('GET', '/admin/state')).body;
  assert.deepEqual(groupTemplates.map((t) => [t.name, t.active, t.layout]), [['Default', true, []]]);
});

test('group templates can be copied, and saving the groups updates the one in use', async () => {
  const call = setup();
  const state = async () => (await call('GET', '/admin/state')).body;
  let s = await state();
  assert.deepEqual(s.groupTemplates.map((t) => [t.name, t.starred, t.active]), [['Default', true, true]]);
  assert.equal((await call('POST', '/admin/group-templates', { name: 'Copy', layout: s.groups })).status, 200);

  const layout = [{ start: null, places: [{ roleId: 'tank', n: 1 }, { roleId: 'dps', n: 1 }] }];
  assert.deepEqual((await call('PUT', '/admin/groups', { groups: layout })).body, { groups: layout, template: 'Default' });
  s = await state();
  assert.deepEqual(s.groups, layout);
  assert.deepEqual(s.groupTemplates.map((t) => [t.name, t.active, t.layout.length]), [['Default', true, 1], ['Copy', false, 7]]);
  // Group templates aren't put on the sheet on their own; they go with a priority template.
  assert.equal((await call('POST', `/admin/group-templates/${s.groupTemplates[1].id}/use`)).status, 404);
});

test('switching priority templates switches the groups on the sheet', async () => {
  const call = setup();
  const state = async () => (await call('GET', '/admin/state')).body;
  const sheet = async () => (await call('GET', '/sheet')).body;
  await signup(call, 'Tess', 'tank', 'Tanky');
  const defaultGroups = (await state()).groups;
  const small = [{ tier: 'critical', roleId: 'tank', target: 2 }];
  const { body: { id: smallId } } = await call('POST', '/admin/templates', { name: 'Small', steps: small });

  // No group template called "Small" yet: nobody is in a group.
  assert.deepEqual((await call('POST', `/admin/templates/${smallId}/use`)).body, { skipped: 0, groups: null });
  let s = await sheet();
  assert.deepEqual(s.groups, []);
  assert.deepEqual(placesOf(arrange(s), 'tess'), ['Tank 1 on Tanky, no group yet']);
  assert.deepEqual(arrange(s).rest.map((r) => r.label).slice(0, 3), ['Tank 1', 'Tank 2', 'Pillar Mage 1']);
  let st = await state();
  assert.deepEqual(st.groupTemplates.map((t) => [t.name, t.active]), [['Default', false]]);

  // Build the groups and save: that makes the "Small" group template.
  const layout = [{ start: null, places: [{ roleId: 'tank', n: 2 }, { roleId: 'tank', n: 1, tag: 'Main' }] }];
  assert.equal((await call('PUT', '/admin/groups', { groups: layout })).body.template, 'Small');
  st = await state();
  assert.deepEqual(st.groupTemplates.map((t) => [t.name, t.active]), [['Default', false], ['Small', true]]);
  assert.deepEqual(placesOf(arrange(await sheet()), 'tess'), ['Group 1 as Tank 1 on Tanky, CoTH #2']);

  // Back to Default brings its groups back, and then to Small again.
  const defaultId = st.templates.find((t) => t.name === 'Default').id;
  assert.deepEqual((await call('POST', `/admin/templates/${defaultId}/use`)).body, { skipped: 0, groups: 'Default' });
  assert.deepEqual((await state()).groups, defaultGroups);
  assert.equal((await sheet()).groups.length, 7);
  assert.deepEqual((await call('POST', `/admin/templates/${smallId}/use`)).body, { skipped: 0, groups: 'Small' });
  assert.deepEqual((await sheet()).groups, [{ name: 'Group 1', places: layout[0].places }]);
});

test('renaming a priority template renames its group template', async () => {
  const call = setup();
  const { templates } = (await call('GET', '/admin/state')).body;
  await call('PUT', `/admin/templates/${templates[0].id}`, { name: 'Full raid' });
  const s = (await call('GET', '/admin/state')).body;
  assert.deepEqual(s.groupTemplates.map((t) => [t.name, t.active]), [['Full raid', true]]);
});

test('editing the priority template in use changes the live order', async () => {
  const call = setup();
  const { templates } = (await call('GET', '/admin/state')).body;
  const steps = [{ tier: 'critical', roleId: 'cleric', target: 3 }];
  assert.equal((await call('PUT', `/admin/templates/${templates[0].id}`, { steps })).status, 200);
  const s = (await call('GET', '/admin/state')).body;
  assert.deepEqual(s.steps, steps);
  assert.equal(s.templates[0].active, true);
  assert.equal(s.groupTemplates[0].active, true);
});
