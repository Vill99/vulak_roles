// Vulak Role Generator API. Static pages in /public are served by Workers Assets;
// only /api/* reaches this code.

const MODES = ['me', 'bot'];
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
  const { results } = await env.DB.prepare('SELECT id, name, min, modes FROM roles ORDER BY sort, name').all();
  return results.map((r) => ({ ...r, modes: r.modes.split(',').filter(Boolean) }));
}

function rowToSubmission(row) {
  return {
    player: row.player,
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
    return { rank: i + 1, roleId: role.id, role: role.name, modes };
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
    return { id, name, min, modes, sort: i + 1 };
  });
}

async function route(request, env, url, path) {
  const method = request.method;

  // ---------- player API ----------
  if (method === 'GET' && path === '/api/roles') {
    return json({ roles: await getRoles(env) });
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
      `INSERT INTO submissions (player_key, player, roles, submitted_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?4)
       ON CONFLICT(player_key) DO UPDATE SET player = ?2, roles = ?3, updated_at = ?4
       RETURNING *`
    )
      .bind(playerKey(player), player, JSON.stringify(roles), now)
      .first();
    return json({ submission: rowToSubmission(row) });
  }

  // ---------- admin API ----------
  if (path.startsWith('/api/admin')) {
    if (!(await isAdmin(request, env))) throw new HttpError(401, 'Wrong admin password');

    if (method === 'GET' && path === '/api/admin/state') {
      const [roles, subs] = await Promise.all([
        getRoles(env),
        env.DB.prepare('SELECT * FROM submissions ORDER BY submitted_at').all(),
      ]);
      return json({ roles, submissions: subs.results.map(rowToSubmission) });
    }

    if (method === 'PUT' && path === '/api/admin/roles') {
      const roles = cleanRoles((await readJson(request)).roles);
      // Replace the whole list in one transaction. Submissions keep role ids, so a
      // removed role simply stops counting; a renamed role keeps its id.
      await env.DB.batch([
        env.DB.prepare('DELETE FROM roles'),
        ...roles.map((r) =>
          env.DB.prepare('INSERT INTO roles (id, name, min, modes, sort) VALUES (?, ?, ?, ?, ?)').bind(
            r.id, r.name, r.min, r.modes.join(','), r.sort
          )
        ),
      ]);
      return json({ roles: await getRoles(env) });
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
