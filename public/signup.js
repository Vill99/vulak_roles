// Player signup page: two lists, drag (mouse or touch) between them, submit as JSON.

const $ = (sel) => document.querySelector(sel);
const poolEl = $('#pool');
const pickedEl = $('#picked');
const playerEl = $('#player');
const statusEl = $('#status');
const loadedEl = $('#loaded');

let roles = [];             // [{id, name, min, modes:['me','bot']}] in admin order
const poolModes = new Map(); // roleId -> Set of ticked modes while the role sits in the pool
let picked = [];            // [{roleId, modes:Set, toon}] in preference order
let hasSubmission = false;  // the current name already has a saved signup
const toons = JSON.parse(localStorage.getItem('vulak-toons') || '{}'); // roleId -> last toon name typed

const roleById = (id) => roles.find((r) => r.id === id);
const defaultModes = (role) => new Set([role.modes.includes('me') ? 'me' : 'bot']);

function setStatus(text, kind = '') {
  statusEl.textContent = text;
  statusEl.className = 'msg ' + kind;
}

// ---------- rendering ----------
function modeToggles(role, modes, onChange) {
  const wrap = document.createElement('div');
  wrap.className = 'modes';
  for (const [mode, label] of [['me', 'Me'], ['bot', 'Bot']]) {
    const allowed = role.modes.includes(mode);
    const l = document.createElement('label');
    l.className = mode;
    l.title = !allowed
      ? (mode === 'me' ? 'This role is always a shared character' : 'No bot for this role')
      : (mode === 'me' ? 'Play your own character' : 'Play a shared character (bot)');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = allowed && modes.has(mode);
    cb.disabled = !allowed;
    cb.addEventListener('change', () => {
      if (cb.checked) modes.add(mode);
      else if (modes.size > 1) modes.delete(mode);
      else cb.checked = true; // keep at least one ticked
      onChange && onChange();
    });
    l.append(cb, label);
    wrap.append(l);
  }
  return wrap;
}

function button(text, title, onClick, cls = 'icon') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = text;
  b.title = title;
  b.setAttribute('aria-label', title);
  b.addEventListener('click', onClick);
  return b;
}

function roleRow(role, { rank, modes, inPicked, entry }) {
  const li = document.createElement('li');
  li.className = 'role';
  li.dataset.id = role.id;

  const grip = document.createElement('span');
  grip.className = 'grip';
  grip.textContent = '⋮⋮';
  grip.title = 'Drag';
  li.append(grip);

  if (inPicked) {
    const r = document.createElement('span');
    r.className = 'rank';
    r.textContent = rank;
    li.append(r);
  }

  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = role.name;
  if (role.modes.length === 1 && role.modes[0] === 'bot') {
    const s = document.createElement('small');
    s.textContent = 'Shared character';
    name.append(s);
  }
  li.append(name, modeToggles(role, modes, inPicked ? render : null));

  if (inPicked) {
    const i = rank - 1;
    const acts = document.createElement('span');
    acts.className = 'acts';
    acts.append(
      button('↑', `Move ${role.name} up`, () => move(i, i - 1)),
      button('↓', `Move ${role.name} down`, () => move(i, i + 1)),
      button('×', `Remove ${role.name}`, () => unpick(role.id)),
    );
    li.append(acts);
    if (modes.has('me')) {
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 40;
      input.value = entry.toon || '';
      input.placeholder = `Your ${role.name} toon's name`;
      input.setAttribute('aria-label', `Toon name for ${role.name}`);
      input.addEventListener('input', () => {
        entry.toon = input.value;
        input.classList.remove('missing');
        toons[role.id] = input.value.trim();
        localStorage.setItem('vulak-toons', JSON.stringify(toons));
      });
      const wrap = document.createElement('label');
      wrap.className = 'toon';
      wrap.append('Toon', input);
      li.append(wrap);
    }
  } else {
    li.append(button('+', `Add ${role.name}`, () => pick(role.id, picked.length)));
  }

  li.addEventListener('pointerdown', (e) => startDrag(e, li, role.id, inPicked));
  return li;
}

function render() {
  const pickedIds = new Set(picked.map((p) => p.roleId));
  poolEl.replaceChildren();
  for (const role of roles) {
    if (pickedIds.has(role.id)) continue;
    if (!poolModes.has(role.id)) poolModes.set(role.id, defaultModes(role));
    poolEl.append(roleRow(role, { modes: poolModes.get(role.id), inPicked: false }));
  }
  if (!poolEl.children.length) poolEl.append(emptyNote("You've added every role."));

  pickedEl.replaceChildren();
  picked.forEach((p, i) => {
    pickedEl.append(roleRow(roleById(p.roleId), { rank: i + 1, modes: p.modes, inPicked: true, entry: p }));
  });
  if (!picked.length) pickedEl.append(emptyNote('Drag roles here, your favourite at the top.'));
}

function emptyNote(text) {
  const li = document.createElement('li');
  li.className = 'empty';
  li.textContent = text;
  return li;
}

