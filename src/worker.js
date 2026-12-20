// Vulak Role Generator API. Static pages in /public are served by Workers Assets;
// only /api/* reaches this code.

import { assign, needs } from './assign.js';
import { layoutKey, sheetGroups, usableLayout } from './groups.js';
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

// The two kinds of template. `field` is both the column and the name used in the API.
//   clean   validate what an admin sent and return it as its one fixed string
//   usable  drop anything belonging to roles that no longer exist
//   size    how many steps or places it has
//   unique  whether two templates may hold the same thing
//
// A priority template is the priority order: the one in use is the live order. Each one can
// have a group template of the same name, which goes on the sheet along with it.
const PRIORITY_TEMPLATES = {
  table: 'priority_templates', field: 'steps', noun: 'order', unique: true,
  clean: (steps, roles) => stepsKey(cleanSteps(steps, roles)),
  key: stepsKey, usable: usableSteps, size: (steps) => steps.length,
};
const GROUP_TEMPLATES = {
  table: 'group_templates', field: 'layout', noun: 'layout', unique: false,
  clean: (layout, roles) => layoutKey(cleanLayout(layout, roles)),
  key: layoutKey, usable: usableLayout, size: (layout) => layout.reduce((n, g) => n + g.places.length, 0),
};

async function getTemplates(env, kind) {
  const { results } = await env.DB.prepare(`SELECT * FROM ${kind.table} ORDER BY sort, id`).all();
  return results.map((r) => ({ id: r.id, name: r.name, starred: !!r.starred, [kind.field]: JSON.parse(r[kind.field]) }));
}

// Priority templates for the admin page. `active` marks the one that matches the live order.
async function priorityTemplates(env, roles, steps) {
  const liveKey = stepsKey(steps);
  return (await getTemplates(env, PRIORITY_TEMPLATES)).map((t) => ({ ...t, active: stepsKey(usableSteps(t.steps, roles)) === liveKey }));
}

// The priority template in use, or undefined when the live order matches none of them.
async function activeTemplate(env, roles, steps) {
  return (await priorityTemplates(env, roles, steps)).find((t) => t.active);
}

// Group templates for the admin page. `active` marks the one named after the priority template in use.
async function groupTemplates(env, active) {
  const name = active?.name.toLowerCase();
  return (await getTemplates(env, GROUP_TEMPLATES)).map((t) => ({ ...t, active: t.name.toLowerCase() === name }));
}

// Statements that save `layout` as the group template called `name`, adding it if there is none.
function saveGroupTemplate(env, name, layout) {
  return env.DB.prepare(
    `INSERT INTO group_templates (name, layout, sort)
     VALUES (?1, ?2, (SELECT COALESCE(MAX(sort), 0) + 1 FROM group_templates))
     ON CONFLICT(name) DO UPDATE SET layout = ?2`
  ).bind(name, layoutKey(layout));
}

async function getGroups(env, roles) {
  const row = await env.DB.prepare('SELECT layout FROM live_groups WHERE id = 1').first();
  return usableLayout(row ? JSON.parse(row.layout) : [], roles);
}

function replaceGroups(env, layout) {
  return env.DB.prepare('INSERT INTO live_groups (id, layout) VALUES (1, ?1) ON CONFLICT(id) DO UPDATE SET layout = ?1').bind(layoutKey(layout));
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
    groups: sheetGroups(await getGroups(env, roles)),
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

// Validate the admin's raid groups. No groups at all is fine: everyone is then "not in a group".
function cleanLayout(groups, roles) {
  if (!Array.isArray(groups)) throw new HttpError(400, 'groups must be a list');
  if (groups.length > 20) throw new HttpError(400, 'That is too many groups');
  const byId = new Map(roles.map((r) => [r.id, r]));
  const groupOf = new Map(); // "roleId#n" -> index of the group it is in
  const place = (p) => {
    if (!byId.has(p?.roleId)) throw new HttpError(400, `Unknown role: ${p?.roleId}`);
    if (!(Number.isInteger(p.n) && p.n >= 1 && p.n <= 999)) throw new HttpError(400, 'Position numbers go from 1 to 999');
    return { roleId: p.roleId, n: p.n };
  };
  const out = groups.map((g, i) => {
    if (!Array.isArray(g?.places)) throw new HttpError(400, 'Every group needs a list of places');
    const places = g.places.map((p) => {
      const clean = place(p);
      const key = `${clean.roleId}#${clean.n}`;
      if (groupOf.has(key)) throw new HttpError(400, `${byId.get(clean.roleId).name} #${clean.n} is in the groups twice`);
      groupOf.set(key, i);
      const tag = String(p.tag || '').trim().replace(/\s+/g, ' ').slice(0, 30);
      if (tag) clean.tag = tag;
      if (p.coth === 'no') clean.coth = 'no';
      return clean;
    });
    return { start: g.start ? place(g.start) : null, places };
  });
  out.forEach((g, i) => {
    if (!g.start) return;
    const at = groupOf.get(`${g.start.roleId}#${g.start.n}`);
    if (at === undefined || at === i) throw new HttpError(400, `Group ${i + 1} begins with someone who isn't in another group. Change "Begins once" for that group.`);
  });
  return out;
}

// Validate a template's name and contents. `id` is the template being changed, if any.
function cleanTemplate(kind, { name, content }, templates, roles, id = null) {
  const others = templates.filter((t) => t.id !== id);
  const out = {};
  if (name !== undefined) {
    out.name = String(name).trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!out.name) throw new HttpError(400, 'Give the template a name');
    const taken = others.find((t) => t.name.toLowerCase() === out.name.toLowerCase());
    if (taken) throw new HttpError(409, `There is already a template called "${taken.name}"`);
  }
  if (content !== undefined) {
    out.content = kind.clean(content, roles);
    if (kind.unique && out.content === '[]') throw new HttpError(400, 'Add at least one step');
    const same = kind.unique && others.find((t) => kind.key(t[kind.field]) === out.content);
    if (same) throw new HttpError(409, `This is the same ${kind.noun} as the template "${same.name}"`);
  }
  return out;
}

