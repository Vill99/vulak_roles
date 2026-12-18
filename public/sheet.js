// Live sheet, plus the button that stamps it into the history.

import { ago, renderSheet } from './sheet-view.js';

const $ = (sel) => document.querySelector(sel);
const me = (localStorage.getItem('vulak-player') || '').trim().toLowerCase();
const RECENT = 24 * 3600; // seconds: warn when the last stamp is newer than this

async function api(path, opts) {
  const res = await fetch(path, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || `Request failed (${res.status})`), { status: res.status });
  return body;
}

function render(data) {
  const mine = renderSheet(data, me);
  const mineMsg = $('#mine');
  if (me) {
    const onBench = data.bench.some((b) => b.toLowerCase() === me);
    mineMsg.textContent = mine.length ? `You're on: ${mine.join(', ')}.` : onBench ? "You're signed up but not placed yet." : '';
    mineMsg.className = 'msg ' + (mine.length ? 'ok' : 'muted');
  }
  $('#updated').textContent = 'Updated ' + new Date(data.generatedAt).toLocaleTimeString();
}

async function load() {
  try {
    render(await api('/api/sheet'));
  } catch (e) {
    $('#updated').textContent = 'Could not load: ' + e.message;
  }
}

// ---------- stamping ----------
let lastId = 0; // newest stamp the player has been shown; the server refuses if there is a newer one

async function checkLast() {
  const { stamps } = await api('/api/stamps');
  const last = stamps[0];
  lastId = last ? last.id : 0;
  const warn = last && last.ageSeconds < RECENT;
  $('#stamp-warning').textContent = warn ? `This sheet was stamped ${ago(last.ageSeconds)}!` : '';
}

function stampMsg(text, kind = '') {
  $('#stamp-msg').replaceChildren(text);
  $('#stamp-msg').className = 'msg ' + kind;
}

$('#stamp').onclick = async () => {
  $('#stamp').disabled = true;
  stampMsg('');
  try {
    // Show what is about to be saved behind the question.
    await Promise.all([checkLast(), load()]);
    $('#stamp-error').textContent = '';
    $('#stamp-dialog').showModal();
  } catch (e) {
    stampMsg(e.message, 'error');
  } finally {
    $('#stamp').disabled = false;
  }
};

$('#stamp-no').onclick = () => $('#stamp-dialog').close();

$('#stamp-yes').onclick = async () => {
  $('#stamp-yes').disabled = true;
  $('#stamp-error').textContent = '';
  try {
    const { id } = await api('/api/stamps', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lastId }),
    });
    $('#stamp-dialog').close();
    const link = Object.assign(document.createElement('a'), { href: `/history#/${id}`, textContent: 'See it in the history' });
    stampMsg('Sheet stamped. ', 'ok');
    $('#stamp-msg').append(link);
  } catch (e) {
    $('#stamp-error').textContent = e.message;
    // Someone else got there first: update the warning and let the player decide again.
    if (e.status === 409) await checkLast().catch(() => {});
  } finally {
    $('#stamp-yes').disabled = false;
  }
};

$('#refresh').onclick = load;
setInterval(() => { if (!document.hidden) load(); }, 30000);
load();
