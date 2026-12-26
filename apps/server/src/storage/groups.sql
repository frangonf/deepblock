-- Dataset-local receipts stay independent of the bounded per-day undo stack.
CREATE TABLE schedule_groups (
    sequence INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('move','repeat','sessions','reversal')),
    submission_id TEXT UNIQUE,
    agent TEXT,
    reverses TEXT UNIQUE REFERENCES schedule_groups(id) ON DELETE CASCADE
);
CREATE TABLE schedule_group_days (
    group_sequence INTEGER NOT NULL REFERENCES schedule_groups(sequence) ON DELETE CASCADE,
    date TEXT NOT NULL,
    before_id TEXT NOT NULL,
    after_id TEXT NOT NULL,
    added TEXT NOT NULL CHECK(json_valid(added)),
    removed TEXT NOT NULL CHECK(json_valid(removed)),
    PRIMARY KEY (group_sequence, date)
) WITHOUT ROWID;
CREATE INDEX schedule_groups_by_day ON schedule_group_days(date, group_sequence);
PRAGMA user_version=7;
