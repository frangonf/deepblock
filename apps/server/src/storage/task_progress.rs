//! The remaining estimate belongs to the user. Expose linked commitments and
//! voluntary reports without inferring completion or returning unrelated blocks.
use super::{PlanningStore, read_resource};
use crate::{
    error::{AppError, AppResult},
    messages,
    models::{Backlog, BacklogStatus, BlockStatus, Revision, validate_date_param},
};
use rusqlite::Connection;
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Serialize)]
pub(crate) struct LinkedSession {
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

pub(crate) type DeadlineProgress = BTreeMap<String, Vec<LinkedSession>>;

impl PlanningStore {
    pub(crate) fn deadline_progress(&self, through: &str) -> AppResult<DeadlineProgress> {
        validate_date_param(through)?;
        // Read the backlog and all of its current sessions under the same lock.
        // The cutoff selects tasks, never sessions. Later commitments matter too.
        let db = self.lock()?;
        let tasks: Vec<Backlog> = read_resource(&db, "backlog")?.unwrap_or_default();
        let mut due = BTreeMap::new();
        for task in tasks {
            if task.status != BacklogStatus::Done
                && task
                    .details
                    .as_ref()
                    .and_then(|d| d.deadline.as_deref())
                    .is_some_and(|date| date <= through)
            {
                due.insert(task.id, Vec::new());
            }
        }
        load_sessions(&db, &mut due)?;
        Ok(due)
    }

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
    let mut linked = BTreeMap::from([(id.to_owned(), Vec::new())]);
    load_sessions(db, &mut linked)?;
    let sessions = linked.remove(id).unwrap_or_default();
    let fingerprint = crate::bundle::digest(&serde_json::to_vec(&(id, &sessions))?);
    Ok(TaskProgress {
        sessions,
        fingerprint,
    })
}

// One bound list avoids SQLite's parameter limit. A date shared by several
// tasks is selected once, so its active revision is decoded only once.
fn load_sessions(db: &Connection, linked: &mut DeadlineProgress) -> AppResult<()> {
    if linked.is_empty() {
        return Ok(());
    }
    let ids = serde_json::to_string(&linked.keys().collect::<Vec<_>>())?;
    let mut query = db.prepare_cached(
        "SELECT d.date, c.document
         FROM (SELECT DISTINCT date FROM calendar_blocks WHERE cancelled=0
               AND task_id IN (SELECT value FROM json_each(?1))) d
         JOIN revision_content c ON c.date=d.date AND c.digest=(
             SELECT digest FROM revision_links WHERE date=d.date AND snapshot=0
             ORDER BY position DESC LIMIT 1)
         ORDER BY d.date",
    )?;
    let mut rows = query.query([ids])?;
    while let Some(row) = rows.next()? {
        let date: String = row.get(0)?;
        let revision: Revision = serde_json::from_str(&row.get::<_, String>(1)?)?;
        for block in revision.blocks {
            if block.status == BlockStatus::Cancelled {
                continue;
            }
            let Some(sessions) = block
                .metadata
                .get("backlog_task_id")
                .and_then(|v| v.as_str())
                .and_then(|id| linked.get_mut(id))
            else {
                continue;
            };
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
    Ok(())
}
