// Public roster: every role, who fills each slot, and their toon or bot.

const $ = (sel) => document.querySelector(sel);
const me = (localStorage.getItem('vulak-player') || '').trim().toLowerCase();
const TIER_LABEL = { critical: 'Critical', minimum: 'Minimum', extra: 'Extra' };

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...children);
  return e;
}

function chip(label, { filled, total }) {
  return el('span', { className: 'tier-chip' + (filled >= total ? ' done' : '') }, label + ' ', el('b', { textContent: `${filled}/${total}` }));
}

function who(s) {
  if (s.mode === 'bot') return el('span', { className: 'who-bot', textContent: s.bot ? `Bot: ${s.bot}${s.botProxy ? ' (proxy)' : ''}` : 'Bot (name TBD)' });
  return el('span', { className: 'who-toon', textContent: s.toon || '?' });
}

function render(data) {
  const { roles, slots, bench, summary } = data;
  const chips = [chip('Critical', summary.critical), chip('Minimum engage', summary.minimum)];
  if (summary.extra.total) chips.push(chip('Extras', summary.extra));
  $('#summary').replaceChildren(...chips);

  const mine = [];
  const cards = roles.map((role) => {
    // Slots for this role in number order; open-ended roles show filled slots only.
    const list = slots.filter((s) => s.roleId === role.id).sort((a, b) => a.n - b.n)
      .filter((s) => s.player || !s.unlimited);
    const filled = list.filter((s) => s.player).length;
    const tbody = el('tbody');
    for (const s of list) {
      const isMine = me && s.player && s.player.toLowerCase() === me;
      if (isMine) mine.push(`${role.name}${s.mode === 'bot' ? ` on ${s.bot || 'a bot'}` : s.toon ? ` on ${s.toon}` : ''}`);
      tbody.append(el('tr', { className: (s.player ? '' : 'open') + (isMine ? ' mine' : '') },
        el('td', { className: 'n', textContent: `#${s.n}` }),
        el('td', {}, el('span', { className: 'tier ' + s.tier, textContent: TIER_LABEL[s.tier] })),
        el('td', { textContent: s.player || 'Open', style: s.player ? 'font-weight:600' : '' }),
        el('td', {}, s.player ? who(s) : ''),
      ));
    }
    if (!list.length) tbody.append(el('tr', { className: 'open' }, el('td', { colSpan: 4, textContent: 'Nobody yet' })));
    const countText = role.min ? `${filled} / ${role.min}` : `${filled}`;
    return el('section', { className: 'panel sheet-role' },
      el('h2', {}, role.name, el('span', { className: 'count ' + (filled < role.min ? 'short' : 'ok-count'), textContent: countText })),
      el('table', {}, tbody),
    );
  });
  $('#grid').replaceChildren(...cards);

  $('#bench-panel').classList.toggle('hidden', !bench.length);
  $('#bench').textContent = bench.join(', ');

  const mineMsg = $('#mine');
  if (me) {
    const onBench = bench.some((b) => b.toLowerCase() === me);
    mineMsg.textContent = mine.length ? `You're on: ${mine.join(', ')}.` : onBench ? "You're signed up but not placed yet." : '';
    mineMsg.className = 'msg ' + (mine.length ? 'ok' : 'muted');
  }
  $('#updated').textContent = 'Updated ' + new Date(data.generatedAt).toLocaleTimeString();
}

async function load() {
  try {
    const res = await fetch('/api/sheet');
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    render(await res.json());
  } catch (e) {
    $('#updated').textContent = 'Could not load: ' + e.message;
  }
}

$('#refresh').onclick = load;
setInterval(() => { if (!document.hidden) load(); }, 30000);
load();
