-- Inbox entries belong to this dataset only. A matching submission returns
-- the original row, even if a reviewer subsequently changed the times.
CREATE TABLE session_proposals (
    id TEXT PRIMARY KEY NOT NULL,
    submission_id TEXT UNIQUE NOT NULL,
    original_digest TEXT NOT NULL,
    created INTEGER NOT NULL DEFAULT (unixepoch()),
    expires INTEGER NOT NULL DEFAULT (unixepoch() + 7 * 86400),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    document TEXT NOT NULL CHECK (json_valid(document))
);
CREATE INDEX session_proposals_pending ON session_proposals(status, expires);
PRAGMA user_version=8;
