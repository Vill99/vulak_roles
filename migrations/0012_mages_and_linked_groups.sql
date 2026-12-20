-- 1. Generic Mage and Safety Mage become one role, Mage, so a bot like Wilhelme can be either.
--    Which mage is the safety one is now a tag in the groups. The role keeps the id generic-mage.
-- 2. OOS Bard is now just Bard.
-- 3. A bot name per player and role, for roles without a bot list (like Anchor), set by an admin.
-- 4. Group templates may hold the same layout under two names.
--
-- Numbers used below (table _mage), from the data as it is now:
--   gmin, smin  the two minimums
--   a           Generic Mage slots made before the first Safety Mage slot, by the live order
--   s           how many Safety Mage slots there are

-- Priority orders, live and saved. "Generic Mage up to N" becomes "Mage up to N + the Safety Mages
-- made before it", and "Safety Mage up to N" becomes "Mage up to N + the Generic Mages made before it".
-- Extra steps come after every role is topped up to its minimum, so the minimums count there.
CREATE TABLE _orders (id INTEGER PRIMARY KEY, steps TEXT);
INSERT INTO _orders SELECT id, steps FROM priority_templates;
INSERT INTO _orders (id, steps)
SELECT 0, json_group_array(json(step)) FROM (
  SELECT json_object('tier', tier, 'roleId', role_id, 'target', target) AS step
  FROM priority_steps ORDER BY tier = 'extra', sort);

CREATE TABLE _mage (gmin INTEGER, smin INTEGER, a INTEGER, s INTEGER);
INSERT INTO _mage (gmin, smin, s)
SELECT COALESCE((SELECT min FROM roles WHERE id = 'generic-mage'), 0),
       COALESCE((SELECT min FROM roles WHERE id = 'safety-mage'), 0),
       MAX(COALESCE((SELECT min FROM roles WHERE id = 'safety-mage'), 0),
           COALESCE((SELECT MAX(target) FROM priority_steps WHERE role_id = 'safety-mage'), 0));
-- a: the largest Generic Mage step before the first Safety Mage step in the live order, and the
-- Generic Mage minimum too unless that first step is critical (minimums come after critical steps).
WITH live AS (
  SELECT key AS k, json_extract(value, '$.tier') AS tier, json_extract(value, '$.roleId') AS rid,
         COALESCE(json_extract(value, '$.target'), 999) AS tgt
  FROM json_each((SELECT steps FROM _orders WHERE id = 0))
), first AS (
  SELECT k, tier FROM live WHERE rid = 'safety-mage'
  UNION ALL SELECT 1000000, 'extra'
  ORDER BY k LIMIT 1
)
UPDATE _mage SET a = MAX(
  COALESCE((SELECT MAX(tgt) FROM live WHERE rid = 'generic-mage' AND k < (SELECT k FROM first)), 0),
  CASE WHEN (SELECT tier FROM first) = 'critical' THEN 0 ELSE gmin END);

UPDATE _orders SET steps = (
  SELECT json_group_array(json(step)) FROM (
    SELECT json_object('tier', tier,
             'roleId', CASE rid WHEN 'safety-mage' THEN 'generic-mage' ELSE rid END,
             'target', CASE
               WHEN rid NOT IN ('generic-mage', 'safety-mage') OR tgt IS NULL THEN tgt
               WHEN rid = 'generic-mage' THEN NULLIF(MIN(1000000, tgt + MAX(s0, CASE WHEN tier = 'extra' THEN (SELECT smin FROM _mage) ELSE 0 END)), 1000000)
               ELSE NULLIF(MIN(1000000, tgt + MAX(g0, CASE WHEN tier = 'extra' THEN (SELECT gmin FROM _mage) ELSE 0 END)), 1000000)
             END) AS step
    FROM (
      SELECT k, tier, rid, tgt,
        COALESCE(MAX(CASE WHEN rid = 'generic-mage' THEN COALESCE(tgt, 1000000) END) OVER w, 0) AS g0,
        COALESCE(MAX(CASE WHEN rid = 'safety-mage' THEN COALESCE(tgt, 1000000) END) OVER w, 0) AS s0
      FROM (SELECT key AS k, json_extract(value, '$.tier') AS tier, json_extract(value, '$.roleId') AS rid,
                   json_extract(value, '$.target') AS tgt
            FROM json_each(_orders.steps))
      WINDOW w AS (ORDER BY k ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)
    )
    ORDER BY k
  )
);

DELETE FROM priority_steps;
INSERT INTO priority_steps (sort, tier, role_id, target)
SELECT key + 1, json_extract(value, '$.tier'), json_extract(value, '$.roleId'), json_extract(value, '$.target')
FROM json_each((SELECT steps FROM _orders WHERE id = 0));
-- Two saved orders that now match keep their old steps; the Safety Mage steps are then skipped.
UPDATE OR IGNORE priority_templates SET steps = (SELECT steps FROM _orders WHERE _orders.id = priority_templates.id);

-- Groups, live and saved: Generic Mage 1..a keep their numbers, Safety Mage n becomes Mage a+n
-- with a "Safety Mage" tag, and the later Generic Mages move up by s.
CREATE TABLE _layouts (id INTEGER PRIMARY KEY, layout TEXT);
INSERT INTO _layouts SELECT id, layout FROM group_templates;
INSERT INTO _layouts SELECT 0, layout FROM live_groups WHERE id = 1;

