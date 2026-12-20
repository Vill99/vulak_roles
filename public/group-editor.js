// The boxes of the admin Group Editor: one per raid group, plus a list of positions that aren't
// in a group. Positions drag between all of them.

import { grip, sortable } from './drag.js';
import { el, labeller } from './sheet-view.js';

const same = (a, b) => !!a && !!b && a.roleId === b.roleId && a.n === b.n;
const key = (p) => `${p.roleId}#${p.n}`;

// `removeBox(button, remove)` is called to confirm removing a group that still has people in it.
export function groupEditor(root, { onChange, removeBox }) {
  let roles = [], slots = [];
  let groups = [];         // [{start, places}], see src/groups.js
  let pool = [];           // positions not in any group
  let name = () => '';     // position -> "Cleric 5"
  let boxes = null;        // elements per group: {title, start, list, count}; null = draw them again
  const open = new Set();  // positions whose details (tag, no CoTH) are showing

  const newPoolList = () => el('ol', { className: 'list', ariaLabel: 'Not in a group' });
  let poolList = newPoolList();
  const grid = el('div', { className: 'group-boxes' });
  root.append(
    el('section', { className: 'group-pool' },
      el('h3', { className: 'sub', textContent: 'Not in a group' }),
      poolList),
    grid,
  );

  function changed() { render(); onChange(); }

  // Whether the priority order makes a slot for this position. Open-ended roles (DPS) have them all.
  function inOrder(p) {
    return slots.some((s) => s.roleId === p.roleId && (s.n === p.n || (s.unlimited && s.n <= p.n)));
  }

  // Everything the priority order has a slot for that no group has taken, in priority order. Open-ended roles
  // (DPS) offer their next number; using it brings up the one after.
  function findPool() {
    const used = new Set(groups.flatMap((g) => g.places.map(key)));
    // Roles in the order the priority order first needs them.
    const first = (r) => { const i = slots.findIndex((s) => s.roleId === r.id); return i < 0 ? Infinity : i; };
    return [...roles].sort((a, b) => first(a) - first(b)).flatMap((r) => {
      const own = slots.filter((s) => s.roleId === r.id).sort((a, b) => a.n - b.n);
      const free = own.filter((s) => !s.unlimited && !used.has(key(s))).map(({ roleId, n }) => ({ roleId, n }));
      const openEnded = own.find((s) => s.unlimited);
      if (openEnded) {
        let n = openEnded.n;
        while (used.has(key({ roleId: r.id, n }))) n++;
        free.push({ roleId: r.id, n });
      }
      return free;
    });
  }

  function poolRow(p) {
    return el('li', { className: 'role' }, grip(`Drag ${name(p)} into a group, or use the left and right arrow keys`),
      el('span', { className: 'name', textContent: name(p) }));
  }

  function placeRow(g, p, i, order) {
    const label = name(p);
    const more = el('button', { type: 'button', className: 'icon', textContent: '⋯', title: 'Tag and CoTH options', ariaLabel: `Options for ${label}`, ariaExpanded: String(open.has(key(p))) });
    more.onclick = () => {
      if (!open.delete(key(p))) open.add(key(p));
      render();
    };
    const del = el('button', { type: 'button', className: 'icon danger', textContent: '×', title: 'Take out of this group', ariaLabel: `Take ${label} out of this group` });
    del.onclick = () => { g.places.splice(i, 1); changed(); };
    const text = el('span', { className: 'name' }, label);
    if (!inOrder(p)) text.append(el('span', { className: 'not-in-order', textContent: ' not in the priority order', title: "The priority order in use has no slot for this position, so nobody will be put here" }));
    const pill = el('span', { className: 'pill tag', textContent: p.tag || '', hidden: !p.tag });
    text.append(' ', pill);
    if (p.coth === 'no') text.append(el('span', { className: 'no-coth', textContent: ' DO NOT COTH' }));
    const row = el('li', { className: 'role' },
      grip(`Drag ${label}, or use the arrow keys`),
      el('span', { className: 'order', textContent: order ?? '–' }),
      text, more, del);
    if (open.has(key(p))) {
      const tag = el('input', { type: 'text', value: p.tag || '', maxLength: 30, placeholder: 'e.g. Anchor 3' });
      // Update the pill in place: a redraw would take the focus out of this box.
      tag.oninput = () => {
        const value = tag.value.trim();
        if (value) p.tag = value;
        else delete p.tag;
        pill.textContent = value;
        pill.hidden = !value;
        onChange();
      };
      const no = el('input', { type: 'checkbox', checked: p.coth === 'no' });
      no.onchange = () => { if (no.checked) p.coth = 'no'; else delete p.coth; changed(); };
      row.append(el('div', { className: 'place-options' }, el('label', {}, 'Tag ', tag), el('label', {}, no, ' Do not CoTH')));
    }
    return row;
  }

  // Who can begin a group: the mages in other groups, since they do the summoning.
  function startOptions(g) {
    const others = groups.filter((x) => x !== g).flatMap((x) => x.places);
    const mages = others.filter((p) => /mage/i.test(roles.find((r) => r.id === p.roleId)?.name || ''));
    const list = mages.map((p) => ({ place: { roleId: p.roleId, n: p.n }, text: name(p) }));
    if (g.start && !mages.some((p) => same(p, g.start))) {
      const elsewhere = others.some((p) => same(p, g.start));
      list.push({ place: g.start, text: name(g.start) + (elsewhere ? '' : ' (not in another group!)') });
    }
    return list;
  }

  function buildBoxes() {
    boxes = groups.map(() => ({
      title: el('h3', {}),
      count: el('span', { className: 'muted' }),
      remove: el('button', { type: 'button', className: 'icon danger', textContent: 'Remove' }),
      start: el('select', {}),
      list: el('ol', { className: 'list' }),
    }));
    const add = el('button', { type: 'button', className: 'add-box', textContent: '+ Add group' });
    add.onclick = () => { groups.push({ start: null, places: [] }); changed(); };
    grid.replaceChildren(
      ...boxes.map((b) => el('section', { className: 'group-box' },
        el('div', { className: 'group-head' }, b.title, b.count, b.remove),
        el('label', { className: 'begins' }, 'Begins once CoTH\'d: ', b.start),
        b.list)),
      add,
    );
    // sortable() adds listeners to the lists it is given, so each rebuild needs a fresh pool list.
    const fresh = newPoolList();
    poolList.replaceWith(fresh);
    poolList = fresh;
    sortable([poolList, ...boxes.map((b) => b.list)], drop);
  }

  function drop(from, to) {
    const at = (list) => boxes.findIndex((b) => b.list === list); // -1 = not in a group
    const a = at(from.list), b = at(to.list);
    if ((a === b && from.index === to.index) || (a < 0 && b < 0)) { render(); return; }
    let place;
    if (a < 0) {
      place = { ...pool[from.index] };
      if (place.roleId === 'anchor') place.coth = 'no';
    } else [place] = groups[a].places.splice(from.index, 1);
    if (b >= 0) groups[b].places.splice(to.index, 0, place);
    changed();
  }

  const note = (text) => el('li', { className: 'empty', textContent: text });

  function render() {
    if (boxes?.length !== groups.length) buildBoxes();
    name = labeller(roles, slots);
    pool = findPool();
    poolList.replaceChildren(...pool.map(poolRow));
    if (!pool.length) poolList.append(note('Everyone has a group.'));
    groups.forEach((g, i) => {
      const b = boxes[i];
      let order = 0;
      b.title.textContent = `Group ${i + 1}`;
      b.count.textContent = `${g.places.length}`;
      b.list.ariaLabel = `Group ${i + 1}`;
      b.list.replaceChildren(...g.places.map((p, k) => placeRow(g, p, k, p.coth === 'no' ? null : ++order)));
      if (!g.places.length) b.list.append(note('Drag positions here.'));

      const options = startOptions(g);
      b.start.replaceChildren(
        el('option', { value: '', textContent: 'nobody in particular' }),
        ...options.map((o) => el('option', { value: key(o.place), textContent: o.text, selected: same(o.place, g.start) })));
      b.start.onchange = () => {
        g.start = options.find((o) => key(o.place) === b.start.value)?.place || null;
        changed();
      };

      b.remove.ariaLabel = `Remove group ${i + 1}`;
      const remove = () => { groups.splice(groups.indexOf(g), 1); boxes = null; changed(); };
      b.remove.onclick = () => (g.places.length ? removeBox(b.remove, remove) : remove());
    });
  }

  return {
    get: () => groups,
    set(layout, newRoles, newSlots) {
      groups = structuredClone(layout);
      roles = newRoles;
      slots = newSlots;
      render();
    },
  };
}
