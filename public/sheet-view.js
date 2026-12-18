// Draws a sheet: every role, who fills each slot, and their toon or bot.
// Used by the live sheet and by stamped sheets in the history.

const TIER_LABEL = { critical: 'Critical', minimum: 'Minimum', extra: 'Extra' };

export function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...children);
  return e;
}

// "2 minutes ago"
export function ago(seconds) {
  const unit = (n, name) => `${n} ${name}${n === 1 ? '' : 's'} ago`;
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return unit(Math.floor(seconds / 60), 'minute');
  if (seconds < 86400) return unit(Math.floor(seconds / 3600), 'hour');
  return unit(Math.floor(seconds / 86400), 'day');
}

function chip(label, { filled, total }) {
  return el('span', { className: 'tier-chip' + (filled >= total ? ' done' : '') }, label + ' ', el('b', { textContent: `${filled}/${total}` }));
}

function who(s) {
  if (s.mode === 'bot') return el('span', { className: 'who-bot', textContent: s.bot ? `Bot: ${s.bot}${s.botProxy ? ' (proxy)' : ''}` : 'Bot (name TBD)' });
  return el('span', { className: 'who-toon', textContent: s.toon || '?' });
}

// Fills the #summary, #grid, #bench-panel and #bench elements. `me` is the lowercase name of the
// player to highlight; returns the slots they hold, as text.
export function renderSheet(data, me) {
  const $ = (sel) => document.querySelector(sel);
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
  return mine;
}
