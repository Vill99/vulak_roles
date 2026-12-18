// Live role assignment.
//
// 1. Build an ordered list of slots: the critical steps, then every role topped up
//    to its minimum, then the extra steps. A step "Cleric up to 10" adds Cleric
//    slots #1..#10 (minus any already added earlier).
// 2. Fill slots in that order with augmenting paths (Kuhn's algorithm). A later
//    slot may move already-placed players around, but a filled slot never ends up
//    empty, so the set of filled slots is the best possible in priority order.
// 3. Swap pairs of placed players when both like the swapped roles better overall,
//    so people get higher-ranked choices without changing which slots are filled.

export function buildSlots(roles, steps, playerCount) {
  const byId = new Map(roles.map((r) => [r.id, r]));
  const made = new Map(); // roleId -> highest slot number created so far
  const slots = [];
  const add = (roleId, target, tier) => {
    const role = byId.get(roleId);
    if (!role) return;
    const unlimited = target == null;
    // An open-ended step can't use more slots than there are players (+1 so it still shows as needed).
    const limit = unlimited ? playerCount + 1 : target;
    for (let n = (made.get(roleId) || 0) + 1; n <= limit; n++) {
      slots.push({ roleId, role: role.name, n, tier, unlimited });
    }
    made.set(roleId, Math.max(made.get(roleId) || 0, limit));
  };
  for (const s of steps) if (s.tier === 'critical') add(s.roleId, s.target, 'critical');
  for (const r of roles) add(r.id, r.min, 'minimum');
  for (const s of steps) if (s.tier === 'extra') add(s.roleId, s.target, 'extra');
  return slots;
}

export function assign(roles, steps, submissions) {
  const roleIds = new Set(roles.map((r) => r.id));
  const players = submissions.map((s) => ({
    name: s.player,
    prefs: new Map(s.roles.filter((r) => roleIds.has(r.roleId)).map((r) => [r.roleId, r])),
  }));
  const slots = buildSlots(roles, steps, players.length);
  const slotPlayer = new Array(slots.length).fill(-1);
  const playerSlot = new Array(players.length).fill(-1);
  const rank = (p, roleId) => players[p].prefs.get(roleId)?.rank ?? Infinity;

  // Candidates for each role, most eager first.
  const cands = new Map();
  for (const r of roles) {
    cands.set(
      r.id,
      players.map((_, i) => i).filter((i) => players[i].prefs.has(r.id)).sort((a, b) => rank(a, r.id) - rank(b, r.id))
    );
  }

  function tryFill(si, seen) {
    const list = cands.get(slots[si].roleId) || [];
    // Prefer someone on the bench before moving anyone who is already placed.
    for (const p of list) {
      if (seen.has(p) || playerSlot[p] !== -1) continue;
      seen.add(p);
      slotPlayer[si] = p;
      playerSlot[p] = si;
      return true;
    }
    for (const p of list) {
      if (seen.has(p)) continue;
      seen.add(p);
      if (tryFill(playerSlot[p], seen)) {
        slotPlayer[si] = p;
        playerSlot[p] = si;
        return true;
      }
    }
    return false;
  }

  for (let si = 0; si < slots.length; si++) tryFill(si, new Set());

  // Improve preferences with pairwise swaps (same slots stay filled).
  for (let pass = 0, changed = true; changed && pass < 50; pass++) {
    changed = false;
    for (let a = 0; a < players.length; a++) {
      for (let b = a + 1; b < players.length; b++) {
        const sa = playerSlot[a], sb = playerSlot[b];
        if (sa === -1 || sb === -1) continue;
        const ra = slots[sa].roleId, rb = slots[sb].roleId;
        if (ra === rb || !players[a].prefs.has(rb) || !players[b].prefs.has(ra)) continue;
        if (rank(a, rb) + rank(b, ra) < rank(a, ra) + rank(b, rb)) {
          playerSlot[a] = sb; playerSlot[b] = sa;
          slotPlayer[sa] = b; slotPlayer[sb] = a;
          changed = true;
        }
      }
    }
  }

  const out = slots.map((s, i) => {
    const p = slotPlayer[i];
    if (p === -1) return { ...s, player: null };
    const pref = players[p].prefs.get(s.roleId);
    return { ...s, player: players[p].name, rank: pref.rank, modes: pref.modes };
  });

  const count = (pred) => {
    const list = out.filter(pred);
    return { filled: list.filter((s) => s.player).length, total: list.length };
  };
  const summary = {
    critical: count((s) => s.tier === 'critical'),
    // Minimum engage = critical slots plus everything topped up to its minimum.
    minimum: count((s) => s.tier !== 'extra'),
    extra: count((s) => s.tier === 'extra' && !s.unlimited),
  };

  return {
    slots: out,
    bench: players.filter((_, i) => playerSlot[i] === -1).map((p) => p.name),
    summary,
  };
}

// What the signup page shows: progress per tier and the next unfilled slots in priority order.
export function needs(result, limit = 6) {
  return {
    summary: result.summary,
    next: result.slots
      .filter((s, i, all) => !s.player && !(s.unlimited && all.slice(0, i).some((o) => o.roleId === s.roleId && !o.player)))
      .slice(0, limit)
      .map(({ roleId, role, n, tier, unlimited }) => ({ roleId, role, n, tier, unlimited })),
  };
}