// ---------- state changes ----------
function pick(roleId, index) {
  const existing = picked.findIndex((p) => p.roleId === roleId);
  let entry;
  if (existing >= 0) {
    [entry] = picked.splice(existing, 1);
    if (existing < index) index--;
  } else {
    entry = { roleId, modes: new Set(poolModes.get(roleId) || defaultModes(roleById(roleId))), toon: toons[roleId] || '' };
  }
  picked.splice(Math.max(0, Math.min(index, picked.length)), 0, entry);
  render();
}

function unpick(roleId) {
  const i = picked.findIndex((p) => p.roleId === roleId);
  if (i < 0) return;
  const [entry] = picked.splice(i, 1);
  poolModes.set(roleId, entry.modes); // keep the player's ticks if they add it back
  render();
}

function move(from, to) {
  if (to < 0 || to >= picked.length) return;
  const [entry] = picked.splice(from, 1);
  picked.splice(to, 0, entry);
  render();
}

// ---------- drag and drop (pointer events: mouse, touch, pen) ----------
let drag = null;

function startDrag(e, li, roleId, fromPicked) {
  if (e.button !== 0) return;
  if (e.target.closest('input, label, button')) return;
  // On touch, only the grip starts a drag so the page can still scroll.
  if (e.pointerType !== 'mouse' && !e.target.closest('.grip')) return;
  const rect = li.getBoundingClientRect();
  drag = {
    li, roleId, fromPicked, started: false,
    startX: e.clientX, startY: e.clientY,
    offX: e.clientX - rect.left, offY: e.clientY - rect.top,
    width: rect.width, floating: null, over: null,
  };
  e.preventDefault();
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
}

function overList(x, y) {
  for (const el of [pickedEl, poolEl]) {
    const r = el.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top - 10 && y <= r.bottom + 10) return el;
  }
  return null;
}

function onMove(e) {
  if (!drag) return;
  if (!drag.started) {
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 5) return;
    drag.started = true;
    drag.floating = drag.li.cloneNode(true);
    drag.floating.classList.add('floating');
    drag.floating.style.width = drag.width + 'px';
    document.body.append(drag.floating);
    drag.li.classList.add('ghost');
    document.body.classList.add('dragging');
  }
  drag.floating.style.left = e.clientX - drag.offX + 'px';
  drag.floating.style.top = e.clientY - drag.offY + 'px';

  // Scroll when dragging near the top or bottom of the screen.
  if (e.clientY < 60) window.scrollBy(0, -12);
  else if (e.clientY > window.innerHeight - 60) window.scrollBy(0, 12);

  const over = overList(e.clientX, e.clientY);
  drag.over = over;
  pickedEl.classList.toggle('drop-target', over === pickedEl);
  poolEl.classList.toggle('drop-target', over === poolEl && drag.fromPicked);

  if (over === pickedEl) {
    // Slide the ghost into the slot under the pointer.
    pickedEl.querySelector('.empty')?.remove();
    const items = [...pickedEl.querySelectorAll('.role:not(.ghost)')];
    const before = items.find((it) => {
      const r = it.getBoundingClientRect();
      return e.clientY < r.top + r.height / 2;
    });
    if (before) pickedEl.insertBefore(drag.li, before);
    else pickedEl.append(drag.li);
  }
}

function endDrag() {
  window.removeEventListener('pointermove', onMove);
  window.removeEventListener('pointerup', onUp);
  window.removeEventListener('pointercancel', onCancel);
  drag?.floating?.remove();
  document.body.classList.remove('dragging');
  pickedEl.classList.remove('drop-target');
  poolEl.classList.remove('drop-target');
}

function onUp() {
  const d = drag;
  endDrag();
  drag = null;
  if (!d || !d.started) return;
  if (d.over === pickedEl) {
    const index = [...pickedEl.querySelectorAll('.role')].indexOf(d.li);
    pick(d.roleId, index);
  } else if (d.over === poolEl && d.fromPicked) {
    unpick(d.roleId);
  } else {
    render();
  }
}

function onCancel() {
  endDrag();
  drag = null;
  render();
}

// ---------- most needed ----------
const TIER_LABEL = { critical: 'Critical', minimum: 'Minimum', extra: 'Extra' };
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

async function loadNeeds() {
  let data;
  try { data = await api('/api/needs'); } catch { return; }
  const { summary, next } = data;
  const chip = (label, { filled, total }) => {
    const c = document.createElement('span');
    c.className = 'tier-chip' + (filled >= total ? ' done' : '');
    c.append(label + ' ');
    const b = document.createElement('b');
    b.textContent = `${filled}/${total}`;
    c.append(b);
    return c;
  };
  const chips = [chip('Critical', summary.critical), chip('Minimum engage', summary.minimum)];
  if (summary.extra.total) chips.push(chip('Extras', summary.extra));
  $('#needs-summary').replaceChildren(...chips);

  $('#needs-list').replaceChildren(...next.map((s) => {
    const li = document.createElement('li');
    const t = document.createElement('span');
    t.className = 'tier ' + s.tier;
    t.textContent = TIER_LABEL[s.tier];
    li.append(t, s.unlimited ? `${s.role} (any number)` : `${ordinal(s.n)} ${s.role}`);
    return li;
  }));
  if (!next.length) $('#needs-list').replaceChildren(Object.assign(document.createElement('li'), { textContent: 'Every slot is covered.' }));
  $('#needs').classList.remove('hidden');
}

