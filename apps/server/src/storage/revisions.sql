-- Display letters are reused after undo and may acquire new outcomes.
-- Identify immutable revision content independently of the visible letter.
CREATE TABLE revision_content (
    date TEXT NOT NULL REFERENCES days(date) ON DELETE CASCADE,
    digest BLOB NOT NULL,
    document TEXT NOT NULL CHECK(json_valid(document)),
    PRIMARY KEY(date,digest)
) WITHOUT ROWID;
-- Snapshot 0 is the current head. Positive IDs belong to day_snapshots.
CREATE TABLE revision_links (
    date TEXT NOT NULL REFERENCES days(date) ON DELETE CASCADE,
    snapshot INTEGER NOT NULL CHECK(snapshot>=0),
    position INTEGER NOT NULL CHECK(position>=0),
    digest BLOB NOT NULL,
    PRIMARY KEY(date,snapshot,position),
    FOREIGN KEY(date,digest) REFERENCES revision_content(date,digest) ON DELETE CASCADE
) WITHOUT ROWID;
CREATE INDEX revision_owners ON revision_links(date,digest);
CREATE TRIGGER release_snapshot AFTER DELETE ON day_snapshots
BEGIN
    DELETE FROM revision_links WHERE date=old.date AND snapshot=old.id;
END;
PRAGMA user_version=4;
