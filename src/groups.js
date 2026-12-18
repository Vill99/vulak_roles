// Raid groups: which slot goes in which group, in the order they are summoned
// (CoTH = Call of the Hero).
//
// Each entry is a role id and slot number, plus optionally:
//   label  shown instead of "Role N"
//   tag    an extra job, e.g. "Anchor 3"
//   coth   'start': already summoned in an earlier group, and this group begins once they are
//          'no':    must not be summoned

const s = (roleId, n, extra = {}) => ({ roleId, n, ...extra });
const fw = (n) => s('furious-war', n);
const cleric = (n, tag) => s('cleric', n, tag ? { tag } : {});
// The two Pillar Mages count as Mage 1 and Mage 2, so the first Generic Mage is Mage 3.
const mage = (n, extra = {}) => s('generic-mage', n - 2, { label: `Mage ${n}`, ...extra });
const starts = (n) => mage(n, { coth: 'start' });
const anchor = (n) => s('anchor', n, { coth: 'no' });

export const GROUPS = [
  [s('pillar-mage', 1), s('da-monk', 1), s('ranger-bump', 1), s('safety-mage', 1), fw(1), fw(3), fw(8), fw(15), anchor(1)],
  [s('pillar-mage', 2), s('da-monk', 2), mage(3), s('ranger-bump', 2), fw(2), fw(4), fw(9), fw(16), anchor(2)],
  [starts(3), mage(4), mage(5), fw(5), fw(10), s('tank', 1), cleric(5), cleric(10, 'Anchor 3')],
  [starts(4), mage(6), fw(6), fw(11), cleric(1), cleric(6), cleric(11, 'Anchor 4'), cleric(15)],
  [starts(5), fw(7), fw(12), cleric(2), cleric(7), cleric(12, 'Anchor 5'), s('tank', 2), s('shaman', 1)],
  [starts(6), mage(7), s('tash-chanter', 1)],
  [starts(7), s('paladin', 1), s('oos-bard', 1), s('shaman', 2)],
].map((places, i) => ({ name: `Group ${i + 1}`, places }));
