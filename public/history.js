// Stamped sheets: the list, or one sheet when its id is in the address (/history#/3).

import { ago, el, renderSheet } from './sheet-view.js';

const $ = (sel) => document.querySelector(sel);
const me = (localStorage.getItem('vulak-player') || '').trim().toLowerCase();
const when = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'full', timeStyle: 'short' });

async function api(path) {
  const res = await fetch(path);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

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

window.addEventListener('hashchange', show);
show();
