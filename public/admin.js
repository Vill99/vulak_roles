// Admin panel: one tab each for the roster, roles, submissions, priority order, group editor and bot configurator.

import { grip, sortable } from './drag.js';
import { groupEditor } from './group-editor.js';

const $ = (sel) => document.querySelector(sel);
let password = sessionStorage.getItem('vulak-admin') || '';
let state = { roles: [], submissions: [], steps: [], templates: [], groups: [], groupTemplates: [] };
let draftRoles = [];  // editable copy of roles
let rolesDirty = false;
let minsDirty = false;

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

// ---------- tabs ----------
// The open tab lives in the address (#/priority), so it can be linked and survives a reload.
// Unsaved edits stay put when switching tabs; the tab gets a dot as a reminder.
const OLD_TABS = { '#/templates': '#/priority', '#/roles': '#/bots' }; // links from before the tabs were renamed
function showTab() {
  if (OLD_TABS[location.hash]) history.replaceState(null, '', OLD_TABS[location.hash]);
  const tabs = [...document.querySelectorAll('#tabs a')];
  const open = tabs.find((a) => a.hash === location.hash) || tabs[0];
  for (const a of tabs) {
    if (a === open) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  for (const s of document.querySelectorAll('#app [data-tab]')) s.classList.toggle('hidden', '#/' + s.dataset.tab !== open.hash);
  document.body.classList.toggle('wide', open.hash === '#/groups'); // the group boxes need the room
}

function markTab(hash, dirty) {
  document.querySelector(`#tabs a[href="${hash}"]`).classList.toggle('unsaved', dirty);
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
  markTab('#/bots', v);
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

// A bot player in a role without a bot list gets a box to type in their bot once it's known.
function botCell(s) {
  const role = state.roles.find((r) => r.id === s.roleId);
  if (role?.bots.length) return el('td', { textContent: `Bot: ${s.bot || 'name TBD'}${s.botProxy ? ' (proxy)' : ''}` });
  const input = el('input', { type: 'text', value: s.bot || '', maxLength: 40, placeholder: 'name TBD', ariaLabel: `${s.player}'s bot`, style: 'width:12em' });
  const save = async () => {
    if (input.value.trim() === (s.bot || '')) return;
    try {
      await api('/api/admin/bot-name', { method: 'PUT', body: JSON.stringify({ player: s.player, roleId: s.roleId, bot: input.value }) });
      s.bot = input.value.trim() || null;
      msg('#roster-msg', `Saved ${s.player}'s bot.`, 'ok');
    } catch (e) {
      msg('#roster-msg', e.message, 'error');
    }
  };
  input.onchange = save;
  input.onkeydown = (e) => { if (e.key === 'Enter') input.blur(); };
  return el('td', {}, 'Bot: ', input);
}

function renderRoster() {
  if (document.activeElement?.closest('#roster')) return; // someone is typing a bot name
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
      !s.player ? el('td') : s.mode === 'bot' ? botCell(s) : el('td', { textContent: s.toon || '?' }),
    ));
  }
  const pct = (x) => `${x.filled}/${x.total}`;
  $('#roster-summary').textContent = `Critical ${pct(summary.critical)} · Minimum engage ${pct(summary.minimum)} · Extras ${pct(summary.extra)}`;
  $('#bench').textContent = bench.length ? `Not placed (${bench.length}): ${bench.join(', ')}` : '';
}

// ---------- step editor (priority order and templates) ----------
const STEP_LISTS = [['critical', "Critical, can't engage without these"], ['extra', 'Beyond the minimum']];

