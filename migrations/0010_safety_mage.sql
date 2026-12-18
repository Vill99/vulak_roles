-- Safety Mage: one needed, critical. Listed right after Generic Mage (same sort, then by name).
-- Two roles can't share a bot, so Wilhelme moves over from Generic Mage if still listed there.
INSERT OR IGNORE INTO roles (id, name, min, modes, bots, sort)
SELECT 'safety-mage', 'Safety Mage', 1, 'me,bot',
  CASE WHEN EXISTS (SELECT 1 FROM roles WHERE id = 'generic-mage'
                    AND instr(char(10) || bots || char(10), char(10) || 'Wilhelme' || char(10)))
    THEN 'Wilhelme' ELSE '' END,
  COALESCE((SELECT sort FROM roles WHERE id = 'generic-mage'), 3);

UPDATE roles
SET bots = trim(replace(char(10) || bots || char(10), char(10) || 'Wilhelme' || char(10), char(10)), char(10))
WHERE id = 'generic-mage' AND (SELECT bots FROM roles WHERE id = 'safety-mage') = 'Wilhelme';

-- The template matching the live order should follow the changes below.
-- Mark it by adding 2 to `starred`; the mark is removed at the end.
UPDATE priority_templates SET starred = starred + 2
WHERE steps = (
  SELECT json_group_array(json(step)) FROM (
    SELECT json_object('tier', tier, 'roleId', role_id, 'target', target) AS step
    FROM priority_steps ORDER BY tier = 'extra', sort));

-- Last of the critical steps (critical steps always come before extra ones, whatever their sort).
INSERT INTO priority_steps (sort, tier, role_id, target)
SELECT COALESCE(MAX(sort), 0) + 1, 'critical', 'safety-mage', 1 FROM priority_steps
WHERE NOT EXISTS (SELECT 1 FROM priority_steps WHERE role_id = 'safety-mage');

-- The groups have places for Furious War up to 16, so let those fill too: after the other
-- numbered extras and before the first open-ended one (DPS).
UPDATE priority_steps SET sort = -(sort + 1)
WHERE sort >= (SELECT MIN(sort) FROM priority_steps WHERE tier = 'extra' AND target IS NULL);
UPDATE priority_steps SET sort = -sort WHERE sort < 0;

INSERT INTO priority_steps (sort, tier, role_id, target)
SELECT COALESCE((SELECT MIN(sort) - 1 FROM priority_steps WHERE tier = 'extra' AND target IS NULL),
                (SELECT COALESCE(MAX(sort), 0) + 1 FROM priority_steps)),
       'extra', 'furious-war', 16
WHERE NOT EXISTS (SELECT 1 FROM priority_steps WHERE role_id = 'furious-war' AND (target IS NULL OR target >= 16));

UPDATE OR IGNORE priority_templates SET steps = (
  SELECT json_group_array(json(step)) FROM (
    SELECT json_object('tier', tier, 'roleId', role_id, 'target', target) AS step
    FROM priority_steps ORDER BY tier = 'extra', sort))
WHERE starred >= 2;
UPDATE priority_templates SET starred = starred - 2 WHERE starred >= 2;
