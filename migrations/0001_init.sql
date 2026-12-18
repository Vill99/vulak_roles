-- Roles players can sign up for. `modes` is a comma list of allowed modes: me, bot, or me,bot.
CREATE TABLE roles (
  id    TEXT PRIMARY KEY,
  name  TEXT NOT NULL,
  min   INTEGER NOT NULL DEFAULT 0,
  modes TEXT NOT NULL DEFAULT 'me,bot',
  sort  INTEGER NOT NULL DEFAULT 0
);

-- One row per player. `roles` is a JSON array of {rank, roleId, role, modes} in preference order.
CREATE TABLE submissions (
  player_key   TEXT PRIMARY KEY,
  player       TEXT NOT NULL,
  roles        TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

INSERT INTO roles (id, name, min, modes, sort) VALUES
  ('brotheb',      'Brotheb',      1,  'bot',    1),
  ('policoth',     'Policoth',     1,  'bot',    2),
  ('generic-mage', 'Generic Mage', 5,  'me,bot', 3),
  ('furious-war',  'Furious War',  12, 'me,bot', 4),
  ('cleric',       'Cleric',       12, 'me,bot', 5),
  ('oos-bard',     'OOS Bard',     1,  'me,bot', 6),
  ('da-monk',      'DA Monk',      2,  'me,bot', 7),
  ('ranger-bump',  'Ranger Bump',  2,  'me,bot', 8),
  ('tash-chanter', 'Tash Chanter', 1,  'me,bot', 9),
  ('shaman',       'Shaman',       2,  'me,bot', 10),
  ('tank',         'Tank',         2,  'me,bot', 11),
  ('paladin',      'Paladin',      0,  'me,bot', 12),
  ('anchor',       'Anchor',       2,  'me,bot', 13);