// Builds an editor for a list of priority steps inside `root`.
function stepEditor(root, onChange) {
  const steps = { critical: [], extra: [] };
  const lists = {};
  for (const [tier, title] of STEP_LISTS) {
    if (tier === 'extra') root.append(el('h3', { className: 'sub', textContent: 'Then every role up to its minimum' }));
    lists[tier] = el('ol', { className: 'list steps', ariaLabel: title });
    const add = el('button', { type: 'button', textContent: '+ Add step', style: 'margin-top:6px' });
    add.onclick = () => {
      steps[tier].push({ tier, roleId: state.roles[0]?.id, target: 1 });
      changed();
      lists[tier].querySelector('.role:last-child select').focus();
    };
    root.append(el('h3', { className: 'sub', textContent: title }), lists[tier], add);
  }

  function changed() { render(); onChange(); }

  function row(tier, st, i) {
    const select = el('select', { ariaLabel: `Step ${i + 1} role` });
    for (const r of state.roles) select.append(el('option', { value: r.id, textContent: r.name, selected: r.id === st.roleId }));
    if (!state.roles.some((r) => r.id === st.roleId)) select.prepend(el('option', { value: st.roleId, textContent: `(removed: ${st.roleId})`, selected: true }));
    select.onchange = () => { st.roleId = select.value; onChange(); };
    const target = el('input', { type: 'number', min: 1, max: 999, value: st.target ?? '', placeholder: 'no limit', ariaLabel: `Step ${i + 1} up to` });
    target.oninput = () => { st.target = target.value === '' ? null : Number(target.value); onChange(); };
    const del = el('button', { type: 'button', className: 'icon danger', textContent: '×', title: 'Remove step', ariaLabel: `Remove step ${i + 1}` });
    del.onclick = () => { steps[tier].splice(i, 1); changed(); };
    return el('li', { className: 'role' },
      grip('Drag to reorder, or use the arrow keys'),
      el('span', { className: 'rank', textContent: i + 1 }),
      select,
      el('label', { className: 'up-to' }, 'up to ', target),
      el('span', { style: 'flex:1' }),
      del,
    );
  }

  function render() {
    for (const [tier] of STEP_LISTS) {
      lists[tier].replaceChildren(...steps[tier].map((st, i) => row(tier, st, i)));
      if (!steps[tier].length) lists[tier].append(el('li', { className: 'empty', textContent: 'No steps. Add one, or drag one here.' }));
    }
  }

  const tierOf = (list) => (list === lists.critical ? 'critical' : 'extra');
  sortable([lists.critical, lists.extra], (from, to) => {
    if (from.list === to.list && from.index === to.index) { render(); return; }
    const [st] = steps[tierOf(from.list)].splice(from.index, 1);
    st.tier = tierOf(to.list);
    steps[st.tier].splice(to.index, 0, st);
    changed();
  });

  return {
    get: () => [...steps.critical, ...steps.extra],
    set(list) {
      for (const [tier] of STEP_LISTS) steps[tier] = structuredClone(list.filter((s) => s.tier === tier));
      render();
    },
  };
}

// ---------- minimums ----------
// Every role is filled up to its minimum between the critical steps and the extra ones.
let draftMins = {};

function setMinsDirty(v) {
  minsDirty = v;
  markTab('#/priority', v || templateDirty);
  $('#save-mins').disabled = !v;
  $('#discard-mins').disabled = !v;
  if (v) msg('#mins-msg', 'Unsaved changes', 'muted');
}

function resetMins() {
  draftMins = Object.fromEntries(state.roles.map((r) => [r.id, r.min]));
  $('#minimums').replaceChildren(...state.roles.map((r) => {
    const input = el('input', { type: 'number', min: 0, max: 999, value: r.min });
    input.oninput = () => { draftMins[r.id] = input.value; setMinsDirty(true); };
    return el('label', {}, el('span', { textContent: r.name }), input);
  }));
  setMinsDirty(false);
}

async function saveMins() {
  try {
    await api('/api/admin/minimums', { method: 'PUT', body: JSON.stringify({ mins: draftMins }) });
    minsDirty = false;
    await load();
    msg('#mins-msg', 'Saved. The roster and "most needed" list now use these minimums.', 'ok');
  } catch (e) {
    msg('#mins-msg', e.message, 'error');
  }
}

