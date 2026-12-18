// Live role assignment.
//
// 1. Build an ordered list of slots: the critical steps, then every role topped up
//    to its minimum, then the extra steps. A step "Cleric up to 10" adds Cleric
//    slots #1..#10 (minus any already added earlier).
// 2. Fill slots in that order as a max-flow problem:
//      source -> slot -> player -> sink               (player plays their own toon,
//                                                       or the role has unlimited bots)
//      source -> slot -> bot pool (cap = #bots) -> player -> sink   (player plays a named bot)
//    Each new slot is kept only if an augmenting path exists. Augmenting can move
//    already-placed players, but never empties a filled slot, so the filled set is
//    the best possible in priority order.
// 3. Swap pairs of placed players when both like the swapped roles better overall.
// 4. Hand out specific bot names and number the slots.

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

// Small residual graph with DFS augmenting paths.
class Flow {
  constructor() { this.adj = []; this.edges = []; }
  node() { this.adj.push([]); return this.adj.length - 1; }
  edge(u, v, cap, meta = null) {
    this.edges.push({ to: v, cap, meta }, { to: u, cap: 0, meta: null });
    this.adj[u].push(this.edges.length - 2);
    this.adj[v].push(this.edges.length - 1);
    return this.edges.length - 2;
  }
  augment(u, t, seen, order) {
    if (u === t) return true;
    seen.add(u);
    for (const e of order(u, this.adj[u])) {
      const ed = this.edges[e];
      if (ed.cap > 0 && !seen.has(ed.to) && this.augment(ed.to, t, seen, order)) {
        ed.cap -= 1;
        this.edges[e ^ 1].cap += 1;
        return true;
      }
    }
    return false;
  }
  flowOn(e) { return this.edges[e ^ 1].cap; }
}

