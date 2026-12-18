-- Players tick "I can use proxy" to be eligible for proxy bots.
ALTER TABLE submissions ADD COLUMN proxy INTEGER NOT NULL DEFAULT 0;

-- Bot list from Josh, 2026-12-18. One name per line; "(proxy)" marks a proxy bot.
-- Wizard bots start under Generic Mage; 0005 moves them to the new Wizard role.
UPDATE roles SET bots = 'Robox
Lobox
Wilma
Wilhelme
Siuaen
Nonfiction (proxy)' WHERE id = 'generic-mage';

UPDATE roles SET bots = 'Dombox
Brianbox
Jakobbox
Miabox
Lettybox' WHERE id = 'furious-war';

UPDATE roles SET bots = 'Adundas
Mikebox
Bradybox
Toastbox
Bobbybox
Norahbox
Bushybox
Matzoball (proxy)' WHERE id = 'cleric';

UPDATE roles SET bots = 'Docbox' WHERE id = 'tash-chanter';

UPDATE roles SET bots = 'Ringobox
Johnbox
Paulbox
Georgebox' WHERE id = 'oos-bard';

UPDATE roles SET bots = 'Dareya
Gluwen (proxy)
Roborangertwo (proxy)
Relbro (proxy)' WHERE id = 'ranger-bump';

-- DA Monk has no bots: players must bring their own.
UPDATE roles SET modes = 'me', bots = '' WHERE id = 'da-monk';
