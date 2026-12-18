// Vulak Role Generator API. Static pages in /public are served by Workers Assets;
// only /api/* reaches this code.

import { assign, needs } from './assign.js';
import { GROUPS } from './groups.js';
import { stepsKey, usableSteps } from './templates.js';

const MODES = ['me', 'bot'];
const TIERS = ['critical', 'extra'];
const MAX_NAME = 40;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    try {
      return await route(request, env, url, path);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong' }, 500);
    }
  },
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

const playerKey = (name) => String(name).trim().toLowerCase();

const slug = (s) =>
  String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'role';

async function getRoles(env) {
  const { results } = await env.DB.prepare('SELECT id, name, min, modes, bots FROM roles ORDER BY sort, name').all();
  return results.map((r) => ({
    ...r,
    modes: r.modes.split(',').filter(Boolean),
    bots: (r.bots || '').split('\n').map((b) => b.trim()).filter(Boolean),
  }));
}

async function getSteps(env) {
  const { results } = await env.DB.prepare('SELECT tier, role_id, target FROM priority_steps ORDER BY tier = \'extra\', sort').all();
  return results.map((r) => ({ tier: r.tier, roleId: r.role_id, target: r.target }));
}

async function getSubmissions(env) {
  const { results } = await env.DB.prepare('SELECT * FROM submissions ORDER BY submitted_at').all();
  return results.map(rowToSubmission);
}

async function getTemplates(env) {
  const { results } = await env.DB.prepare('SELECT * FROM priority_templates ORDER BY sort, id').all();
  return results.map((r) => ({ id: r.id, name: r.name, starred: !!r.starred, steps: JSON.parse(r.steps) }));
}

// Statements that replace the live priority order, to run in one batch.
function replaceSteps(env, steps) {
  return [
    env.DB.prepare('DELETE FROM priority_steps'),
    ...steps.map((st, i) =>
      env.DB.prepare('INSERT INTO priority_steps (sort, tier, role_id, target) VALUES (?, ?, ?, ?)').bind(
        i + 1, st.tier, st.roleId, st.target
      )
    ),
  ];
}

async function currentAssignment(env) {
  const [roles, steps, submissions] = await Promise.all([getRoles(env), getSteps(env), getSubmissions(env)]);
  return { roles, steps, submissions, assignment: assign(roles, steps, submissions) };
}

// What the sheet page shows, and what a stamp saves.
async function currentSheet(env) {
  const { roles, assignment } = await currentAssignment(env);
  const slots = assignment.slots.map(({ roleId, n, tier, unlimited, player, mode, toon, bot, botProxy }) =>
    ({ roleId, n, tier, unlimited, player, mode, toon, bot, botProxy }));
  return {
    roles: roles.map(({ id, name, min }) => ({ id, name, min })),
    slots,
    groups: GROUPS,
    bench: assignment.bench,
    summary: assignment.summary,
    generatedAt: new Date().toISOString(),
  };
}

// Validate the admin's priority list.
function cleanSteps(steps, roles) {
  if (!Array.isArray(steps)) throw new HttpError(400, 'steps must be a list');
  const ids = new Set(roles.map((r) => r.id));
  return steps.map((st) => {
    if (!TIERS.includes(st?.tier)) throw new HttpError(400, `Unknown tier: ${st?.tier}`);
    if (!ids.has(st.roleId)) throw new HttpError(400, `Unknown role: ${st.roleId}`);
    const blank = st.target === null || st.target === undefined || st.target === '';
    const target = blank ? null : parseInt(st.target, 10);
    if (!blank && !(target >= 1 && target <= 999)) throw new HttpError(400, '"Up to" must be a number from 1 to 999, or blank for no limit');
    return { tier: st.tier, roleId: st.roleId, target };
  });
}

// Validate a template's name and steps. `id` is the template being changed, if any.
function cleanTemplate({ name, steps }, templates, roles, id = null) {
  const others = templates.filter((t) => t.id !== id);
  const out = {};
  if (name !== undefined) {
    out.name = String(name).trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!out.name) throw new HttpError(400, 'Give the template a name');
    const taken = others.find((t) => t.name.toLowerCase() === out.name.toLowerCase());
    if (taken) throw new HttpError(409, `There is already a template called "${taken.name}"`);
  }
  if (steps !== undefined) {
    out.steps = stepsKey(cleanSteps(steps, roles));
    if (out.steps === '[]') throw new HttpError(400, 'Add at least one step');
    const same = others.find((t) => stepsKey(t.steps) === out.steps);
    if (same) throw new HttpError(409, `This is the same order as the template "${same.name}"`);
  }
  return out;
}

