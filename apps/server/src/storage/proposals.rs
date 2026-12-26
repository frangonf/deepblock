//! Dataset-local proposal inbox. Only an explicit approval writes a plan.
use super::PlanningStore;
use crate::{
    error::{AppError, AppResult},
    messages,
};
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::Serialize;

#[derive(Serialize)]
pub(crate) struct Entry {
    pub id: String,
    pub status: String,
    pub created_at: String,
    pub expires_at: String,
    #[serde(flatten)]
    pub document: serde_json::Value,
}

// Derive expiration as part of the read. No timer or write is needed when
// the application is closed overnight.
const READ: &str = "SELECT id, CASE WHEN status='pending' AND expires<=unixepoch()
    THEN 'expired' ELSE status END AS current_state,
    strftime('%Y-%m-%dT%H:%M:%SZ', created, 'unixepoch'),
    strftime('%Y-%m-%dT%H:%M:%SZ', expires, 'unixepoch'), document
    FROM session_proposals";

fn entry(row: &rusqlite::Row<'_>) -> rusqlite::Result<Entry> {
    let raw: String = row.get(4)?;
    Ok(Entry {
        id: row.get(0)?,
        status: row.get(1)?,
        created_at: row.get(2)?,
        expires_at: row.get(3)?,
        document: serde_json::from_str(&raw).map_err(|e| {
            rusqlite::Error::FromSqlConversionFailure(4, rusqlite::types::Type::Text, Box::new(e))
        })?,
    })
}

fn find(db: &Connection, id: &str) -> AppResult<Entry> {
    db.query_row(&format!("{READ} WHERE id=?1"), [id], entry)
        .optional()?
        .ok_or_else(|| AppError::NotFound(messages::proposal_missing()))
}

fn prior(db: &Connection, submission: &str, digest: &str) -> AppResult<Option<Entry>> {
    let row: Option<(String, String)> = db
        .query_row(
            "SELECT id, original_digest FROM session_proposals WHERE submission_id=?1",
            [submission],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    match row {
        None => Ok(None),
        Some((id, saved)) if saved == digest => Ok(Some(find(db, &id)?)),
        _ => Err(AppError::Conflict(messages::submission_reused())),
    }
}

fn count(db: &Connection) -> AppResult<u32> {
    Ok(db.query_row(
        "SELECT COUNT(*) FROM session_proposals WHERE status='pending' AND expires>unixepoch()",
        [],
        |r| r.get(0),
    )?)
}

impl PlanningStore {
    pub(crate) fn pending_count(&self) -> AppResult<u32> {
        count(&*self.lock()?)
    }

    pub(crate) fn proposals(&self) -> AppResult<Vec<Entry>> {
        let db = self.lock()?;
        let limit = count(&db)? + 50;
        let mut statement = db.prepare(&format!(
            "{READ} ORDER BY current_state='pending' DESC, created DESC, rowid DESC LIMIT ?1"
        ))?;
        Ok(statement
            .query_map([limit], entry)?
            .collect::<Result<_, _>>()?)
    }

    pub(crate) fn proposal(&self, id: &str) -> AppResult<Entry> {
        find(&*self.lock()?, id)
    }

    pub(crate) fn prior_proposal(
        &self,
        submission: &str,
        digest: &str,
    ) -> AppResult<Option<Entry>> {
        prior(&*self.lock()?, submission, digest)
    }

    pub(crate) fn submit_proposal(
        &self,
        submission: &str,
        digest: &str,
        document: &str,
    ) -> AppResult<Entry> {
        let db = self.lock()?;
        if let Some(entry) = prior(&db, submission, digest)? {
            return Ok(entry);
        }
        // A submission ID must identify a single intent across direct session
        // writes and the inbox. Direct commits check the reverse case below.
        if db.query_row(
            "SELECT EXISTS(SELECT 1 FROM schedule_groups WHERE submission_id=?1)",
            [submission],
            |row| row.get::<_, bool>(0),
        )? {
            return Err(AppError::Conflict(messages::submission_reused()));
        }
        // Bound the inbox and the desktop's list response.
        if count(&db)? >= 100 {
            return Err(AppError::Conflict(messages::proposal_limit()));
        }
        let id = uuid::Uuid::new_v4().to_string();
        db.execute(
            "INSERT INTO session_proposals(id,submission_id,original_digest,document) VALUES (?1,?2,?3,?4)",
            params![id,submission,digest,document],
        )?;
        find(&db, &id)
    }

    pub(crate) fn reject_proposal(&self, id: &str) -> AppResult<Entry> {
        let db = self.lock()?;
        let changed = db.execute(
            "UPDATE session_proposals SET status='rejected'
                WHERE id=?1 AND status='pending' AND expires>unixepoch()",
            [id],
        )?;
        let row = find(&db, id)?;
        if changed != 1 {
            return Err(AppError::Conflict(messages::proposal_closed()));
        }
        Ok(row)
    }
}

pub(crate) fn check_direct_submission(tx: &Transaction<'_>, submission: &str) -> AppResult<()> {
    if tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM session_proposals WHERE submission_id=?1)",
        [submission],
        |row| row.get::<_, bool>(0),
    )? {
        return Err(AppError::Conflict(messages::submission_reused()));
    }
    Ok(())
}

// The decision, edited times, block IDs and multi-day revisions commit together.
// A rejection, a second approval or expiry can win while waiting for day locks.
pub(crate) fn approve(tx: &Transaction<'_>, id: &str, document: &str) -> AppResult<()> {
    let changed = tx.execute(
        "UPDATE session_proposals SET status='approved', document=?2
            WHERE id=?1 AND status='pending' AND expires>unixepoch()",
        params![id, document],
    )?;
    if changed != 1 {
        return Err(AppError::Conflict(messages::proposal_closed()));
    }
    Ok(())
}
