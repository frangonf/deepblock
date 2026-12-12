-- Keep absent and explicitly empty history distinct for portable round trips.
ALTER TABLE days ADD COLUMN has_history INTEGER NOT NULL DEFAULT 0 CHECK(has_history IN (0,1));
CREATE TABLE day_snapshots (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL REFERENCES days(date) ON DELETE CASCADE,
    redo INTEGER NOT NULL CHECK(redo IN (0,1)),
    document TEXT NOT NULL CHECK(json_valid(document))
);
CREATE INDEX snapshot_stack ON day_snapshots(date,redo,id);
PRAGMA user_version = 3;
