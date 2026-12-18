// Admin panel: coverage summary, role editor, submission management.

const $ = (sel) => document.querySelector(sel);
let password = sessionStorage.getItem('vulak-admin') || '';
let state = { roles: [], submissions: [] };
let draftRoles = [];  // editable copy of roles
let rolesDirty = false;

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...children);
  return e;
}

function msg(id, text, kind = '') {
  const m = $(id);
  m.textContent = text;
  m.className = 'msg ' + kind;
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', 'X-Admin-Password': password, ...(opts.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) { signOut(body.error); throw new Error(body.error); }
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

function signOut(reason) {
  sessionStorage.removeItem('vulak-admin');
  $('#app').classList.add('hidden');
  $('#login').classList.remove('hidden');
  msg('#login-msg', reason || '', 'error');
}

// Two-click confirm for destructive buttons, no browser dialogs.
function armed(btn, label, action) {
  const original = btn.textContent;
  if (btn.classList.contains('armed')) {
    btn.classList.remove('armed');
    btn.textContent = original === label ? btn.dataset.original : original;
    clearTimeout(btn._t);
    return action();
  }
  btn.dataset.original = original;
  btn.classList.add('armed');
  btn.textContent = label;
  btn._t = setTimeout(() => { btn.classList.remove('armed'); btn.textContent = original; }, 4000);
}

// ---------- coverage ----------
function renderCoverage() {
  const tbody = $('#coverage');
  tbody.replaceChildren();
  for (const role of state.roles) {
    let me = 0, bot = 0, either = 0;
    for (const s of state.submissions) {
      const c = s.roles.find((r) => r.roleId === role.id);
      if (!c) continue;
      const m = c.modes.filter((x) => role.modes.includes(x));
      if (m.length === 2) either++;
      else if (m[0] === 'me') me++;
      else if (m[0] === 'bot') bot++;
    }
    const total = me + bot + either;
    tbody.append(el('tr', {},
      el('td', { textContent: role.name }),
      el('td', { className: 'num', textContent: role.min }),
      el('td', { className: 'num', textContent: me }),
      el('td', { className: 'num', textContent: bot }),
      el('td', { className: 'num', textContent: either }),
      el('td', { className: 'num ' + (total < role.min ? 'short' : 'ok-count'), textContent: `${total} / ${role.min}` }),
    ));
  }
}

// ---------- role editor ----------
function setDirty(v) {
  rolesDirty = v;
  $('#save-roles').disabled = !v;
  $('#discard-roles').disabled = !v;
  if (v) msg('#roles-msg', 'Unsaved changes', 'muted');
}

function botsInput(r) {
  // Roles that can't be played as a bot get a disabled box.
  const allowed = r.modes.includes('bot');
  const input = el('input', {
    type: 'text',
    value: allowed ? (r.bots || []).join(', ') : '',
    placeholder: allowed ? 'no limit' : '',
    disabled: !allowed,
  });
  input.setAttribute('aria-label', `${r.name} bot names`);
  input.addEventListener('input', () => {
    r.bots = input.value.split(',').map((b) => b.trim()).filter(Boolean);
    setDirty(true);
  });
  return input;
}

function renderRoles() {
  const tbody = $('#roles');
  tbody.replaceChildren();
  draftRoles.forEach((r, i) => {
    const name = el('input', { type: 'text', value: r.name, maxLength: 60 });
    name.addEventListener('input', () => { r.name = name.value; setDirty(true); });
    const min = el('input', { type: 'number', min: 0, max: 999, value: r.min });
    min.addEventListener('input', () => { r.min = min.value; setDirty(true); });

    const modeBox = (mode) => {
      const cb = el('input', { type: 'checkbox', checked: r.modes.includes(mode) });
      cb.setAttribute('aria-label', `${r.name} ${mode}`);
      cb.addEventListener('change', () => {
        r.modes = cb.checked ? [...new Set([...r.modes, mode])] : r.modes.filter((m) => m !== mode);
        setDirty(true);
        if (mode === 'bot') renderRoles(); // enable or disable the bot names box
      });
      return cb;
    };

    const up = el('button', { type: 'button', className: 'icon', textContent: '↑', title: 'Move up', disabled: i === 0 });
    up.onclick = () => { [draftRoles[i - 1], draftRoles[i]] = [draftRoles[i], draftRoles[i - 1]]; setDirty(true); renderRoles(); };
    const down = el('button', { type: 'button', className: 'icon', textContent: '↓', title: 'Move down', disabled: i === draftRoles.length - 1 });
    down.onclick = () => { [draftRoles[i + 1], draftRoles[i]] = [draftRoles[i], draftRoles[i + 1]]; setDirty(true); renderRoles(); };
    const del = el('button', { type: 'button', className: 'icon danger', textContent: '×', title: 'Remove role' });
    del.onclick = () => { draftRoles.splice(i, 1); setDirty(true); renderRoles(); };

    tbody.append(el('tr', {},
      el('td', {}, up, down),
      el('td', {}, name),
      el('td', { className: 'num' }, min),
      el('td', {}, modeBox('me')),
      el('td', {}, modeBox('bot')),
      el('td', {}, botsInput(r)),
      el('td', {}, del),
    ));
  });
}

async function saveRoles() {
  try {
    const { roles } = await api('/api/admin/roles', { method: 'PUT', body: JSON.stringify({ roles: draftRoles }) });
    resetDraft();
    rolesDirty = false;
    await load();
    msg('#roles-msg', 'Saved. Players see the new roles when they reload the signup page.', 'ok');
  } catch (e) {
    msg('#roles-msg', e.message, 'error');
  }
}

function resetDraft() {
  draftRoles = structuredClone(state.roles);
  setDirty(false);
  renderRoles();
}

// ---------- roster ----------
const TIER_LABEL = { critical: 'Critical', minimum: 'Minimum', extra: 'Extra' };
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

function renderRoster() {
  const { slots, bench, summary } = state.assignment;
  const tbody = $('#roster');
  tbody.replaceChildren();
  let shownOpenUnlimited = new Set();
  for (const s of slots) {
    // Open-ended steps (like DPS) show their filled slots plus one open one.
    if (s.unlimited && !s.player) {
      if (shownOpenUnlimited.has(s.roleId)) continue;
      shownOpenUnlimited.add(s.roleId);
    }
    const tier = el('span', { className: 'tier ' + s.tier, textContent: TIER_LABEL[s.tier] });
    tbody.append(el('tr', { className: s.player ? '' : 'empty-slot' },
      el('td', {}, tier, `${ordinal(s.n)} ${s.role}`),
      el('td', { textContent: s.player || 'Open', style: 'font-weight:600' }),
      el('td', { textContent: s.player ? `#${s.rank}` : '' }),
      el('td', { textContent: !s.player ? '' : s.mode === 'bot' ? `Bot: ${s.bot || 'name TBD'}${s.botProxy ? ' (proxy)' : ''}` : s.toon || '?' }),
    ));
  }
  const pct = (x) => `${x.filled}/${x.total}`;
  $('#roster-summary').textContent = `Critical ${pct(summary.critical)} · Minimum engage ${pct(summary.minimum)} · Extras ${pct(summary.extra)}`;
  $('#bench').textContent = bench.length ? `Not placed (${bench.length}): ${bench.join(', ')}` : '';
}

// ---------- priority editor ----------
let draftSteps = [];
let stepsDirty = false;

function setStepsDirty(v) {
  stepsDirty = v;
  $('#save-steps').disabled = !v;
  $('#discard-steps').disabled = !v;
  if (v) msg('#steps-msg', 'Unsaved changes', 'muted');
}

function resetSteps() {
  draftSteps = structuredClone(state.steps);
  setStepsDirty(false);
  renderSteps();
}

function renderSteps() {
  for (const tier of ['critical', 'extra']) {
    const tbody = $('#steps-' + tier);
    tbody.replaceChildren();
    const list = draftSteps.filter((s) => s.tier === tier);
    list.forEach((st, i) => {
      const select = el('select', {});
      for (const r of state.roles) select.append(el('option', { value: r.id, textContent: r.name, selected: r.id === st.roleId }));
      if (!state.roles.some((r) => r.id === st.roleId)) select.prepend(el('option', { value: st.roleId, textContent: `(removed: ${st.roleId})`, selected: true }));
      select.onchange = () => { st.roleId = select.value; setStepsDirty(true); };
      const target = el('input', { type: 'number', min: 1, max: 999, value: st.target ?? '', placeholder: 'no limit' });
      target.oninput = () => { st.target = target.value === '' ? null : Number(target.value); setStepsDirty(true); };
      const swap = (j) => {
        const a = draftSteps.indexOf(list[i]), b = draftSteps.indexOf(list[j]);
        [draftSteps[a], draftSteps[b]] = [draftSteps[b], draftSteps[a]];
        setStepsDirty(true); renderSteps();
      };
      const up = el('button', { type: 'button', className: 'icon', textContent: '↑', title: 'Move up', disabled: i === 0 });
      up.onclick = () => swap(i - 1);
      const down = el('button', { type: 'button', className: 'icon', textContent: '↓', title: 'Move down', disabled: i === list.length - 1 });
      down.onclick = () => swap(i + 1);
      const del = el('button', { type: 'button', className: 'icon danger', textContent: '×', title: 'Remove step' });
      del.onclick = () => { draftSteps.splice(draftSteps.indexOf(st), 1); setStepsDirty(true); renderSteps(); };
      tbody.append(el('tr', {},
        el('td', { textContent: i + 1, className: 'muted', style: 'width:28px' }),
        el('td', {}, select),
        el('td', {}, el('span', { className: 'muted', textContent: 'up to ' }), target),
        el('td', { style: 'text-align:right' }, up, down, del),
      ));
    });
  }
}

function addStep(tier) {
  const step = { tier, roleId: state.roles[0]?.id, target: 1 };
  if (tier === 'critical') {
    // Keep critical steps ahead of extra ones.
    const firstExtra = draftSteps.findIndex((s) => s.tier === 'extra');
    draftSteps.splice(firstExtra === -1 ? draftSteps.length : firstExtra, 0, step);
  } else draftSteps.push(step);
  setStepsDirty(true);
  renderSteps();
}

async function saveSteps() {
  try {
    const ordered = [...draftSteps.filter((s) => s.tier === 'critical'), ...draftSteps.filter((s) => s.tier === 'extra')];
    await api('/api/admin/priorities', { method: 'PUT', body: JSON.stringify({ steps: ordered }) });
    stepsDirty = false;
    await load();
    msg('#steps-msg', 'Saved. The roster and "most needed" list now use this order.', 'ok');
  } catch (e) {
    msg('#steps-msg', e.message, 'error');
  }
}

// ---------- submissions ----------
function renderSubs() {
  const tbody = $('#subs');
  tbody.replaceChildren();
  const roleIds = new Set(state.roles.map((r) => r.id));
  $('#sub-count').textContent = `(${state.submissions.length})`;
  if (!state.submissions.length) {
    tbody.append(el('tr', {}, el('td', { colSpan: 4, className: 'muted', textContent: 'No submissions yet.' })));
    return;
  }
  for (const s of state.submissions) {
    const pills = s.roles.filter((r) => roleIds.has(r.roleId)).map((r, i) => {
      const kind = r.modes.length === 2 ? 'either' : r.modes[0];
      const label = r.modes.length === 2 ? 'me/bot' : r.modes[0];
      return el('span', { className: 'pill ' + kind, textContent: `${i + 1}. ${r.role} (${label}${r.toon ? `: ${r.toon}` : ''})` });
    });
    const remove = el('button', { type: 'button', className: 'danger', textContent: 'Remove' });
    remove.onclick = () => armed(remove, 'Confirm', async () => {
      try {
        await api('/api/admin/submissions/' + encodeURIComponent(s.player), { method: 'DELETE' });
        msg('#subs-msg', `Removed ${s.player}.`, 'ok');
        await load();
      } catch (e) { msg('#subs-msg', e.message, 'error'); }
    });
    tbody.append(el('tr', {},
      el('td', { style: 'font-weight:600' }, s.player, s.proxy ? el('span', { className: 'pill', textContent: 'proxy', style: 'margin-left:6px' }) : ''),
      el('td', {}, ...pills),
      el('td', { className: 'muted', textContent: new Date(s.updatedAt).toLocaleString(), style: 'white-space:nowrap' }),
      el('td', {}, remove),
    ));
  }
}

function download() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `vulak-submissions-${new Date().toISOString().slice(0, 10)}.json` });
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- load ----------
async function load() {
  state = await api('/api/admin/state');
  if (!rolesDirty) resetDraft();
  if (!stepsDirty) resetSteps();
  renderRoster();
  renderCoverage();
  renderSubs();
  $('#refreshed').textContent = 'Updated ' + new Date().toLocaleTimeString();
}

