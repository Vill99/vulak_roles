// Raid groups: which slot goes in which group, in the order they are summoned
// (CoTH = Call of the Hero). Edited in the admin Group Editor.
//
// A layout is a list of groups: {start, places}.
//   start   {roleId, n} or null: the group begins once this player, who is summoned in another
//           group, has arrived
//   places  [{roleId, n, tag?, coth?}] in summoning order. `tag` is an extra job ("Anchor 3"),
//           coth 'no' means they must not be summoned

const place = ({ roleId, n }) => ({ roleId, n });

// One fixed way of writing a layout, so equal layouts are equal strings.
export function layoutKey(groups) {
  return JSON.stringify(groups.map((g) => ({
    start: g.start ? place(g.start) : null,
    places: g.places.map((p) => ({ ...place(p), ...(p.tag ? { tag: p.tag } : {}), ...(p.coth ? { coth: p.coth } : {}) })),
  })));
}

// The layout without roles the admin has removed.
export function usableLayout(groups, roles) {
  const ids = new Set(roles.map((r) => r.id));
  return groups.map((g) => ({
    start: g.start && ids.has(g.start.roleId) ? g.start : null,
    places: g.places.filter((p) => ids.has(p.roleId)),
  }));
}

// What the sheet (and a stamp) holds: named groups, with the starter as the first place.
export function sheetGroups(groups) {
  return groups.map((g, i) => ({
    name: `Group ${i + 1}`,
    places: [...(g.start ? [{ ...g.start, coth: 'start' }] : []), ...g.places],
  }));
}
