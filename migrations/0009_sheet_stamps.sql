-- Sheet history: one row per stamped sheet. `sheet` is the whole sheet as JSON (roles, slots,
-- bench, summary), so later changes to roles or signups never alter an old one.
CREATE TABLE sheet_stamps (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  stamped_at TEXT NOT NULL,
  players    INTEGER NOT NULL,
  sheet      TEXT NOT NULL
);