async function templateRoute(kind, request, env, method, rest) {
  const { table, field } = kind;
  const [roles, templates] = await Promise.all([getRoles(env), getTemplates(env, kind)]);

  if (method === 'POST' && rest === '') {
    const body = await readJson(request);
    const t = cleanTemplate(kind, { name: body?.name ?? '', content: body?.[field] ?? [] }, templates, roles);
    const row = await env.DB.prepare(
      `INSERT INTO ${table} (name, ${field}, sort)
       VALUES (?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM ${table})) RETURNING id`
    ).bind(t.name, t.content).first();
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
        env.DB.prepare(`UPDATE ${table} SET sort = ? WHERE id = ?`).bind(i + 1, t.id)));
    }
    return json({ ok: true });
  }

  const m = rest.match(/^\/(\d+)(\/use)?$/);
  if (!m) throw new HttpError(404, 'Not found');
  const template = templates.find((t) => t.id === Number(m[1]));
  if (!template) throw new HttpError(404, 'That template no longer exists');

  // Using a priority template makes it the live order and puts its group template on the sheet.
  // Without one, nobody is in a group until the groups are built and saved.
  if (method === 'POST' && m[2] && kind === PRIORITY_TEMPLATES) {
    const steps = usableSteps(template.steps, roles);
    if (!steps.length) throw new HttpError(400, 'None of the roles in this template exist any more');
    const groups = (await getTemplates(env, GROUP_TEMPLATES)).find((g) => g.name.toLowerCase() === template.name.toLowerCase());
    await env.DB.batch([...replaceSteps(env, steps), replaceGroups(env, groups ? usableLayout(groups.layout, roles) : [])]);
    return json({ skipped: template.steps.length - steps.length, groups: groups ? groups.name : null });
  }

  if (method === 'PUT' && !m[2]) {
    const body = await readJson(request);
    const t = cleanTemplate(kind, { name: body?.name, content: body?.[field] }, templates, roles, template.id);
    const name = t.name ?? template.name;
    const content = t.content ?? kind.key(template[field]);
    const batch = [env.DB.prepare(`UPDATE ${table} SET name = ?, ${field} = ?, starred = ? WHERE id = ?`).bind(
      name, content,
      (typeof body?.starred === 'boolean' ? body.starred : template.starred) ? 1 : 0,
      template.id
    )];
    if (kind === PRIORITY_TEMPLATES) {
      // The template in use is the live order, so changing it changes the live order too.
      if (t.content && template.id === (await activeTemplate(env, roles, await getSteps(env)))?.id) {
        batch.push(...replaceSteps(env, usableSteps(JSON.parse(content), roles)));
      }
      // Its group template keeps the same name, unless another one already has it.
      if (name.toLowerCase() !== template.name.toLowerCase()) {
        batch.push(env.DB.prepare(
          `UPDATE group_templates SET name = ?1 WHERE name = ?2
           AND NOT EXISTS (SELECT 1 FROM group_templates WHERE name = ?1)`
        ).bind(name, template.name));
      }
    }
    await env.DB.batch(batch);
    return json({ ok: true });
  }

  if (method === 'DELETE' && !m[2]) {
    await env.DB.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(template.id).run();
    return json({ removed: template.id });
  }

  throw new HttpError(404, 'Not found');
}

