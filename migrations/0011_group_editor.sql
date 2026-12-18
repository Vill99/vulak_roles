-- Raid groups move from code to the database so the Group Editor can change them.
-- A layout is compact JSON, one entry per group: {start, places}. See src/groups.js.
CREATE TABLE group_templates (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  name    TEXT NOT NULL COLLATE NOCASE UNIQUE,
  layout  TEXT NOT NULL UNIQUE,
  starred INTEGER NOT NULL DEFAULT 0,
  sort    INTEGER NOT NULL DEFAULT 0
);

-- One row: the layout the sheet uses.
CREATE TABLE live_groups (
  id     INTEGER PRIMARY KEY CHECK (id = 1),
  layout TEXT NOT NULL
);

-- The 7 groups as before, plus Furious War 13 and Cleric 3, 8, 13 in Group 6,
-- and Furious War 14 and Cleric 4, 9, 14 in Group 7.
INSERT INTO group_templates (name, layout, starred, sort) VALUES ('Default', '[{"start":null,"places":[{"roleId":"pillar-mage","n":1},{"roleId":"da-monk","n":1},{"roleId":"ranger-bump","n":1},{"roleId":"safety-mage","n":1},{"roleId":"furious-war","n":1},{"roleId":"furious-war","n":3},{"roleId":"furious-war","n":8},{"roleId":"furious-war","n":15},{"roleId":"anchor","n":1,"coth":"no"}]},{"start":null,"places":[{"roleId":"pillar-mage","n":2},{"roleId":"da-monk","n":2},{"roleId":"generic-mage","n":1},{"roleId":"ranger-bump","n":2},{"roleId":"furious-war","n":2},{"roleId":"furious-war","n":4},{"roleId":"furious-war","n":9},{"roleId":"furious-war","n":16},{"roleId":"anchor","n":2,"coth":"no"}]},{"start":{"roleId":"generic-mage","n":1},"places":[{"roleId":"generic-mage","n":2},{"roleId":"generic-mage","n":3},{"roleId":"furious-war","n":5},{"roleId":"furious-war","n":10},{"roleId":"tank","n":1},{"roleId":"cleric","n":5},{"roleId":"cleric","n":10,"tag":"Anchor 3"}]},{"start":{"roleId":"generic-mage","n":2},"places":[{"roleId":"generic-mage","n":4},{"roleId":"furious-war","n":6},{"roleId":"furious-war","n":11},{"roleId":"cleric","n":1},{"roleId":"cleric","n":6},{"roleId":"cleric","n":11,"tag":"Anchor 4"},{"roleId":"cleric","n":15}]},{"start":{"roleId":"generic-mage","n":3},"places":[{"roleId":"furious-war","n":7},{"roleId":"furious-war","n":12},{"roleId":"cleric","n":2},{"roleId":"cleric","n":7},{"roleId":"cleric","n":12,"tag":"Anchor 5"},{"roleId":"tank","n":2},{"roleId":"shaman","n":1}]},{"start":{"roleId":"generic-mage","n":4},"places":[{"roleId":"generic-mage","n":5},{"roleId":"furious-war","n":13},{"roleId":"cleric","n":3},{"roleId":"cleric","n":8},{"roleId":"cleric","n":13},{"roleId":"tash-chanter","n":1}]},{"start":{"roleId":"generic-mage","n":5},"places":[{"roleId":"furious-war","n":14},{"roleId":"cleric","n":4},{"roleId":"cleric","n":9},{"roleId":"cleric","n":14},{"roleId":"paladin","n":1},{"roleId":"oos-bard","n":1},{"roleId":"shaman","n":2}]}]', 1, 1);

INSERT INTO live_groups (id, layout) SELECT 1, layout FROM group_templates WHERE name = 'Default';
