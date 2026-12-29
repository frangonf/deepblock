//! Rebuildable single-head views. Neither the calendar nor block search needs to
//! hydrate old revisions, undo history, notes, or private observation data.
use super::{PlanningStore, revisions};
use crate::{
    error::AppResult,
    models::{BlockStatus, DayPlan},
};
use rusqlite::{Transaction, params};
use serde::Serialize;
use std::collections::BTreeMap;

pub(super) fn install(tx: &Transaction<'_>) -> AppResult<()> {
    tx.execute_batch(include_str!("projections.sql"))?;
    let mut days = tx.prepare("SELECT document FROM days")?;
    for row in days.query_map([], |r| r.get::<_, String>(0))? {
        let plan = revisions::read(tx, &row?, 0)?;
        refresh(tx, &plan)?;
    }
    Ok(())
}

pub(super) fn refresh(tx: &Transaction<'_>, plan: &DayPlan) -> AppResult<()> {
    tx.execute("DELETE FROM calendar_blocks WHERE date=?1", [&plan.date])?;
    let mut insert = tx.prepare_cached(
        "INSERT INTO calendar_blocks(date,position,block_id,label,start,duration,cancelled,task_id)
        VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
    )?;
    let mut index =
        tx.prepare_cached("INSERT INTO block_search(rowid,label,action) VALUES(?1,?2,?3)")?;
    if let Some(rev) = plan.active_revision() {
        for (pos, b) in rev.blocks.iter().enumerate() {
            let task = b.metadata.get("backlog_task_id").and_then(|v| v.as_str());
            let rowid = insert.insert(params![
                plan.date,
                pos as i64,
                b.id,
                b.label,
                b.start,
                b.duration,
                b.status == BlockStatus::Cancelled,
                task
            ])?;
            index.execute(params![
                rowid,
                b.label.to_lowercase(),
                b.next_action.as_deref().unwrap_or_default().to_lowercase()
            ])?;
        }
    }
    Ok(())
}

#[derive(Serialize)]
pub struct CalendarBlock {
    id: String,
    label: String,
    start: String,
    duration: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    task_id: Option<String>,
}
pub type Calendar = BTreeMap<String, Vec<CalendarBlock>>;

impl PlanningStore {
    pub fn calendar(&self, start: &str, end: &str) -> AppResult<Calendar> {
        crate::range_review::validate_range(start, end)?;
        let db = self.lock()?;
        let mut stmt = db.prepare_cached(
            "SELECT date,block_id,label,start,duration,task_id FROM calendar_blocks
            WHERE date BETWEEN ?1 AND ?2 AND cancelled=0 ORDER BY date,position",
        )?;
        let mut result = Calendar::new();
        let mut rows = stmt.query([start, end])?;
        while let Some(row) = rows.next()? {
            result.entry(row.get(0)?).or_default().push(CalendarBlock {
                id: row.get(1)?,
                label: row.get(2)?,
                start: row.get(3)?,
                duration: row.get(4)?,
                task_id: row.get(5)?,
            });
        }
        Ok(result)
    }

    pub(crate) fn search_blocks(&self, term: &str) -> AppResult<Vec<(String, String, String)>> {
        let db = self.lock()?;
        // Use the trigram index for literal substrings. Short terms have no trigram.
        let (predicate, value) = if term.chars().count() < 3 || term.contains('\0') {
            ("instr(s.label,?1) OR instr(s.action,?1)", term.to_owned())
        } else {
            (
                "block_search MATCH ?1",
                format!("\"{}\"", term.replace('"', "\"\"")),
            )
        };
        let mut stmt = db.prepare_cached(&format!(
            "SELECT c.date,c.block_id,c.label FROM block_search s
            JOIN calendar_blocks c ON c.row_id=s.rowid WHERE ({predicate}) AND c.cancelled=0
            ORDER BY c.date DESC,c.position LIMIT 100"
        ))?;
        Ok(stmt
            .query_map([value], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<Result<_, _>>()?)
    }
}

impl PlanningStore {
    pub fn project_estimate(
        &self,
        project: Option<&str>,
        minutes: u16,
    ) -> AppResult<crate::estimates::Estimate> {
        if project.is_some_and(|id| id.trim().is_empty()) || !(1..=1440).contains(&minutes) {
            return Err(crate::error::AppError::BadRequest(
                crate::messages::task_details(),
            ));
        }
        let today = chrono::Local::now().date_naive();
        let start = (today - chrono::Days::new(28)).to_string();
        let end = (today - chrono::Days::new(1)).to_string();
        let mut sample = crate::estimates::Evidence::default();
        {
            let db = self.lock()?;
            // One indexed lookup per saved day, including after undo or restoration.
            let mut query = db.prepare_cached(
                "SELECT c.document FROM days d
                JOIN revision_content c ON c.date=d.date AND c.digest=(
                    SELECT digest FROM revision_links WHERE date=d.date AND snapshot=0
                    ORDER BY position DESC LIMIT 1)
                WHERE d.date BETWEEN ?1 AND ?2",
            )?;
            for row in query.query_map([&start, &end], |r| r.get::<_, String>(0))? {
                let revision: crate::models::Revision = serde_json::from_str(&row?)?;
                sample.add_day(project, &revision.blocks);
            }
        }
        Ok(sample.summarize(start, end, minutes))
    }
}