function rowToSubmission(row) {
  return {
    player: row.player,
    proxy: !!row.proxy,
    roles: JSON.parse(row.roles),
    botNames: JSON.parse(row.bot_names || '{}'),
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

// Validate the admin's full role list. Minimums are set on their own (see /api/admin/minimums),
// so existing roles keep theirs and new ones start at 0.
function cleanRoles(roles, existing) {
  const minOf = new Map(existing.map((r) => [r.id, r.min]));
  if (!Array.isArray(roles) || !roles.length) throw new HttpError(400, 'Need at least one role');
  const ids = new Set();
  const out = roles.map((r, i) => {
    const name = String(r?.name || '').trim().slice(0, 60);
    if (!name) throw new HttpError(400, 'Every role needs a name');
    let id = r.id ? String(r.id) : slug(name);
    while (ids.has(id)) id += '-2';
    ids.add(id);
    const min = minOf.get(id) ?? 0;
    const modes = MODES.filter((m) => Array.isArray(r.modes) && r.modes.includes(m));
    if (!modes.length) throw new HttpError(400, `${name} must allow Me, Bot or both`);
    const bots = modes.includes('bot') && Array.isArray(r.bots)
      ? [...new Set(r.bots.map((b) => String(b).trim().slice(0, MAX_NAME)).filter(Boolean))].slice(0, 100)
      : [];
    return { id, name, min, modes, bots, sort: i + 1 };
  });
  // Two roles can't hand out the same bot, or two players could be told to play it.
  const owner = new Map();
  for (const r of out) {
    for (const b of r.bots) {
      const name = b.replace(/\s*\(proxy\)\s*$/i, '').toLowerCase();
      if (owner.has(name)) throw new HttpError(400, `${b} is listed under both ${owner.get(name)} and ${r.name}. A bot can only be in one role.`);
      owner.set(name, r.name);
    }
  }
  return out;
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
      const current = await currentAssignment(env);
      const [groups, templates] = await Promise.all([
        getGroups(env, current.roles),
        priorityTemplates(env, current.roles, current.steps),
      ]);
      return json({ ...current, groups, templates, groupTemplates: await groupTemplates(env, templates.find((t) => t.active)) });
    }

    // Saves the groups to the sheet, and as the group template of the priority template in use.
    if (method === 'PUT' && path === '/api/admin/groups') {
      const { roles, steps } = await currentAssignment(env);
      const groups = cleanLayout((await readJson(request))?.groups, roles);
      const active = await activeTemplate(env, roles, steps);
      await env.DB.batch([replaceGroups(env, groups), ...(active ? [saveGroupTemplate(env, active.name, groups)] : [])]);
      return json({ groups, template: active?.name ?? null });
    }

    if (method === 'PUT' && path === '/api/admin/minimums') {
      const mins = (await readJson(request))?.mins;
      if (!mins || typeof mins !== 'object') throw new HttpError(400, 'mins must be {roleId: number}');
      const ids = new Set((await getRoles(env)).map((r) => r.id));
      const list = Object.entries(mins).map(([id, v]) => {
        if (!ids.has(id)) throw new HttpError(400, `Unknown role: ${id}`);
        const min = v === '' || v === null ? 0 : parseInt(v, 10);
        if (!(min >= 0 && min <= 999)) throw new HttpError(400, 'Minimums go from 0 to 999');
        return env.DB.prepare('UPDATE roles SET min = ? WHERE id = ?').bind(min, id);
      });
      if (list.length) await env.DB.batch(list);
      return json({ roles: await getRoles(env) });
    }

    // The bot a player uses for a role with no bot list (like Anchor), once it is known.
    if (method === 'PUT' && path === '/api/admin/bot-name') {
      const body = await readJson(request);
      const role = (await getRoles(env)).find((r) => r.id === body?.roleId);
      if (!role) throw new HttpError(400, `Unknown role: ${body?.roleId}`);
      if (role.bots.length) throw new HttpError(400, `${role.name} hands out bots from its list`);
      const bot = String(body.bot || '').trim().replace(/\s+/g, ' ').slice(0, MAX_NAME);
      const key = playerKey(body.player || ''), at = `$."${role.id}"`;
      const res = await (bot
        ? env.DB.prepare('UPDATE submissions SET bot_names = json_set(bot_names, ?, ?) WHERE player_key = ?').bind(at, bot, key)
        : env.DB.prepare('UPDATE submissions SET bot_names = json_remove(bot_names, ?) WHERE player_key = ?').bind(at, key)
      ).run();
      if (!res.meta.changes) throw new HttpError(404, 'No submission for that player');
      return json({ bot: bot || null });
    }

    const t = path.match(/^\/api\/admin\/(templates|group-templates)(\/.*)?$/);
    if (t) {
      const kind = t[1] === 'templates' ? PRIORITY_TEMPLATES : GROUP_TEMPLATES;
      return await templateRoute(kind, request, env, method, t[2] || '');
    }

    if (method === 'PUT' && path === '/api/admin/roles') {
      const roles = cleanRoles((await readJson(request)).roles, await getRoles(env));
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