// ---------- loading and submitting ----------
async function api(path, opts) {
  const res = await fetch(path, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

function applySubmission(sub) {
  $('#proxy').checked = !!sub.proxy;
  picked = sub.roles
    .filter((r) => roleById(r.roleId))
    .map((r) => ({
      roleId: r.roleId,
      modes: new Set((r.modes || []).filter((m) => roleById(r.roleId).modes.includes(m))),
      toon: r.toon || toons[r.roleId] || '',
    }))
    .map((p) => (p.modes.size ? p : { ...p, modes: defaultModes(roleById(p.roleId)) }));
  render();
}

async function checkExisting() {
  const name = playerEl.value.trim();
  loadedEl.textContent = '';
  setHasSubmission(false);
  if (!name) return;
  localStorage.setItem('vulak-player', name);
  try {
    const { submission } = await api('/api/submission?player=' + encodeURIComponent(name));
    if (!submission) return;
    setHasSubmission(true);
    const when = new Date(submission.updatedAt).toLocaleString();
    if (!picked.length) {
      applySubmission(submission);
      loadedEl.textContent = `Loaded what you submitted on ${when}. Submitting again replaces it.`;
    } else {
      loadedEl.textContent = `You already submitted as ${submission.player} on ${when}. Submitting again replaces it.`;
    }
  } catch { /* lookup is a convenience; ignore failures */ }
}

async function submit() {
  const player = playerEl.value.trim();
  if (!player) { setStatus('Enter your name first.', 'error'); playerEl.focus(); return; }
  if (!picked.length) { setStatus('Add at least one role.', 'error'); return; }
  const missing = picked.filter((p) => p.modes.has('me') && !String(p.toon || '').trim());
  if (missing.length) {
    pickedEl.querySelectorAll('.toon input').forEach((i) => { if (!i.value.trim()) i.classList.add('missing'); });
    setStatus(`Enter your toon name for ${missing.map((p) => roleById(p.roleId).name).join(', ')}.`, 'error');
    return;
  }
  const btn = $('#submit');
  btn.disabled = true;
  setStatus('Saving…');
  try {
    const { submission } = await api('/api/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        player,
        proxy: $('#proxy').checked,
        roles: picked.map((p) => ({ roleId: p.roleId, modes: [...p.modes], toon: p.modes.has('me') ? p.toon.trim() : undefined })),
      }),
    });
    localStorage.setItem('vulak-player', player);
    setHasSubmission(true);
    setStatus(`Saved ${submission.roles.length} role${submission.roles.length === 1 ? '' : 's'}.`, 'ok');
    $('#out').textContent = JSON.stringify(submission, null, 2);
    $('#result').classList.remove('hidden');
    console.log('Vulak submission', submission);
    loadNeeds();
  } catch (e) {
    setStatus(e.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

function setHasSubmission(v) {
  hasSubmission = v;
  $('#withdraw').classList.toggle('hidden', !v);
}

// Two clicks so a stray tap doesn't wipe a signup.
async function withdraw() {
  const btn = $('#withdraw');
  if (!btn.classList.contains('armed')) {
    btn.classList.add('armed');
    btn.textContent = 'Click again to remove your signup';
    btn._t = setTimeout(() => { btn.classList.remove('armed'); btn.textContent = 'Remove me from all roles'; }, 4000);
    return;
  }
  clearTimeout(btn._t);
  btn.classList.remove('armed');
  btn.textContent = 'Remove me from all roles';
  const player = playerEl.value.trim();
  try {
    await api('/api/submission?player=' + encodeURIComponent(player), { method: 'DELETE' });
    picked = [];
    render();
    setHasSubmission(false);
    loadedEl.textContent = '';
    $('#result').classList.add('hidden');
    setStatus(`Removed ${player} from all roles. You can sign up again any time.`, 'ok');
    loadNeeds();
  } catch (e) {
    setStatus(e.message, 'error');
  }
}

async function init() {
  try {
    ({ roles } = await api('/api/roles'));
  } catch (e) {
    setStatus('Could not load roles: ' + e.message, 'error');
    return;
  }
  render();
  playerEl.value = localStorage.getItem('vulak-player') || '';
  playerEl.addEventListener('change', checkExisting);
  $('#submit').addEventListener('click', submit);
  $('#withdraw').addEventListener('click', withdraw);
  if (playerEl.value) checkExisting();
  loadNeeds();
  setInterval(() => { if (!document.hidden) loadNeeds(); }, 30000);
}

init();
