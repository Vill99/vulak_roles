// Draws a sheet: the raid groups in summoning order, who fills each place, and their toon or bot.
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

// Returns a function naming a place: "Cleric 5", or just "Bard" when there is only one.
// The two Pillar Mages count as Mage 1 and 2, so the first of the other mages (generic-mage) is Mage 3.
export function labeller(roles, slots) {
  const names = new Map(roles.map((r) => [r.id, r.name]));
  const many = new Set(slots.filter((s) => s.n > 1).map((s) => s.roleId));
  return ({ roleId, n }) =>
    roleId === 'generic-mage' ? `Mage ${n + 2}` : names.get(roleId) + (many.has(roleId) || n > 1 ? ` ${n}` : '');
}

// Matches a sheet's slots to its groups. Returns {groups: [{name, rows}], rest}, where a row is
// {label, slot, tag, coth, order}. `order` is the place in that group's summoning order, null for
// those who start the group or must not be summoned. `rest` holds slots that no group has a place
// for: everyone placed there, and required ones still open.
export function arrange({ roles, slots, groups }) {
  const roleById = new Map(roles.map((r) => [r.id, r]));
  const key = (s) => `${s.roleId}#${s.n}`;
  const slotByKey = new Map(slots.map((s) => [key(s), s]));
  const name = labeller(roles, slots);
  const used = new Set();
  const out = groups.map((g) => {
    let order = 0;
    const rows = g.places.filter((p) => roleById.has(p.roleId)).map((p) => {
      used.add(key(p));
      return {
        label: name(p),
        slot: slotByKey.get(key(p)) || { roleId: p.roleId, n: p.n, player: null },
        tag: p.tag || null,
        coth: p.coth || null,
        order: p.coth ? null : ++order,
      };
    });
    return { name: g.name, rows };
  });
  const rest = slots
    .filter((s) => roleById.has(s.roleId) && !used.has(key(s)) && (s.player || s.tier !== 'extra'))
    .map((slot) => ({ label: name(slot), slot, tag: null, coth: null, order: null }));
  return { groups: out, rest };
}

// Where one player is, in words: ["Group 3 as Cleric 5 on Caraheal, CoTH #4"]. `me` is lowercase.
export function placesOf(arranged, me) {
  const on = (s) => (s.mode === 'bot' ? ` on ${s.bot || 'a bot'}` : s.toon ? ` on ${s.toon}` : '');
  const isMe = (r) => !!me && r.slot.player?.toLowerCase() === me;
  return [
    ...arranged.groups.flatMap((g) => g.rows.filter(isMe).map((r) =>
      r.coth === 'start' ? `then you start ${g.name}`
        : `${g.name} as ${r.label}${on(r.slot)}, ${r.coth === 'no' ? 'do NOT take a CoTH' : `CoTH #${r.order}`}`)),
    ...arranged.rest.filter(isMe).map((r) => `${r.label}${on(r.slot)}, no group yet`),
  ];
}

function groupCard(title, rows, me, hint) {
  const tbody = el('tbody');
  for (const { label, slot, tag, coth, order } of rows) {
    const isMine = me && slot.player?.toLowerCase() === me;
    const what = el('td', {}, label);
    if (tag) what.append(' ', el('span', { className: 'pill tag', textContent: tag }));
    if (coth === 'no') what.append(el('div', { className: 'no-coth', textContent: 'DO NOT COTH' }));
    if (coth === 'start') what.append(el('div', { className: 'starts', textContent: `Group begins once ${label} is CoTH'd` }));
    const player = el('td', {});
    if (slot.player) player.append(el('div', { style: 'font-weight:600', textContent: slot.player }), who(slot));
    else player.append('Open', slot.tier === 'critical' ? el('span', { className: 'tier critical', textContent: 'Critical', style: 'margin:0 0 0 6px' }) : '');
    tbody.append(el('tr', { className: (slot.player ? '' : 'open') + (isMine ? ' mine' : '') },
      el('td', { className: 'n', textContent: order ?? '' }), what, player));
  }
  const filled = rows.filter((r) => r.slot.player).length;
  return el('section', { className: 'panel sheet-role' },
    el('h2', {}, title, el('span', { className: 'count muted', textContent: `${filled} / ${rows.length}` })),
    hint ? el('p', { className: 'hint', textContent: hint }) : '',
    el('table', {}, tbody));
}

// Fills the #summary, #grid, #bench-panel and #bench elements. `me` is the lowercase name of the
// player to highlight; returns where they are, as a list of texts.
export function renderSheet(data, me) {
  const $ = (sel) => document.querySelector(sel);
  const { roles, slots, bench, summary } = data;
  const chips = [chip('Critical', summary.critical), chip('Minimum engage', summary.minimum)];
  if (summary.extra.total) chips.push(chip('Extras', summary.extra));
  $('#summary').replaceChildren(...chips);

  $('#bench-panel').classList.toggle('hidden', !bench.length);
  $('#bench').textContent = bench.join(', ');

  if (data.groups) {
    const arranged = arrange(data);
    const cards = arranged.groups.map((g) => groupCard(g.name, g.rows, me));
    if (arranged.rest.length) cards.push(groupCard('No group yet', arranged.rest, me, "Positions that aren't in any group."));
    $('#grid').replaceChildren(...cards);
    return placesOf(arranged, me);
  }

  // Sheets stamped before groups existed: one card per role.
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
  return mine;
}