// ---------- template lists (priority orders and groups) ----------
// A saved list with star, rename, delete, use and drag to sort.
//   path       API path after /api/admin
//   field      where the list is in `state`
//   detail(t)  small text under the name
//   question() what to ask before Use, or null when nothing would be lost
//   onUse()    called just before the live version is replaced
//   usedText(t, res)  what to say afterwards
//   pick(t, e) when given, a Load button calls it instead of Use
//   buttons(t, btn, change)  extra buttons
function templateList({ list, msgId, path, field, detail, question, onUse, usedText, pick, buttons, onDelete = () => {} }) {
  let renaming = null; // id of the template being renamed

  // Run one change, then reload everything.
  async function change(sub, opts, done) {
    try {
      const res = await api('/api/admin' + path + sub, opts);
      renaming = null;
      await load();
      msg(msgId, done ? done(res) : '', 'ok');
    } catch (e) {
      msg(msgId, e.message, 'error');
    }
  }
  const put = (sub, body, done) => change(sub, { method: 'PUT', body: JSON.stringify(body) }, done);

  function row(t) {
    const btn = (textContent, onclick, props = {}) => el('button', { type: 'button', textContent, onclick, ...props });

    if (renaming === t.id) {
      const input = el('input', { type: 'text', value: t.name, maxLength: 60, ariaLabel: 'New name', style: 'flex:1' });
      const save = () => put('/' + t.id, { name: input.value }, () => 'Renamed.');
      const stop = () => { renaming = null; render(); };
      input.onkeydown = (e) => { if (e.key === 'Enter') save(); else if (e.key === 'Escape') stop(); };
      return el('li', { className: 'role' }, input, btn('Save name', save, { className: 'primary' }), btn('Cancel', stop));
    }

    const use = (e) => {
      const apply = () => {
        onUse();
        return change(`/${t.id}/use`, { method: 'POST' }, (res) =>
          usedText(t, res) + (res.skipped ? ` Skipped ${res.skipped} from removed roles.` : ''));
      };
      const ask = question();
      return ask ? armed(e.currentTarget, ask, apply) : apply();
    };
    return el('li', { className: 'role' },
      grip('Drag to sort, or use the arrow keys'),
      btn(t.starred ? '★' : '☆', () => put('/' + t.id, { starred: !t.starred }),
        { className: 'icon star' + (t.starred ? ' on' : ''), title: t.starred ? 'Remove star' : 'Star', ariaLabel: `Star ${t.name}`, ariaPressed: String(t.starred) }),
      el('span', { className: 'name' }, t.name, el('small', { textContent: detail(t) })),
      el('span', { className: 'acts' },
        t.active ? el('span', { className: 'pill in-use', textContent: 'In use' })
          : pick ? btn('Load', (e) => pick(t, e), { className: 'primary' }) : btn('Use', use, { className: 'primary' }),
        ...buttons(t, btn, put),
        btn('Rename', () => { renaming = t.id; render(); list.querySelector('input').select(); }),
        btn('Delete', (e) => armed(e.currentTarget, 'Confirm delete', () =>
          change('/' + t.id, { method: 'DELETE' }, () => { onDelete(t); return `Deleted "${t.name}".`; })), { className: 'danger' }),
      ),
    );
  }

  function render() {
    list.replaceChildren(...state[field].map(row));
    if (!state[field].length) list.append(el('li', { className: 'empty', textContent: 'No templates yet. Save one below.' }));
  }

  sortable([list], (from, to) => {
    if (from.index !== to.index) {
      const [t] = state[field].splice(from.index, 1);
      state[field].splice(to.index, 0, t);
      put('/order', { ids: state[field].map((x) => x.id) });
    }
    render();
  });

  // Called after every load; leaves a rename in progress alone.
  return { refresh: () => { if (renaming === null) render(); } };
}

// ---------- priority templates ----------
let editing = null;        // id of the template in the editor; null = a new one
let templateDirty = false;
const templateEditor = stepEditor($('#template-editor'), () => setTemplateDirty(true));

