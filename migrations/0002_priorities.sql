-- DPS role: no minimum, but the next thing to fill once the priority list is done.
INSERT OR IGNORE INTO roles (id, name, min, modes, sort) VALUES ('dps', 'DPS', 0, 'me,bot', 14);

-- Ordered fill list used to decide which slots matter most.
-- tier: 'critical' (needed before anything can happen) or 'extra' (beyond the minimum engage).
-- Between the two, every role is topped up to its minimum automatically.
-- target: fill this role up to this many players; NULL means no limit.
CREATE TABLE priority_steps (
  sort    INTEGER PRIMARY KEY,
  tier    TEXT NOT NULL CHECK (tier IN ('critical', 'extra')),
  role_id TEXT NOT NULL,
  target  INTEGER
);

INSERT INTO priority_steps (sort, tier, role_id, target) VALUES
  (1,  'critical', 'brotheb',      1),
  (2,  'critical', 'da-monk',      2),
  (3,  'critical', 'ranger-bump',  1),
  (4,  'critical', 'generic-mage', 4),
  (5,  'critical', 'tank',         1),
  (6,  'critical', 'cleric',       10),
  (7,  'critical', 'shaman',       1),
  (8,  'critical', 'anchor',       1),
  (9,  'extra',    'generic-mage', 6),
  (10, 'extra',    'cleric',       13),
  (11, 'extra',    'paladin',      1),
  (12, 'extra',    'cleric',       14),
  (13, 'extra',    'cleric',       15),
  (14, 'extra',    'dps',          NULL);
