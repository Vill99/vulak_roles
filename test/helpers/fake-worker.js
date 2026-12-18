// Runs the real Worker and migrations against an in-memory SQLite standing in for D1.
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import worker from '../../src/worker.js';

// Workers-only helper the admin check uses.
crypto.subtle.timingSafeEqual ??= (a, b) =>
  createHash('sha256').update(new Uint8Array(a)).digest('hex') === createHash('sha256').update(new Uint8Array(b)).digest('hex');

// Returns call(method, path, body, password) -> {status, body}. `path` starts after /api.
export function setup() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../../migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const prepare = (sql, args = []) => ({
    bind: (...a) => prepare(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => ({ meta: { changes: db.prepare(sql).run(...args).changes } }),
  });
  const env = { ADMIN_PASSWORD: 'pw', DB: { prepare, batch: async (list) => { for (const s of list) await s.run(); } } };
  return async (method, path, body, password = 'pw') => {
    const res = await worker.fetch(new Request('http://x/api' + path, {
      method, headers: { 'X-Admin-Password': password }, body: body && JSON.stringify(body),
    }), env);
    return { status: res.status, body: await res.json() };
  };
}