async function templateRoute(request, env, method, rest) {
  const [roles, templates] = await Promise.all([getRoles(env), getTemplates(env)]);

  if (method === 'POST' && rest === '') {
    const body = await readJson(request);
    const t = cleanTemplate({ name: body?.name ?? '', steps: body?.steps ?? [] }, templates, roles);
    const row = await env.DB.prepare(
      `INSERT INTO priority_templates (name, steps, sort)
       VALUES (?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM priority_templates)) RETURNING id`
    ).bind(t.name, t.steps).first();
    return json({ id: row.id });
  }

  if (method === 'PUT' && rest === '/order') {
    const ids = (await readJson(request))?.ids;
    if (!Array.isArray(ids)) throw new HttpError(400, 'ids must be a list');
    // Templates missing from the list (added meanwhile by another admin) go last.
    const at = (t) => (ids.includes(t.id) ? ids.indexOf(t.id) : ids.length);
    const sorted = [...templates].sort((a, b) => at(a) - at(b));
    if (sorted.length) {
      await env.DB.batch(sorted.map((t, i) =>
        env.DB.prepare('UPDATE priority_templates SET sort = ? WHERE id = ?').bind(i + 1, t.id)));
    }
    return json({ ok: true });
  }

  const m = rest.match(/^\/(\d+)(\/use)?$/);
  if (!m) throw new HttpError(404, 'Not found');
  const template = templates.find((t) => t.id === Number(m[1]));
  if (!template) throw new HttpError(404, 'That template no longer exists');

  if (method === 'POST' && m[2]) {
    const steps = usableSteps(template.steps, roles);
    if (!steps.length) throw new HttpError(400, 'None of the roles in this template exist any more');
    await env.DB.batch(replaceSteps(env, steps));
    return json({ skipped: template.steps.length - steps.length });
  }

  if (method === 'PUT' && !m[2]) {
    const body = await readJson(request);
    const t = cleanTemplate({ name: body?.name, steps: body?.steps }, templates, roles, template.id);
    await env.DB.prepare('UPDATE priority_templates SET name = ?, steps = ?, starred = ? WHERE id = ?').bind(
      t.name ?? template.name,
      t.steps ?? stepsKey(template.steps),
      (typeof body?.starred === 'boolean' ? body.starred : template.starred) ? 1 : 0,
      template.id
    ).run();
    return json({ ok: true });
  }

  if (method === 'DELETE' && !m[2]) {
    await env.DB.prepare('DELETE FROM priority_templates WHERE id = ?').bind(template.id).run();
    return json({ removed: template.id });
  }

  throw new HttpError(404, 'Not found');
}

function rowToSubmission(row) {
  return {
    player: row.player,
    proxy: !!row.proxy,
    roles: JSON.parse(row.roles),
    submittedAt: row.submitted_at,
    updatedAt: row.updated_at,
  };
}

