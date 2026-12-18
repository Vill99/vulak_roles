-- Wizard is its own role; its bots move over from Generic Mage.
INSERT OR IGNORE INTO roles (id, name, min, modes, bots, sort) VALUES
  ('wizard', 'Wizard', 0, 'me,bot', 'Siuaen
Nonfiction (proxy)', 15);

UPDATE roles SET bots = 'Robox
Lobox
Wilma
Wilhelme' WHERE id = 'generic-mage';

-- Own toon only, no bots.
UPDATE roles SET modes = 'me', bots = '' WHERE id IN ('tank', 'paladin', 'shaman', 'dps');

-- Anchor: unlimited unnamed bots (blank list = no cap).
UPDATE roles SET modes = 'me,bot', bots = '' WHERE id = 'anchor';

-- Give Wizard somewhere in the fill order (after DPS, no limit) so Wizard signups can be placed.
-- Adjust in the admin Priority order section.
INSERT INTO priority_steps (sort, tier, role_id, target)
SELECT COALESCE(MAX(sort), 0) + 1, 'extra', 'wizard', NULL FROM priority_steps
WHERE NOT EXISTS (SELECT 1 FROM priority_steps WHERE role_id = 'wizard');