function setTemplateDirty(v) {
  templateDirty = v;
  markTab('#/priority', v || minsDirty);
  $('#template-save').disabled = !v;
  $('#template-cancel').disabled = !v && editing === null;
  if (v) msg('#template-msg', 'Unsaved changes', 'muted');
}

// Fill the editor from a template, or start a new one from the live order.
function openTemplate(id) {
  const t = state.templates.find((x) => x.id === id);
  editing = t ? t.id : null;
  $('#template-title').textContent = t ? `Edit "${t.name}"` : 'New template';
  $('#template-name').value = t ? t.name : '';
  $('#template-save').textContent = t ? 'Save changes' : 'Save template';
  $('#template-cancel').textContent = t ? 'Stop editing' : 'Discard changes';
  templateEditor.set(t ? t.steps : state.steps);
  if (t?.active) $('#template-save').textContent = 'Save changes and apply';
  setTemplateDirty(false);
  msg('#template-msg', '');
}

async function saveTemplate() {
  const body = JSON.stringify({ name: $('#template-name').value, steps: templateEditor.get() });
  try {
    if (editing === null) await api('/api/admin/templates', { method: 'POST', body });
    else await api('/api/admin/templates/' + editing, { method: 'PUT', body });
    const saved = $('#template-name').value.trim();
    const live = editing !== null && state.templates.find((x) => x.id === editing)?.active;
    templateDirty = false;
    editing = null;
    await load();
    openTemplate(null);
    msg('#template-msg', live ? `Saved "${saved}". It's in use, so the roster now follows it.` : `Saved "${saved}".`, 'ok');
  } catch (e) {
    msg('#template-msg', e.message, 'error');
  }
}

const priorityTemplates = templateList({
  list: $('#templates'), msgId: '#templates-msg', path: '/templates', field: 'templates',
  detail: (t) => {
    const count = (tier) => t.steps.filter((s) => s.tier === tier).length;
    return `${count('critical')} critical, ${count('extra')} beyond the minimum`;
  },
  question: () => (groupsDirty ? 'Discard unsaved group edits?' : state.templates.some((x) => x.active) ? null : "Live order isn't saved. Replace it?"),
  onUse: () => { groupsDirty = false; },
  usedText: (t, res) => `"${t.name}" is now the priority order. ` + (res.groups
    ? `Its groups (group template "${res.groups}") are on the sheet.`
    : `There's no group template called "${t.name}" yet, so nobody is in a group. Build the groups in the Group Editor and save them.`),
  buttons: (t, btn) => {
    const edit = () => {
      openTemplate(t.id);
      $('#template-panel').scrollIntoView({ behavior: 'smooth' });
    };
    return [btn('Edit', (e) => (templateDirty ? armed(e.currentTarget, 'Discard unsaved template?', edit) : edit()))];
  },
  onDelete: (t) => { if (editing === t.id) openTemplate(null); },
});

// ---------- group editor ----------
let groupsDirty = false;
const groupBoxes = groupEditor($('#group-editor'), {
  onChange: () => setGroupsDirty(true),
  removeBox: (btn, remove) => armed(btn, 'Remove this group?', remove),
});
const activeName = () => state.templates.find((t) => t.active)?.name;

function setGroupsDirty(v) {
  groupsDirty = v;
  markTab('#/groups', v);
  $('#save-groups').disabled = !v;
  $('#discard-groups').disabled = !v;
  if (v) msg('#groups-msg', 'Unsaved changes', 'muted');
}

function resetGroups() {
  groupBoxes.set(state.groups, state.roles, state.assignment.slots);
  setGroupsDirty(false);
}

function renderGroupsFor() {
  const name = activeName();
  $('#groups-for').replaceChildren(...(name
    ? ['Groups for the priority order ', el('b', { textContent: `"${name}"` }), `. Saving puts them on the sheet and saves them as the group template "${name}".`]
    : ["The order in use isn't one of the priority order templates, so saving only puts the groups on the sheet."]));
}