async function isAdmin(request, env) {
  const want = env.ADMIN_PASSWORD;
  if (!want) throw new HttpError(500, 'ADMIN_PASSWORD is not configured on the server');
  const given = request.headers.get('X-Admin-Password') || '';
  // Compare digests so the check takes the same time whatever was typed.
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(given)),
    crypto.subtle.digest('SHA-256', enc.encode(want)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

// Validate a player's ranked list against the current roles.
function cleanChoices(choices, roles) {
  if (!Array.isArray(choices)) throw new HttpError(400, 'roles must be a list');
  if (!choices.length) throw new HttpError(400, 'Pick at least one role');
  const byId = new Map(roles.map((r) => [r.id, r]));
  const seen = new Set();
  return choices.map((c, i) => {
    const role = byId.get(c?.roleId);
    if (!role) throw new HttpError(400, `Unknown role: ${c?.roleId}. Reload the page to get the latest roles.`);
    if (seen.has(role.id)) throw new HttpError(400, `${role.name} is listed twice`);
    seen.add(role.id);
    // modes: which ways the player can fill this role: ["me"], ["bot"] or ["me", "bot"] (either).
    const modes = MODES.filter((m) => Array.isArray(c.modes) && c.modes.includes(m));
    if (!modes.length) throw new HttpError(400, `Tick Me or Bot for ${role.name}`);
    const bad = modes.find((m) => !role.modes.includes(m));
    if (bad) throw new HttpError(400, `${role.name} can't be played as ${bad === 'me' ? 'your own character' : 'a bot'}`);
    const choice = { rank: i + 1, roleId: role.id, role: role.name, modes };
    if (modes.includes('me')) {
      const toon = String(c.toon || '').trim().replace(/\s+/g, ' ').slice(0, MAX_NAME);
      if (!toon) throw new HttpError(400, `Enter your toon name for ${role.name}`);
      choice.toon = toon;
    }
    return choice;
  });
}

// Validate the admin's full role list.
function cleanRoles(roles) {
  if (!Array.isArray(roles) || !roles.length) throw new HttpError(400, 'Need at least one role');
  const ids = new Set();
  return roles.map((r, i) => {
    const name = String(r?.name || '').trim().slice(0, 60);
    if (!name) throw new HttpError(400, 'Every role needs a name');
    let id = r.id ? String(r.id) : slug(name);
    while (ids.has(id)) id += '-2';
    ids.add(id);
    const min = Math.max(0, Math.min(999, parseInt(r.min, 10) || 0));
    const modes = MODES.filter((m) => Array.isArray(r.modes) && r.modes.includes(m));
    if (!modes.length) throw new HttpError(400, `${name} must allow Me, Bot or both`);
    const bots = modes.includes('bot') && Array.isArray(r.bots)
      ? [...new Set(r.bots.map((b) => String(b).trim().slice(0, MAX_NAME)).filter(Boolean))].slice(0, 100)
      : [];
    return { id, name, min, modes, bots, sort: i + 1 };
  });
}

async function route(request, env, url, path) {
  const method = request.method;

  // ---------- player API ----------
  if (method === 'GET' && path === '/api/roles') {
    // Players see how many bots a role has, not the list.
    const roles = (await getRoles(env)).map(({ bots, ...r }) => ({ ...r, botCount: bots.length || null }));
    return json({ roles });
  }

  if (method === 'GET' && path === '/api/sheet') {
    return json(await currentSheet(env));
  }

  // ---------- sheet history ----------
  if (method === 'GET' && path === '/api/stamps') {
    const { results } = await env.DB.prepare('SELECT id, stamped_at, players FROM sheet_stamps ORDER BY id DESC').all();
    const now = Date.now();
    // Age comes from the server so a wrong clock on someone's PC doesn't matter.
    return json({
      stamps: results.map((r) => ({
        id: r.id, stampedAt: r.stamped_at, players: r.players,
        ageSeconds: Math.max(0, Math.floor((now - Date.parse(r.stamped_at)) / 1000)),
      })),
    });
  }

  const stampId = path.match(/^\/api\/stamps\/(\d+)$/)?.[1];
  if (method === 'GET' && stampId) {
    const row = await env.DB.prepare('SELECT * FROM sheet_stamps WHERE id = ?').bind(Number(stampId)).first();
    if (!row) throw new HttpError(404, 'That stamped sheet does not exist');
    return json({ id: row.id, stampedAt: row.stamped_at, sheet: JSON.parse(row.sheet) });
  }

  if (method === 'POST' && path === '/api/stamps') {
    // lastId: the newest stamp the player was warned about (0 = none).
    const lastId = (await readJson(request))?.lastId;
    if (!Number.isInteger(lastId)) throw new HttpError(400, 'lastId must be a number');
    const sheet = await currentSheet(env);
    const players = sheet.slots.filter((s) => s.player).length;
    if (!players) throw new HttpError(400, 'Nobody is on the sheet yet');
    // One statement, so two people pressing the button together can't both get through.
    const row = await env.DB.prepare(
      `INSERT INTO sheet_stamps (stamped_at, players, sheet)
       SELECT ?1, ?2, ?3 WHERE (SELECT COALESCE(MAX(id), 0) FROM sheet_stamps) <= ?4
       RETURNING id`
    ).bind(sheet.generatedAt, players, JSON.stringify(sheet), lastId).first();
    if (!row) throw new HttpError(409, 'Someone else just stamped the sheet.');
    return json({ id: row.id });
  }

  if (method === 'DELETE' && path === '/api/submission') {
    // Players can withdraw themselves; same trust model as submitting by name.
    const key = playerKey(url.searchParams.get('player') || '');
    if (!key) throw new HttpError(400, 'Enter your name');
    const res = await env.DB.prepare('DELETE FROM submissions WHERE player_key = ?').bind(key).run();
    if (!res.meta.changes) throw new HttpError(404, 'No signup found under that name');
    return json({ removed: true });
  }

  if (method === 'GET' && path === '/api/needs') {
    const { assignment } = await currentAssignment(env);
    return json(needs(assignment));
  }

  if (method === 'GET' && path === '/api/submission') {
    const key = playerKey(url.searchParams.get('player') || '');
    const row = key && (await env.DB.prepare('SELECT * FROM submissions WHERE player_key = ?').bind(key).first());
    return json({ submission: row ? rowToSubmission(row) : null });
  }

  if (method === 'POST' && path === '/api/submit') {
    const body = await readJson(request);
    const player = String(body.player || '').trim().replace(/\s+/g, ' ').slice(0, MAX_NAME);
    if (!player) throw new HttpError(400, 'Enter your name');
    const roles = cleanChoices(body.roles, await getRoles(env));
    const now = new Date().toISOString();
    const row = await env.DB.prepare(
      `INSERT INTO submissions (player_key, player, roles, proxy, submitted_at, updated_at)
       VALUES (?1, ?2, ?3, ?5, ?4, ?4)
       ON CONFLICT(player_key) DO UPDATE SET player = ?2, roles = ?3, proxy = ?5, updated_at = ?4
       RETURNING *`
    )
      .bind(playerKey(player), player, JSON.stringify(roles), now, body.proxy ? 1 : 0)
      .first();
    return json({ submission: rowToSubmission(row) });
  }

  // ---------- admin API ----------
  if (path.startsWith('/api/admin')) {
    if (!(await isAdmin(request, env))) throw new HttpError(401, 'Wrong admin password');

    if (method === 'GET' && path === '/api/admin/state') {
      const [current, templates] = await Promise.all([currentAssignment(env), getTemplates(env)]);
      // `active` marks the template that matches the live priority order.
      const live = stepsKey(current.steps);
      return json({
        ...current,
        templates: templates.map((t) => ({ ...t, active: stepsKey(usableSteps(t.steps, current.roles)) === live })),
      });
    }

    if (method === 'PUT' && path === '/api/admin/priorities') {
      const steps = cleanSteps((await readJson(request)).steps, await getRoles(env));
      await env.DB.batch(replaceSteps(env, steps));
      return json({ steps: await getSteps(env) });
    }

    if (path === '/api/admin/templates' || path.startsWith('/api/admin/templates/')) {
      return await templateRoute(request, env, method, path.slice('/api/admin/templates'.length));
    }

    if (method === 'PUT' && path === '/api/admin/roles') {
      const roles = cleanRoles((await readJson(request)).roles);
      // Replace the whole list in one transaction. Submissions keep role ids, so a
      // removed role simply stops counting; a renamed role keeps its id.
      await env.DB.batch([
        env.DB.prepare('DELETE FROM roles'),
        ...roles.map((r) =>
          env.DB.prepare('INSERT INTO roles (id, name, min, modes, bots, sort) VALUES (?, ?, ?, ?, ?, ?)').bind(
            r.id, r.name, r.min, r.modes.join(','), r.bots.join('\n'), r.sort
          )
        ),
      ]);
      return json({ roles: await getRoles(env) });
    }

    const deleteId = path.match(/^\/api\/admin\/stamps\/(\d+)$/)?.[1];
    if (method === 'DELETE' && deleteId) {
      const res = await env.DB.prepare('DELETE FROM sheet_stamps WHERE id = ?').bind(Number(deleteId)).run();
      if (!res.meta.changes) throw new HttpError(404, 'That stamped sheet does not exist');
      return json({ removed: Number(deleteId) });
    }

    if (method === 'DELETE' && path === '/api/admin/submissions') {
      const res = await env.DB.prepare('DELETE FROM submissions').run();
      return json({ cleared: res.meta.changes });
    }

    const m = path.match(/^\/api\/admin\/submissions\/(.+)$/);
    if (method === 'DELETE' && m) {
      const key = playerKey(decodeURIComponent(m[1]));
      const res = await env.DB.prepare('DELETE FROM submissions WHERE player_key = ?').bind(key).run();
      if (!res.meta.changes) throw new HttpError(404, 'No submission for that player');
      return json({ removed: key });
    }
  }

  throw new HttpError(404, 'Not found');
}