export function assign(roles, steps, submissions) {
  const roleById = new Map(roles.map((r) => [r.id, r]));
  const players = submissions.map((s) => ({
    name: s.player,
    prefs: new Map(s.roles.filter((r) => roleById.has(r.roleId)).map((r) => [r.roleId, r])),
  }));
  const slots = buildSlots(roles, steps, players.length);
  const botNames = (r) => roleById.get(r)?.bots || [];
  const capped = (r) => botNames(r).length > 0;
  const accepts = (p, r, mode) => !!players[p].prefs.get(r)?.modes.includes(mode);
  const rank = (p, r) => players[p].prefs.get(r)?.rank ?? Infinity;

  // ---- build the network ----
  const g = new Flow();
  const S = g.node(), T = g.node();
  const pNode = players.map(() => g.node());
  const pSink = pNode.map((n) => g.edge(n, T, 1));

  const pool = new Map(); // roleId -> pool entry node
  for (const r of roles) {
    if (!capped(r.id)) continue;
    const inN = g.node(), outN = g.node();
    g.edge(inN, outN, botNames(r.id).length);
    players.forEach((_, p) => { if (accepts(p, r.id, 'bot')) g.edge(outN, pNode[p], 1, { kind: 'bot', roleId: r.id, p }); });
    pool.set(r.id, inN);
  }

  const slotNode = slots.map((s) => {
    const n = g.node();
    players.forEach((_, p) => {
      // Capped roles: direct edge only for own toon. Uncapped: any accepted mode.
      const ok = capped(s.roleId) ? accepts(p, s.roleId, 'me') : players[p].prefs.has(s.roleId);
      if (ok) g.edge(n, pNode[p], 1, { kind: 'direct', p });
    });
    if (pool.has(s.roleId)) g.edge(n, pool.get(s.roleId), 1, { kind: 'pool' });
    return n;
  });
  const slotOfNode = new Map(slotNode.map((n, i) => [n, i]));

  // From a slot: bench players first, then by how highly they ranked the role; bot pool last.
  const isFree = (p) => g.edges[pSink[p]].cap > 0;
  const order = (u, edges) => {
    const si = slotOfNode.get(u);
    if (si === undefined) return edges;
    const r = slots[si].roleId;
    const key = (e) => {
      const m = g.edges[e].meta;
      if (!m) return [3, 0];
      if (m.kind === 'pool') return [2, 0];
      return [isFree(m.p) ? 0 : 1, rank(m.p, r)];
    };
    return [...edges].sort((a, b) => { const ka = key(a), kb = key(b); return ka[0] - kb[0] || ka[1] - kb[1]; });
  };

  const slotSrc = slotNode.map((n) => g.edge(S, n, 0));
  for (let si = 0; si < slots.length; si++) {
    g.edges[slotSrc[si]].cap = 1;
    if (!g.augment(S, T, new Set(), order)) g.edges[slotSrc[si]].cap = 0;
  }

  // ---- read the flow back: player -> {roleId, mode} ----
  const placed = new Array(players.length).fill(null);
  g.edges.forEach((ed, e) => {
    const m = ed.meta;
    if (!m || m.kind === 'pool' || g.flowOn(e) === 0) return;
    if (m.kind === 'bot') placed[m.p] = { roleId: m.roleId, mode: 'bot' };
  });
  slotNode.forEach((n, si) => {
    for (const e of g.adj[n]) {
      const m = g.edges[e].meta;
      if (m?.kind === 'direct' && g.flowOn(e) > 0) {
        const r = slots[si].roleId;
        placed[m.p] = { roleId: r, mode: accepts(m.p, r, 'me') ? 'me' : 'bot' };
      }
    }
  });

  // ---- bot bookkeeping ----
  const botUse = new Map();
  const freeBots = (r) => (capped(r) ? botNames(r).length - (botUse.get(r) || 0) : Infinity);
  const use = (r, d) => botUse.set(r, (botUse.get(r) || 0) + d);
  placed.forEach((pl, p) => {
    if (!pl) return;
    // Someone who'll play either way uses their own toon and frees the bot.
    if (pl.mode === 'bot' && accepts(p, pl.roleId, 'me')) pl.mode = 'me';
    if (pl.mode === 'bot') use(pl.roleId, 1);
  });
  const modeFor = (p, r) => (accepts(p, r, 'me') ? 'me' : accepts(p, r, 'bot') && freeBots(r) > 0 ? 'bot' : null);

  // ---- preference swaps (same roles stay filled) ----
  for (let pass = 0, changed = true; changed && pass < 50; pass++) {
    changed = false;
    for (let a = 0; a < players.length; a++) {
      for (let b = a + 1; b < players.length; b++) {
        const A = placed[a], B = placed[b];
        if (!A || !B || A.roleId === B.roleId) continue;
        if (!players[a].prefs.has(B.roleId) || !players[b].prefs.has(A.roleId)) continue;
        if (rank(a, B.roleId) + rank(b, A.roleId) >= rank(a, A.roleId) + rank(b, B.roleId)) continue;
        // Release their bots, then see whether both can take the other's role.
        if (A.mode === 'bot') use(A.roleId, -1);
        if (B.mode === 'bot') use(B.roleId, -1);
        const ma = modeFor(a, B.roleId);
        if (ma === 'bot') use(B.roleId, 1);
        const mb = ma && modeFor(b, A.roleId);
        if (ma && mb) {
          if (mb === 'bot') use(A.roleId, 1);
          placed[a] = { roleId: B.roleId, mode: ma };
          placed[b] = { roleId: A.roleId, mode: mb };
          changed = true;
        } else {
          if (ma === 'bot') use(B.roleId, -1);
          if (A.mode === 'bot') use(A.roleId, 1);
          if (B.mode === 'bot') use(B.roleId, 1);
        }
      }
    }
  }

  // ---- number slots and hand out bot names ----
  const filledByRole = new Map(); // roleId -> filled slot indices
  slotSrc.forEach((e, si) => {
    if (g.flowOn(e) === 0) return;
    const r = slots[si].roleId;
    if (!filledByRole.has(r)) filledByRole.set(r, []);
    filledByRole.get(r).push(si);
  });
  const out = slots.map((s) => ({ ...s, player: null }));
  for (const [r, sis] of filledByRole) {
    const who = players.map((_, p) => p).filter((p) => placed[p]?.roleId === r).sort((x, y) => rank(x, r) - rank(y, r));
    const names = [...botNames(r)];
    sis.sort((x, y) => slots[x].n - slots[y].n).forEach((si, k) => {
      const p = who[k];
      if (p === undefined) return;
      const pref = players[p].prefs.get(r);
      const mode = placed[p].mode;
      Object.assign(out[si], {
        player: players[p].name,
        rank: pref.rank,
        mode,
        toon: mode === 'me' ? pref.toon || null : null,
        bot: mode === 'bot' ? names.shift() ?? null : null,
      });
    });
  }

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
    bench: players.filter((_, p) => !placed[p]).map((p) => p.name),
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
