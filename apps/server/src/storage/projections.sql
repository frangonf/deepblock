-- Derived entirely from the current revision. Never part of portable archives.
CREATE TABLE calendar_blocks (
    row_id INTEGER PRIMARY KEY,
    date TEXT NOT NULL REFERENCES days(date) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    block_id TEXT NOT NULL,
    label TEXT NOT NULL,
    start TEXT NOT NULL,
    duration INTEGER NOT NULL,
    cancelled INTEGER NOT NULL,
    task_id TEXT,
    UNIQUE(date,position)
);
CREATE VIRTUAL TABLE block_search USING fts5(
    label, action, tokenize='trigram case_sensitive 1'
);
CREATE TRIGGER forget_block AFTER DELETE ON calendar_blocks BEGIN
    DELETE FROM block_search WHERE rowid=old.row_id;
END;
PRAGMA user_version=5;
