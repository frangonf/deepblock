-- Save identity belongs to this dataset, independent of bounded undo/redo history.
CREATE TABLE replan_receipts (
    date TEXT NOT NULL REFERENCES days(date) ON DELETE CASCADE,
    submission_id TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    PRIMARY KEY (date, submission_id)
) WITHOUT ROWID;
PRAGMA user_version=6;
