//! A receipt describes the exact additions and removals, not a backup of each day.
use super::{PlanningStore, read_active};
use crate::{
    error::{AppError, AppResult},
    messages,
    models::{Block, DayPlan, now_timestamp},
};
use rusqlite::{Transaction, params};

pub(crate) enum Operation<'a> {
    Move,
    Repeat,
    Reversal {
        original: &'a str,
    },
    Sessions {
        submission: &'a str,
        agent: Option<&'a str>,
    },
}

impl PlanningStore {
    // Undo can return a day to byte-identical content. A later intentional
    // repeat or move still needs a new identity, even with the same slots.
    pub(crate) fn review_history(&self, date: &str) -> AppResult<(Option<i64>, Option<i64>)> {
        Ok(self.lock()?.query_row(
            "SELECT (SELECT max(group_sequence) FROM schedule_group_days WHERE date=?1),
                    (SELECT max(id) FROM day_snapshots WHERE date=?1)",
            [date],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?)
    }

    // Moving a block away and back can leave identical visible data.
    // Undo later transactions involving this block first.
    pub(crate) fn later_group_touches(
        &self,
        sequence: i64,
        date: &str,
        block_id: &str,
    ) -> AppResult<bool> {
        Ok(self.lock()?.query_row(
            "SELECT EXISTS(SELECT 1 FROM schedule_group_days d
                JOIN schedule_groups g ON g.sequence=d.group_sequence
                WHERE d.date=?1 AND g.sequence>?2 AND g.reverses IS NULL
                AND NOT EXISTS(SELECT 1 FROM schedule_groups rev WHERE rev.reverses=g.id)
                AND (EXISTS (SELECT 1 FROM json_each(d.added) b WHERE json_extract(b.value,'$.id')=?3)
                  OR EXISTS (SELECT 1 FROM json_each(d.removed) b WHERE json_extract(b.value,'$.id')=?3)))",
            params![date,sequence,block_id],
            |r| r.get(0),
        )?)
    }
}

pub(super) fn record(
    tx: &Transaction<'_>,
    id: &str,
    operation: Operation<'_>,
    changes: &[(DayPlan, usize)],
) -> AppResult<()> {
    let (kind, submission, agent, reverses) = match operation {
        Operation::Move => ("move", None, None, None),
        Operation::Repeat => ("repeat", None, None, None),
        Operation::Reversal { original } => ("reversal", None, None, Some(original)),
        Operation::Sessions { submission, agent } => ("sessions", Some(submission), agent, None),
    };
    let inserted = tx.execute(
        "INSERT INTO schedule_groups (id,created_at,kind,submission_id,agent,reverses)
        VALUES (?1,?2,?3,?4,?5,?6) ON CONFLICT DO NOTHING",
        params![id, now_timestamp(), kind, submission, agent, reverses],
    )?;
    if inserted != 1 {
        return Err(AppError::Conflict(messages::group_committed()));
    }
    let seq = tx.last_insert_rowid();
    for (plan, _) in changes {
        let (previous, _) = read_active(tx, &plan.date)?;
        let before = previous
            .active_revision()
            .ok_or_else(|| AppError::BadRequest(messages::missing_revision()))?;
        let after = plan
            .active_revision()
            .ok_or_else(|| AppError::BadRequest(messages::missing_revision()))?;
        tx.execute(
            "INSERT INTO schedule_group_days (group_sequence,date,before_id,after_id,added,removed)
                    VALUES (?1,?2,?3,?4,?5,?6)",
            params![
                seq,
                plan.date,
                before.id,
                after.id,
                difference(&after.blocks, &before.blocks)?,
                difference(&before.blocks, &after.blocks)?
            ],
        )?;
    }
    Ok(())
}

fn difference(left: &[Block], right: &[Block]) -> AppResult<String> {
    let index: std::collections::BTreeMap<_, _> = right.iter().map(|b| (&b.id, b)).collect();
    let delta: Vec<_> = left
        .iter()
        .filter(|b| index.get(&b.id) != Some(b))
        .collect();
    Ok(serde_json::to_string(&delta)?)
}

#[derive(serde::Serialize)]
pub(crate) struct Summary {
    pub id: String,
    pub sequence: i64,
    pub kind: String,
    pub created_at: String,
    pub agent: Option<String>,
    pub submission_id: Option<String>,
    pub reverses: Option<String>,
    pub reversed_by: Option<String>,
    pub dates: Vec<String>,
}

#[derive(serde::Serialize)]
pub(crate) struct Receipt {
    #[serde(flatten)]
    pub summary: Summary,
    pub changes: Vec<DayChange>,
}

#[derive(serde::Serialize)]
pub(crate) struct DayChange {
    pub date: String,
    pub before_id: String,
    pub after_id: String,
    pub added: Vec<Block>,
    pub removed: Vec<Block>,
}

const SUMMARY: &str =
    "SELECT g.id,g.sequence,g.kind,g.created_at,g.agent,g.submission_id,g.reverses,r.id,
    (SELECT group_concat(date,',') FROM schedule_group_days WHERE group_sequence=g.sequence)
    FROM schedule_groups g LEFT JOIN schedule_groups r ON r.reverses=g.id";

fn summary(row: &rusqlite::Row<'_>) -> rusqlite::Result<Summary> {
    // group_concat is NULL without day rows. One such group must not hide the rest.
    let mut dates: Vec<_> = row
        .get::<_, Option<String>>(8)?
        .map(|days| days.split(',').map(str::to_owned).collect())
        .unwrap_or_default();
    dates.sort();
    Ok(Summary {
        id: row.get(0)?,
        sequence: row.get(1)?,
        kind: row.get(2)?,
        created_at: row.get(3)?,
        agent: row.get(4)?,
        submission_id: row.get(5)?,
        reverses: row.get(6)?,
        reversed_by: row.get(7)?,
        dates,
    })
}

impl PlanningStore {
    pub(crate) fn groups(
        &self,
        date: Option<&str>,
        submission: Option<&str>,
        before: i64,
        limit: u16,
    ) -> AppResult<Vec<Summary>> {
        let db = self.lock()?;
        let mut query=db.prepare(&format!("{SUMMARY}
          WHERE g.sequence<?1 AND (?2 IS NULL OR g.submission_id=?2)
          AND (?3 IS NULL OR EXISTS (SELECT 1 FROM schedule_group_days WHERE group_sequence=g.sequence AND date=?3))
          ORDER BY g.sequence DESC LIMIT ?4"))?;
        Ok(query
            .query_map(params![before, submission, date, limit], summary)?
            .collect::<Result<_, _>>()?)
    }

    pub(crate) fn receipt(&self, id: &str) -> AppResult<Receipt> {
        use rusqlite::OptionalExtension;
        let db = self.lock()?;
        let summary = db
            .query_row(&format!("{SUMMARY} WHERE g.id=?1"), [id], summary)
            .optional()?
            .ok_or_else(|| AppError::NotFound(messages::group_missing()))?;
        let mut query = db.prepare(
            "SELECT date,before_id,after_id,added,removed FROM schedule_group_days
                              WHERE group_sequence=?1 ORDER BY date",
        )?;
        let mut rows = query.query([summary.sequence])?;
        let mut changes = Vec::new();
        while let Some(row) = rows.next()? {
            changes.push(DayChange {
                date: row.get(0)?,
                before_id: row.get(1)?,
                after_id: row.get(2)?,
                added: serde_json::from_str(&row.get::<_, String>(3)?)?,
                removed: serde_json::from_str(&row.get::<_, String>(4)?)?,
            });
        }
        Ok(Receipt { summary, changes })
    }
}