async function signIn(pw) {
  password = pw;
  try {
    await load();
    sessionStorage.setItem('vulak-admin', pw);
    $('#login').classList.add('hidden');
    $('#app').classList.remove('hidden');
    msg('#login-msg', '');
  } catch (e) {
    msg('#login-msg', e.message, 'error');
  }
}

$('#login-form').addEventListener('submit', (e) => { e.preventDefault(); signIn($('#password').value); });
$('#refresh').onclick = () => load().catch((e) => msg('#subs-msg', e.message, 'error'));
$('#add-role').onclick = () => { draftRoles.push({ name: '', min: 0, modes: ['me', 'bot'], bots: [] }); setDirty(true); renderRoles(); $('#roles tr:last-child input[type=text]').focus(); };
$('#save-roles').onclick = saveRoles;
$('#discard-roles').onclick = () => { resetDraft(); msg('#roles-msg', ''); };
$('#download').onclick = download;
$('#add-critical').onclick = () => addStep('critical');
$('#add-extra').onclick = () => addStep('extra');
$('#save-steps').onclick = saveSteps;
$('#discard-steps').onclick = () => { resetSteps(); msg('#steps-msg', ''); };
$('#reset-all').onclick = () => armed($('#reset-all'), 'Click again to delete every submission', async () => {
  try {
    const { cleared } = await api('/api/admin/submissions', { method: 'DELETE' });
    msg('#subs-msg', `Cleared ${cleared} submission${cleared === 1 ? '' : 's'}.`, 'ok');
    await load();
  } catch (e) { msg('#subs-msg', e.message, 'error'); }
});

// Keep the numbers fresh while the page is open.
setInterval(() => { if (!$('#app').classList.contains('hidden') && !document.hidden) load().catch(() => {}); }, 20000);

if (password) signIn(password);
