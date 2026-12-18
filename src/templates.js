// Saved priority orders ("templates").

// One fixed way of writing a priority order, so equal orders are equal strings:
// critical steps first, then extra, with keys in the same order.
export function stepsKey(steps) {
  const pick = (tier) => steps.filter((s) => s.tier === tier).map((s) => ({ tier, roleId: s.roleId, target: s.target ?? null }));
  return JSON.stringify([...pick('critical'), ...pick('extra')]);
}

// Steps whose role still exists. Templates can outlive a role the admin removed.
export function usableSteps(steps, roles) {
  const ids = new Set(roles.map((r) => r.id));
  return steps.filter((s) => ids.has(s.roleId));
}
