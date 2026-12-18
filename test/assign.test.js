import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assign, needs } from '../src/assign.js';

const roles = [
  { id: 'pillar-mage', name: 'Pillar Mage', min: 1, modes: ['bot'] },
  { id: 'cleric', name: 'Cleric', min: 2, modes: ['me', 'bot'] },
  { id: 'tank', name: 'Tank', min: 1, modes: ['me', 'bot'] },
  { id: 'dps', name: 'DPS', min: 0, modes: ['me', 'bot'] },
];
const steps = [
  { tier: 'critical', roleId: 'pillar-mage', target: 1 },
  { tier: 'critical', roleId: 'tank', target: 1 },
  { tier: 'extra', roleId: 'cleric', target: 3 },
  { tier: 'extra', roleId: 'dps', target: null },
];
const sub = (player, ...ids) => ({ player, roles: ids.map((roleId, i) => ({ rank: i + 1, roleId, modes: roleId === 'pillar-mage' ? ['bot'] : ['me'] })) });
const who = (r, id, n = 1) => r.slots.find((s) => s.roleId === id && s.n === n)?.player;

test('moves a placed player when that fills a more critical slot', () => {
  const r = assign(roles, steps, [sub('A', 'tank', 'pillar-mage'), sub('B', 'cleric', 'tank')]);
  assert.equal(who(r, 'pillar-mage'), 'A');
  assert.equal(who(r, 'tank'), 'B');
  assert.deepEqual(r.summary.critical, { filled: 2, total: 2 });
});

test('swaps players towards their higher-ranked roles', () => {
  const r = assign(roles, steps, [sub('D', 'cleric', 'tank'), sub('C', 'tank', 'cleric')]);
  assert.equal(who(r, 'tank'), 'C');
  assert.equal(who(r, 'cleric'), 'D');
});

test('open-ended DPS takes everyone willing; the rest go to the bench', () => {
  const r = assign(roles, steps, [sub('E', 'dps'), sub('F', 'dps'), sub('G', 'pillar-mage'), sub('H', 'pillar-mage')]);
  assert.equal(r.slots.filter((s) => s.roleId === 'dps' && s.player).length, 2);
  assert.deepEqual(r.bench, ['H']);
});

test('most-needed list follows priority order and shows an open-ended role once', () => {
  const next = needs(assign(roles, steps, [sub('E', 'dps')]), 10).next;
  assert.deepEqual(next.map((s) => `${s.roleId}#${s.n}`), ['pillar-mage#1', 'tank#1', 'cleric#1', 'cleric#2', 'cleric#3', 'dps#2']);
});

test('named bots cap how many players can fill a role as a bot, and each gets a name', () => {
  const botRoles = [
    { id: 'cleric', name: 'Cleric', min: 3, modes: ['me', 'bot'], bots: ['Clerbot1', 'Clerbot2'] },
    { id: 'dps', name: 'DPS', min: 0, modes: ['me', 'bot'] },
  ];
  const s = (player, roleId, modes, toon) => ({ player, roles: [{ rank: 1, roleId, modes, toon }] });
  const r = assign(botRoles, [], [
    s('A', 'cleric', ['bot']),
    s('B', 'cleric', ['bot']),
    s('C', 'cleric', ['bot']),           // no bot left for C
    s('D', 'cleric', ['me', 'bot'], 'Vill'), // either: should use own toon, not a bot
  ]);
  const clerics = r.slots.filter((x) => x.roleId === 'cleric' && x.player);
  assert.equal(clerics.length, 3);
  assert.deepEqual(r.bench, ['C']);
  assert.deepEqual(clerics.filter((x) => x.mode === 'bot').map((x) => x.bot).sort(), ['Clerbot1', 'Clerbot2']);
  assert.equal(clerics.find((x) => x.player === 'D').toon, 'Vill');
});

test('frees a bot by moving an either-way player to their own toon when needed', () => {
  const botRoles = [
    { id: 'pillar-mage', name: 'Pillar Mage', min: 1, modes: ['bot'], bots: ['Brotheb'] },
    { id: 'tank', name: 'Tank', min: 1, modes: ['me', 'bot'], bots: ['Tankbot'] },
  ];
  const r = assign(botRoles, [], [
    { player: 'A', roles: [{ rank: 1, roleId: 'tank', modes: ['bot'] }] },
    { player: 'B', roles: [{ rank: 1, roleId: 'tank', modes: ['me', 'bot'], toon: 'Big' }, { rank: 2, roleId: 'pillar-mage', modes: ['bot'] }] },
  ]);
  assert.equal(r.bench.length, 0);
  const tank = r.slots.find((x) => x.roleId === 'tank');
  const bro = r.slots.find((x) => x.roleId === 'pillar-mage');
  assert.equal(bro.player, 'B');
  assert.equal(bro.bot, 'Brotheb');
  assert.equal(tank.player, 'A');
  assert.equal(tank.bot, 'Tankbot');
});

test('proxy bots only go to players who ticked "I can use proxy"', () => {
  const botRoles = [{ id: 'ranger', name: 'Ranger', min: 3, modes: ['me', 'bot'], bots: ['Dareya', 'Gluwen (proxy)', 'Relbro (proxy)'] }];
  const s = (player, proxy) => ({ player, proxy, roles: [{ rank: 1, roleId: 'ranger', modes: ['bot'] }] });
  const r = assign(botRoles, [], [s('NoProxy1', false), s('NoProxy2', false), s('Proxy1', true), s('Proxy2', true)]);
  const placed = Object.fromEntries(r.slots.filter((x) => x.player).map((x) => [x.player, x]));
  // Only one normal bot: one non-proxy player gets Dareya, the other waits; proxy players get the proxy bots.
  assert.equal(Object.keys(placed).length, 3);
  assert.equal(r.bench.length, 1);
  assert.match(r.bench[0], /^NoProxy/);
  assert.equal(placed.Proxy1.botProxy, true);
  assert.equal(placed.Proxy2.botProxy, true);
  assert.deepEqual([placed.Proxy1.bot, placed.Proxy2.bot].sort(), ['Gluwen', 'Relbro']);
  const np = r.slots.find((x) => x.player?.startsWith('NoProxy'));
  assert.equal(np.bot, 'Dareya');
});

test('a mode the role no longer allows is ignored', () => {
  const monk = [{ id: 'monk', name: 'DA Monk', min: 1, modes: ['me'] }];
  const r = assign(monk, [], [{ player: 'A', roles: [{ rank: 1, roleId: 'monk', modes: ['bot'] }] }]);
  assert.deepEqual(r.bench, ['A']);
});

test('Pillar Mage hands out Brotheb to the 1st slot and Policoth to the 2nd', () => {
  const pillar = [{ id: 'pillar-mage', name: 'Pillar Mage', min: 2, modes: ['bot'], bots: ['Brotheb', 'Policoth'] }];
  const s = (player) => ({ player, roles: [{ rank: 1, roleId: 'pillar-mage', modes: ['bot'] }] });
  const one = assign(pillar, [{ tier: 'critical', roleId: 'pillar-mage', target: 1 }], [s('A')]);
  assert.equal(one.slots.find((x) => x.n === 1).bot, 'Brotheb');
  const three = assign(pillar, [], [s('A'), s('B'), s('C')]);
  assert.deepEqual(three.slots.map((x) => x.bot), ['Brotheb', 'Policoth']);
  assert.deepEqual(three.bench, ['C']);
});
