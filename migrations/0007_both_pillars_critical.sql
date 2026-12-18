-- Both Pillar Mages are critical. 0006 only made the first one critical.
-- Does nothing where an admin has already raised the step to 2 or more (or no limit).
UPDATE priority_steps SET target = 2
WHERE role_id = 'pillar-mage' AND tier = 'critical' AND target < 2;