CREATE TABLE _places (place TEXT PRIMARY KEY, moved TEXT);
INSERT OR IGNORE INTO _places
SELECT p.value, CASE json_extract(p.value, '$.roleId')
  WHEN 'safety-mage' THEN json_set(p.value, '$.roleId', 'generic-mage',
    '$.n', (SELECT a FROM _mage) + json_extract(p.value, '$.n'),
    '$.tag', COALESCE(json_extract(p.value, '$.tag'), 'Safety Mage'))
  WHEN 'generic-mage' THEN json_set(p.value,
    '$.n', json_extract(p.value, '$.n') + CASE WHEN json_extract(p.value, '$.n') > (SELECT a FROM _mage) THEN (SELECT s FROM _mage) ELSE 0 END)
  ELSE p.value END
FROM _layouts l, json_each(l.layout) g, json_each(json_extract(g.value, '$.places')) p;
INSERT OR IGNORE INTO _places
SELECT json(json_extract(g.value, '$.start')), CASE json_extract(g.value, '$.start.roleId')
  WHEN 'safety-mage' THEN json_object('roleId', 'generic-mage', 'n', (SELECT a FROM _mage) + json_extract(g.value, '$.start.n'))
  WHEN 'generic-mage' THEN json_object('roleId', 'generic-mage',
    'n', json_extract(g.value, '$.start.n') + CASE WHEN json_extract(g.value, '$.start.n') > (SELECT a FROM _mage) THEN (SELECT s FROM _mage) ELSE 0 END)
  ELSE json(json_extract(g.value, '$.start')) END
FROM _layouts l, json_each(l.layout) g WHERE json_extract(g.value, '$.start') IS NOT NULL;

UPDATE _layouts SET layout = (
  SELECT json_group_array(json_object(
    'start', CASE WHEN json_extract(g.value, '$.start') IS NULL THEN NULL
                  ELSE json((SELECT moved FROM _places WHERE place = json(json_extract(g.value, '$.start')))) END,
    'places', json((SELECT json_group_array(json((SELECT moved FROM _places WHERE place = p.value)))
               FROM (SELECT value FROM json_each(json_extract(g.value, '$.places')) ORDER BY key) p))))
  FROM (SELECT value FROM json_each(_layouts.layout) ORDER BY key) g);

UPDATE live_groups SET layout = (SELECT layout FROM _layouts WHERE id = 0) WHERE id = 1;

-- Rebuilt without UNIQUE on the layout.
CREATE TABLE group_templates_new (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  name    TEXT NOT NULL COLLATE NOCASE UNIQUE,
  layout  TEXT NOT NULL,
  starred INTEGER NOT NULL DEFAULT 0,
  sort    INTEGER NOT NULL DEFAULT 0
);
INSERT INTO group_templates_new (id, name, layout, starred, sort)
SELECT t.id, t.name, l.layout, t.starred, t.sort FROM group_templates t JOIN _layouts l ON l.id = t.id;
DROP TABLE group_templates;
ALTER TABLE group_templates_new RENAME TO group_templates;

-- Signups: a Safety Mage pick becomes a Mage pick, unless the player already picked Generic Mage.
UPDATE submissions
SET roles = (
  SELECT json_group_array(json(item))
  FROM (
    SELECT json_set(e.value,
             '$.roleId', CASE json_extract(e.value, '$.roleId') WHEN 'safety-mage' THEN 'generic-mage' ELSE json_extract(e.value, '$.roleId') END,
             '$.rank', ROW_NUMBER() OVER (ORDER BY e.key)) AS item
    FROM json_each(submissions.roles) e
    WHERE json_extract(e.value, '$.roleId') <> 'safety-mage'
       OR NOT EXISTS (SELECT 1 FROM json_each(submissions.roles) f WHERE json_extract(f.value, '$.roleId') = 'generic-mage')
    ORDER BY e.key
  )
)
WHERE EXISTS (SELECT 1 FROM json_each(submissions.roles) WHERE json_extract(value, '$.roleId') = 'safety-mage');

-- The role itself: Wilhelme joins the other mage bots, and the minimums add up.
UPDATE roles SET
  name = 'Mage',
  min = (SELECT gmin + smin FROM _mage),
  bots = trim(bots || char(10) || COALESCE((SELECT bots FROM roles WHERE id = 'safety-mage'), ''), char(10))
WHERE id = 'generic-mage';
DELETE FROM roles WHERE id = 'safety-mage';

UPDATE roles SET name = 'Bard' WHERE id = 'oos-bard';

-- Signups keep the role's name as it was when they signed up; bring those up to date.
UPDATE submissions SET roles = (
  SELECT json_group_array(json(CASE json_extract(value, '$.roleId')
    WHEN 'generic-mage' THEN json_set(value, '$.role', 'Mage')
    WHEN 'oos-bard' THEN json_set(value, '$.role', 'Bard')
    ELSE value END))
  FROM (SELECT value FROM json_each(submissions.roles) ORDER BY key));

-- {roleId: bot name} for roles with no bot list, filled in by an admin once known.
ALTER TABLE submissions ADD COLUMN bot_names TEXT NOT NULL DEFAULT '{}';

DROP TABLE _mage;
DROP TABLE _orders;
DROP TABLE _layouts;
DROP TABLE _places;
