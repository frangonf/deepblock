//! The remaining estimate belongs to the user. Expose linked commitments and
//! voluntary reports without inferring completion or returning unrelated blocks.
use super::PlanningStore;
use crate::{
    error::{AppError, AppResult},
    messages,
    models::{BlockStatus, Revision},
};
use rusqlite::Connection;
use serde::Serialize;

#[derive(Serialize)]
struct LinkedSession {
    date: String,
    id: String,
    start: String,
    duration: u16,
    actual_duration: Option<u16>,
    completed: Option<bool>,
}

#[derive(Serialize)]
pub struct TaskProgress {
    sessions: Vec<LinkedSession>,
    pub(crate) fingerprint: String,
}

impl PlanningStore {
    pub fn task_progress(&self, id: &str) -> AppResult<TaskProgress> {
        let db = self.lock()?;
        read(&db, id)
    }
}

// A newly linked session can be on any date, including an unseen date not
// protected by the reviewed day's mutexes. Check inside the write transaction.
pub(crate) fn check_task_progress(
    db: &Connection,
    id: &str,
    expected: Option<&str>,
) -> AppResult<()> {
    if let Some(expected) = expected
        && read(db, id)?.fingerprint != expected
    {
        return Err(AppError::Conflict(messages::task_progress_changed()));
    }
    Ok(())
}

fn read(db: &Connection, id: &str) -> AppResult<TaskProgress> {
    if id.trim().is_empty() {
        return Err(AppError::BadRequest(messages::task_details()));
    }
    let mut query = db.prepare_cached(
        "SELECT d.date, c.document
         FROM (SELECT DISTINCT date FROM calendar_blocks WHERE task_id=?1 AND cancelled=0) d
         JOIN revision_content c ON c.date=d.date AND c.digest=(
             SELECT digest FROM revision_links WHERE date=d.date AND snapshot=0
             ORDER BY position DESC LIMIT 1)
         ORDER BY d.date",
    )?;
    let mut rows = query.query([id])?;
    let mut sessions = Vec::new();
    while let Some(row) = rows.next()? {
        let date: String = row.get(0)?;
        let revision: Revision = serde_json::from_str(&row.get::<_, String>(1)?)?;
        for block in revision.blocks {
            if block.status == BlockStatus::Cancelled
                || block
                    .metadata
                    .get("backlog_task_id")
                    .and_then(|v| v.as_str())
                    != Some(id)
            {
                continue;
            }
            sessions.push(LinkedSession {
                date: date.clone(),
                id: block.id,
                start: block.start,
                duration: block.duration,
                actual_duration: block.actual_duration,
                completed: block
                    .metadata
                    .get("outcome_completed")
                    .and_then(|v| v.as_bool())
                    .or_else(|| (block.status == BlockStatus::Done).then_some(true)),
            });
        }
    }
    let fingerprint = crate::bundle::digest(&serde_json::to_vec(&(id, &sessions))?);
    Ok(TaskProgress {
        sessions,
        fingerprint,
    })
}
