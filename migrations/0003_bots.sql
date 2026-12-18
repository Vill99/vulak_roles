-- Named shared characters (bots) per role, one name per line.
-- When a role lists bot names, that many players at most can fill it as a bot,
-- and each gets a specific bot. An empty list means no limit and no names yet.
ALTER TABLE roles ADD COLUMN bots TEXT NOT NULL DEFAULT '';

UPDATE roles SET bots = 'Brotheb' WHERE id = 'brotheb';
UPDATE roles SET bots = 'Policoth' WHERE id = 'policoth';
