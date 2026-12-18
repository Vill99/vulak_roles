// Stamped sheets: the list, or one sheet when its id is in the address (/history#/3).

import { ago, el, renderSheet } from './sheet-view.js';

const $ = (sel) => document.querySelector(sel);
const me = (localStorage.getItem('vulak-player') || '').trim().toLowerCase();
const when = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'full', timeStyle: 'short' });

async function api(path, opts) {
  const res = await fetch(path, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || `Request failed (${res.status})`), { status: res.status });
  return body;
}

let openStamp = null; // the stamped sheet on screen: {id, stampedAt}

async function show() {
  const hash = location.hash;
  const id = hash.match(/^#\/(\d+)$/)?.[1];
  $('#status').textContent = '';
  $('#list-panel').classList.toggle('hidden', !!id);
  $('#stamp-view').classList.add('hidden');
  try {
    const data = await api(id ? '/api/stamps/' + id : '/api/stamps');
    if (location.hash !== hash) return; // moved on while loading
    if (id) {
      openStamp = data;
      $('#stamp-when').textContent = when(data.stampedAt);
      renderSheet(data.sheet, me);
      $('#stamp-view').classList.remove('hidden');
      return;
    }
    $('#stamps').replaceChildren(...data.stamps.map((s) => el('tr', {},
      el('td', {}, el('a', { href: '#/' + s.id, className: 'small-link', textContent: when(s.stampedAt) }),
        el('span', { className: 'muted', textContent: ` (${ago(s.ageSeconds)})` })),
      el('td', { className: 'num', textContent: s.players }),
    )));
    if (!data.stamps.length) $('#stamps').append(el('tr', {}, el('td', { colSpan: 2, className: 'muted', textContent: 'Nothing stamped yet. Use "Stamp sheet" on the Sheet page at each engage.' })));
  } catch (e) {
    $('#status').textContent = e.message;
    $('#status').className = 'msg error';
    if (id) $('#list-panel').classList.remove('hidden');
  }
}

// ---------- deleting (admins) ----------
// Uses the password from the admin page when signed in there in this tab, otherwise asks for it.
const SAVED = 'vulak-admin';

function askPassword(ask) {
  $('#delete-password').classList.toggle('hidden', !ask);
  $('#delete-password').required = ask;
  $('#delete-password').value = '';
  if (ask) $('#delete-password').focus();
}

$('#delete').onclick = () => {
  $('#delete-when').textContent = when(openStamp.stampedAt);
  $('#delete-error').textContent = '';
  $('#delete-dialog').showModal();
  askPassword(!sessionStorage.getItem(SAVED));
};

$('#delete-no').onclick = () => $('#delete-dialog').close();

$('#delete-form').onsubmit = async (e) => {
  e.preventDefault();
  const password = sessionStorage.getItem(SAVED) || $('#delete-password').value;
  $('#delete-yes').disabled = true;
  $('#delete-error').textContent = '';
  try {
    await api('/api/admin/stamps/' + openStamp.id, { method: 'DELETE', headers: { 'X-Admin-Password': password } });
    sessionStorage.setItem(SAVED, password);
    $('#delete-dialog').close();
    location.hash = ''; // back to the list
  } catch (err) {
    $('#delete-error').textContent = err.message;
    if (err.status === 401) {
      sessionStorage.removeItem(SAVED);
      askPassword(true);
    }
  } finally {
    $('#delete-yes').disabled = false;
  }
};

window.addEventListener('hashchange', show);
show();
