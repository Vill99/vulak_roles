-- Saved priority orders. `steps` is compact JSON [{tier, roleId, target}], critical steps
-- first, always written the same way so UNIQUE catches the same order under another name.
CREATE TABLE priority_templates (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  name    TEXT NOT NULL COLLATE NOCASE UNIQUE,
  steps   TEXT NOT NULL UNIQUE,
  starred INTEGER NOT NULL DEFAULT 0,
  sort    INTEGER NOT NULL DEFAULT 0
);

-- Keep the current priority order as the first template, so switching never loses it.
INSERT INTO priority_templates (name, steps, starred, sort)
SELECT 'Default', json_group_array(json(step)), 1, 1
FROM (
  SELECT json_object('tier', tier, 'roleId', role_id, 'target', target) AS step
  FROM priority_steps
  ORDER BY tier = 'extra', sort
)
HAVING COUNT(*) > 0;
