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
      el('td', {}, del),
    ));
  });
}

async function saveRoles() {
  try {
    const { roles } = await api('/api/admin/roles', { method: 'PUT', body: JSON.stringify({ roles: draftRoles }) });
    state.roles = roles;
    resetDraft();
    renderCoverage();
    renderSubs();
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
      return el('span', { className: 'pill ' + kind, textContent: `${i + 1}. ${r.role} (${label})` });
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
      el('td', { textContent: s.player, style: 'font-weight:600' }),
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
$('#add-role').onclick = () => { draftRoles.push({ name: '', min: 0, modes: ['me', 'bot'] }); setDirty(true); renderRoles(); $('#roles tr:last-child input[type=text]').focus(); };
$('#save-roles').onclick = saveRoles;
$('#discard-roles').onclick = () => { resetDraft(); msg('#roles-msg', ''); };
$('#download').onclick = download;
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
