import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assign, needs } from '../src/assign.js';

const roles = [
  { id: 'brotheb', name: 'Brotheb', min: 1, modes: ['bot'] },
  { id: 'cleric', name: 'Cleric', min: 2, modes: ['me', 'bot'] },
  { id: 'tank', name: 'Tank', min: 1, modes: ['me', 'bot'] },
  { id: 'dps', name: 'DPS', min: 0, modes: ['me', 'bot'] },
];
const steps = [
  { tier: 'critical', roleId: 'brotheb', target: 1 },
  { tier: 'critical', roleId: 'tank', target: 1 },
  { tier: 'extra', roleId: 'cleric', target: 3 },
  { tier: 'extra', roleId: 'dps', target: null },
];
const sub = (player, ...ids) => ({ player, roles: ids.map((roleId, i) => ({ rank: i + 1, roleId, modes: ['me'] })) });
const who = (r, id, n = 1) => r.slots.find((s) => s.roleId === id && s.n === n)?.player;

test('moves a placed player when that fills a more critical slot', () => {
  const r = assign(roles, steps, [sub('A', 'tank', 'brotheb'), sub('B', 'cleric', 'tank')]);
  assert.equal(who(r, 'brotheb'), 'A');
  assert.equal(who(r, 'tank'), 'B');
  assert.deepEqual(r.summary.critical, { filled: 2, total: 2 });
});

test('swaps players towards their higher-ranked roles', () => {
  const r = assign(roles, steps, [sub('D', 'cleric', 'tank'), sub('C', 'tank', 'cleric')]);
  assert.equal(who(r, 'tank'), 'C');
  assert.equal(who(r, 'cleric'), 'D');
});

test('open-ended DPS takes everyone willing; the rest go to the bench', () => {
  const r = assign(roles, steps, [sub('E', 'dps'), sub('F', 'dps'), sub('G', 'brotheb'), sub('H', 'brotheb')]);
  assert.equal(r.slots.filter((s) => s.roleId === 'dps' && s.player).length, 2);
  assert.deepEqual(r.bench, ['H']);
});

test('most-needed list follows priority order and shows an open-ended role once', () => {
  const next = needs(assign(roles, steps, [sub('E', 'dps')]), 10).next;
  assert.deepEqual(next.map((s) => `${s.roleId}#${s.n}`), ['brotheb#1', 'tank#1', 'cleric#1', 'cleric#2', 'cleric#3', 'dps#2']);
});
