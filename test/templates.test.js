// Runs the real Worker and migrations against an in-memory SQLite standing in for D1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import worker from '../src/worker.js';

// Workers-only helper the admin check uses.
crypto.subtle.timingSafeEqual ??= (a, b) =>
  createHash('sha256').update(new Uint8Array(a)).digest('hex') === createHash('sha256').update(new Uint8Array(b)).digest('hex');

function setup() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const prepare = (sql, args = []) => ({
    bind: (...a) => prepare(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => ({ meta: { changes: db.prepare(sql).run(...args).changes } }),
  });
  const env = { ADMIN_PASSWORD: 'pw', DB: { prepare, batch: async (list) => { for (const s of list) await s.run(); } } };
  return async (method, path, body, password = 'pw') => {
    const res = await worker.fetch(new Request('http://x/api/admin' + path, {
      method, headers: { 'X-Admin-Password': password }, body: body && JSON.stringify(body),
    }), env);
    return { status: res.status, body: await res.json() };
  };
}

const state = async (call) => (await call('GET', '/state')).body;
const small = [{ tier: 'critical', roleId: 'tank', target: 1 }, { tier: 'extra', roleId: 'dps', target: null }];

test('the migrations save the starting order as a starred Default template, with both pillars critical', async () => {
  const s = await state(setup());
  assert.deepEqual(s.templates.map((t) => [t.name, t.starred, t.active]), [['Default', true, true]]);
  assert.deepEqual(s.templates[0].steps[0], { tier: 'critical', roleId: 'pillar-mage', target: 2 });
  assert.deepEqual(s.templates[0].steps, s.steps);
});

test('the same order or the same name cannot be saved twice', async () => {
  const call = setup();
  const { steps } = await state(call);
  const copy = await call('POST', '/templates', { name: 'Copy', steps });
  assert.equal(copy.status, 409);
  assert.match(copy.body.error, /"Default"/);
  assert.equal((await call('POST', '/templates', { name: 'default', steps: small })).status, 409);
  assert.equal((await call('POST', '/templates', { name: 'Small', steps: small })).status, 200);
  // Listing extra steps before critical ones is still the same order.
  assert.equal((await call('POST', '/templates', { name: 'Small 2', steps: [...small].reverse() })).status, 409);
  // Editing one template into a copy of another is refused too.
  const id = (await state(call)).templates[1].id;
  assert.equal((await call('PUT', `/templates/${id}`, { steps })).status, 409);
});

test('using a template replaces the live order and skips removed roles', async () => {
  const call = setup();
  const { body: { id } } = await call('POST', '/templates', { name: 'Small', steps: small });
  assert.deepEqual((await call('POST', `/templates/${id}/use`)).body, { skipped: 0 });
  let s = await state(call);
  assert.deepEqual(s.steps, small);
  assert.deepEqual(s.templates.map((t) => t.active), [false, true]);
  assert.equal(s.assignment.slots[0].roleId, 'tank');

  await call('PUT', '/roles', { roles: s.roles.filter((r) => r.id !== 'dps') });
  assert.deepEqual((await call('POST', `/templates/${id}/use`)).body, { skipped: 1 });
  s = await state(call);
  assert.deepEqual(s.steps, small.slice(0, 1));
  assert.equal(s.templates[1].active, true);
});

test('rename, star, reorder and delete', async () => {
  const call = setup();
  const { body: { id } } = await call('POST', '/templates', { name: 'Small', steps: small });
  const first = (await state(call)).templates[0].id;
  await call('PUT', `/templates/${id}`, { name: 'Tiny' });
  await call('PUT', `/templates/${id}`, { starred: true });
  await call('PUT', '/templates/order', { ids: [id, first] });
  assert.deepEqual((await state(call)).templates.map((t) => [t.name, t.starred]), [['Tiny', true], ['Default', true]]);
  assert.equal((await call('PUT', `/templates/${id}`, { name: 'DEFAULT' })).status, 409);
  await call('DELETE', `/templates/${id}`);
  assert.deepEqual((await state(call)).templates.map((t) => t.name), ['Default']);
  assert.equal((await call('DELETE', `/templates/${id}`)).status, 404);
});

test('templates need the admin password', async () => {
  assert.equal((await setup()('POST', '/templates', { name: 'X', steps: small }, 'nope')).status, 401);
});
