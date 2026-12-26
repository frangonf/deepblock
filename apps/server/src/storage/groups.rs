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
    Sessions {
        submission: &'a str,
        agent: Option<&'a str>,
    },
}

impl PlanningStore {
    // Undo can return a day to byte-identical content. A later intentional
    // repeat or move still needs a new identity, even with the same slots.
    pub(crate) fn last_group(&self, date: &str) -> AppResult<Option<i64>> {
        Ok(self.lock()?.query_row(
            "SELECT max(group_sequence) FROM schedule_group_days WHERE date=?1",
            [date],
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
    let (kind, submission, agent) = match operation {
        Operation::Move => ("move", None, None),
        Operation::Repeat => ("repeat", None, None),
        Operation::Sessions { submission, agent } => ("sessions", Some(submission), agent),
    };
    let inserted = tx.execute(
        "INSERT INTO schedule_groups (id,created_at,kind,submission_id,agent)
        VALUES (?1,?2,?3,?4,?5) ON CONFLICT DO NOTHING",
        params![id, now_timestamp(), kind, submission, agent],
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
