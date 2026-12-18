-- Brotheb and Policoth become one role, Pillar Mage, with those two as its bots.
-- Pillar Mage #1 is given Brotheb and #2 Policoth (bots go out in list order).

INSERT OR IGNORE INTO roles (id, name, min, modes, bots, sort) VALUES
  ('pillar-mage', 'Pillar Mage', 2, 'bot', 'Brotheb
Policoth', 1);

-- Existing signups: the first of Brotheb/Policoth in a player's list becomes
-- Pillar Mage at that rank, a second one is dropped, and ranks are renumbered.
UPDATE submissions
SET roles = (
  SELECT json_group_array(json(item))
  FROM (
    SELECT json_set(
             CASE WHEN json_extract(e.value, '$.roleId') IN ('brotheb', 'policoth')
               THEN json_set(e.value, '$.roleId', 'pillar-mage', '$.role', 'Pillar Mage')
               ELSE e.value END,
             '$.rank', ROW_NUMBER() OVER (ORDER BY e.key)
           ) AS item
    FROM json_each(submissions.roles) e
    WHERE json_extract(e.value, '$.roleId') NOT IN ('brotheb', 'policoth')
       OR e.key = (SELECT MIN(f.key) FROM json_each(submissions.roles) f
                   WHERE json_extract(f.value, '$.roleId') IN ('brotheb', 'policoth'))
    ORDER BY e.key
  )
)
WHERE EXISTS (SELECT 1 FROM json_each(submissions.roles)
              WHERE json_extract(value, '$.roleId') IN ('brotheb', 'policoth'));

-- Priority order: "Brotheb up to N" becomes "Pillar Mage up to N".
-- Policoth was the second pillar, so "Policoth up to N" becomes "Pillar Mage up to N+1".
UPDATE priority_steps SET role_id = 'pillar-mage' WHERE role_id = 'brotheb';
UPDATE priority_steps SET role_id = 'pillar-mage', target = target + 1 WHERE role_id = 'policoth';

DELETE FROM roles WHERE id IN ('brotheb', 'policoth');