async function saveGroups() {
  try {
    const { template } = await api('/api/admin/groups', { method: 'PUT', body: JSON.stringify({ groups: groupBoxes.get() }) });
    groupsDirty = false;
    await load();
    msg('#groups-msg', template ? `Saved. The sheet now uses these groups, and so does the group template "${template}".` : 'Saved. The sheet now uses these groups.', 'ok');
  } catch (e) {
    msg('#groups-msg', e.message, 'error');
  }
}

async function saveGroupTemplate() {
  const name = $('#group-template-name').value.trim();
  try {
    await api('/api/admin/group-templates', { method: 'POST', body: JSON.stringify({ name, layout: groupBoxes.get() }) });
    $('#group-template-name').value = '';
    await load();
    msg('#group-templates-msg', `Saved "${name}".`, 'ok');
  } catch (e) {
    msg('#group-templates-msg', e.message, 'error');
  }
}

const groupTemplates = templateList({
  list: $('#group-templates'), msgId: '#group-templates-msg', path: '/group-templates', field: 'groupTemplates',
  detail: (t) => {
    const places = t.layout.reduce((n, g) => n + g.places.length, 0);
    return `${t.layout.length} group${t.layout.length === 1 ? '' : 's'}, ${places} position${places === 1 ? '' : 's'}`;
  },
  pick: (t, e) => {
    const load = () => {
      groupBoxes.set(t.layout, state.roles, state.assignment.slots);
      setGroupsDirty(true);
      msg('#group-templates-msg', `Loaded "${t.name}" into the editor. Save groups to put it on the sheet.`, 'ok');
      $('#group-editor').scrollIntoView({ behavior: 'smooth' });
    };
    return groupsDirty ? armed(e.currentTarget, 'Discard unsaved group edits?', load) : load();
  },
  // The template in use is saved along with the groups, so it needs no Update.
  buttons: (t, btn, put) => (t.active ? [] : [btn('Update', (e) => armed(e.currentTarget, 'Overwrite with the groups above?', () =>
    put('/' + t.id, { layout: groupBoxes.get() }, () => `Updated "${t.name}".`)))]),
});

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
  const fresh = await api('/api/admin/state');
  if (document.body.classList.contains('dragging')) return; // don't redraw a list mid-drag
  state = fresh;
  if (!rolesDirty) resetDraft();
  if (!minsDirty) resetMins();
  if (!templateDirty && editing === null) { templateEditor.set(state.steps); setTemplateDirty(false); }
  if (!groupsDirty) resetGroups();
  priorityTemplates.refresh();
  groupTemplates.refresh();
  renderGroupsFor();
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
$('#refresh').onclick = () => load().catch((e) => { $('#refreshed').textContent = e.message; });
$('#add-role').onclick = () => { draftRoles.push({ name: '', min: 0, modes: ['me', 'bot'], bots: [] }); setDirty(true); renderRoles(); $('#roles tr:last-child input[type=text]').focus(); };
$('#save-roles').onclick = saveRoles;
$('#discard-roles').onclick = () => { resetDraft(); msg('#roles-msg', ''); };
$('#download').onclick = download;
$('#save-mins').onclick = saveMins;
$('#discard-mins').onclick = () => { resetMins(); msg('#mins-msg', ''); };
$('#save-groups').onclick = saveGroups;
$('#discard-groups').onclick = () => { resetGroups(); msg('#groups-msg', ''); };
$('#group-template-form').onsubmit = (e) => { e.preventDefault(); saveGroupTemplate(); };
$('#template-name').oninput = () => setTemplateDirty(true);
$('#template-save').onclick = saveTemplate;
$('#template-cancel').onclick = () => openTemplate(null);
$('#template-from-live').onclick = () => { templateEditor.set(state.steps); setTemplateDirty(true); };
window.addEventListener('hashchange', showTab);
showTab();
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
