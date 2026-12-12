//! SQLite history stacks. Only migration, export and explicit replacement need all snapshots.
use super::{StoredDayPlan, revisions, validate_plan};
use crate::{
    error::{AppError, AppResult},
    history::{HISTORY_DEPTH, PlanHistory},
    messages,
    models::{DayPlan, validate_date_param},
};
use rusqlite::{Connection, OptionalExtension, Transaction, params};

pub(super) fn install(tx: &Transaction<'_>, version: u32) -> AppResult<()> {
    if version < 3 {
        tx.execute_batch(include_str!("history.sql"))?;
    }
    tx.execute_batch(include_str!("revisions.sql"))?;
    // Finish the scan before rewriting rows. Keep only one day's history in memory.
    let dates = tx
        .prepare("SELECT date FROM days ORDER BY date")?
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    for date in dates {
        validate_date_param(&date)?;
        let document: String =
            tx.query_row("SELECT document FROM days WHERE date=?1", [&date], |r| {
                r.get(0)
            })?;
        let original: StoredDayPlan = if version == 3 {
            load_version(tx, &date, true)?.ok_or(rusqlite::Error::QueryReturnedNoRows)?
        } else {
            serde_json::from_str(&document)?
        };
        validate_plan(&date, &original.plan)?;
        replace(tx, &original)?;
        if load(tx, &date)?.as_ref() != Some(&original) {
            return Err(AppError::BadRequest(messages::migration_verification()));
        }
    }
    Ok(())
}

pub(super) fn load(db: &Connection, date: &str) -> AppResult<Option<StoredDayPlan>> {
    load_version(db, date, false)
}
pub(super) fn load_version(
    db: &Connection,
    date: &str,
    legacy: bool,
) -> AppResult<Option<StoredDayPlan>> {
    let decode = |s: &str, id| {
        if legacy {
            Ok(serde_json::from_str(s)?)
        } else {
            revisions::read(db, s, id)
        }
    };
    let row = db
        .query_row(
            "SELECT document,has_history FROM days WHERE date=?1",
            [date],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, bool>(1)?)),
        )
        .optional()?;
    let Some((document, has_history)) = row else {
        return Ok(None);
    };
    let mut history = has_history.then(PlanHistory::default);
    if let Some(history) = &mut history {
        let mut query = db
            .prepare("SELECT redo,document,id FROM day_snapshots WHERE date=?1 ORDER BY redo,id")?;
        let mut rows = query.query([date])?;
        while let Some(row) = rows.next()? {
            let stack = if row.get::<_, bool>(0)? {
                &mut history.redo
            } else {
                &mut history.undo
            };
            stack.push_back(decode(&row.get::<_, String>(1)?, row.get(2)?)?);
        }
    }
    Ok(Some(StoredDayPlan {
        plan: decode(&document, 0)?,
        history,
    }))
}

pub(super) fn write(tx: &Transaction<'_>, plan: &DayPlan, has_history: bool) -> AppResult<()> {
    tx.execute("INSERT INTO days(date,document,has_history) VALUES (?1,?2,?3)
        ON CONFLICT(date) DO UPDATE SET document=excluded.document,has_history=excluded.has_history",
        params![plan.date, revisions::header(plan)?,has_history])?;
    revisions::link(tx, plan, 0)?;
    Ok(())
}

pub(super) fn replace(tx: &Transaction<'_>, day: &StoredDayPlan) -> AppResult<()> {
    let date = &day.plan.date;
    write(tx, &day.plan, day.history.is_some())?;
    tx.execute("DELETE FROM day_snapshots WHERE date=?1", [date])?;
    if let Some(history) = &day.history {
        let mut insert =
            tx.prepare("INSERT INTO day_snapshots (date,redo,document) VALUES (?1,?2,?3)")?;
        for (redo, stack) in [(false, &history.undo), (true, &history.redo)] {
            for plan in stack {
                validate_plan(date, plan)?;
                let id = insert.insert(params![date, redo, revisions::header(plan)?])?;
                revisions::link(tx, plan, id)?;
            }
        }
    }
    revisions::collect(tx, date)
}

// The date lock covers the entire edit. Copy the persisted pre-edit document
// directly, without decoding it again or rewriting any older snapshots.
fn push_current(tx: &Transaction<'_>, date: &str, redo: bool) -> AppResult<usize> {
    let changed=tx.execute("INSERT INTO day_snapshots(date,redo,document) SELECT date,?2,document FROM days WHERE date=?1",
        params![date,redo])?;
    if changed == 1 {
        tx.execute("INSERT INTO revision_links SELECT date,?2,position,digest FROM revision_links WHERE date=?1 AND snapshot=0",params![date,tx.last_insert_rowid()])?;
    }
    Ok(changed)
}

pub(super) fn edit(tx: &Transaction<'_>, plan: &DayPlan) -> AppResult<()> {
    edit_with(tx, &plan.date, || write(tx, plan, true))
}

/// A compact replan has exactly one new head. The existing links are
/// immutable and the undo snapshot keeps the old head even for revision A.
pub(super) fn append_head(tx: &Transaction<'_>, plan: &DayPlan, position: usize) -> AppResult<()> {
    if plan.revisions.len() != 1 {
        return Err(AppError::BadRequest(messages::plan_schema()));
    }
    if position == 0 {
        return edit(tx, plan);
    }
    let date = &plan.date;
    // Imported revision names need not be consecutive. Preserve the same
    // uniqueness check as full-plan validation without hydrating old blocks.
    let (count, last, duplicate): (i64, Option<i64>, bool) = tx.query_row(
        "SELECT count(*),max(l.position),coalesce(max(json_extract(c.document,'$.id')=?2),0)
         FROM revision_links l JOIN revision_content c USING(date,digest)
         WHERE l.date=?1 AND l.snapshot=0",
        params![date, plan.revisions[0].id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    if count != position as i64 || last != Some(position as i64 - 1) {
        return Err(AppError::BadRequest(messages::database_integrity()));
    }
    if duplicate {
        return Err(AppError::BadRequest(messages::revision_id()));
    }
    edit_with(tx, date, || {
        tx.execute(
            "UPDATE days SET document=?2,has_history=1 WHERE date=?1",
            params![date, revisions::counted_header(plan, position + 1)?],
        )?;
        revisions::link_from(tx, plan, 0, position)
    })
}

fn edit_with(
    tx: &Transaction<'_>,
    date: &str,
    write_head: impl FnOnce() -> AppResult<()>,
) -> AppResult<()> {
    let first = push_current(tx, date, false)? == 0;
    write_head()?;
    if first {
        // An untouched day exists only as a deterministic, virtual revision A.
        let bootstrap = DayPlan::bootstrap(date);
        tx.execute(
            "INSERT INTO day_snapshots(date,redo,document) VALUES (?1,0,?2)",
            params![date, revisions::header(&bootstrap)?],
        )?;
        revisions::link(tx, &bootstrap, tx.last_insert_rowid())?;
    }
    tx.execute("DELETE FROM day_snapshots WHERE date=?1 AND redo=1", [date])?;
    tx.execute(
        "DELETE FROM day_snapshots WHERE id IN (
        SELECT id FROM day_snapshots WHERE date=?1 AND redo=0 ORDER BY id DESC LIMIT -1 OFFSET ?2)",
        params![date, HISTORY_DEPTH as i64],
    )?;
    Ok(())
}

pub(super) fn step(tx: &Transaction<'_>, date: &str, redo: bool) -> AppResult<DayPlan> {
    let sql = "SELECT id,document FROM day_snapshots
        WHERE date=?1 AND redo=?2 ORDER BY id DESC LIMIT 1";
    let (id, document) = tx
        .query_row(sql, params![date, redo], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
        })
        .optional()?
        .ok_or_else(|| {
            AppError::BadRequest(if redo {
                messages::redo()
            } else {
                messages::undo()
            })
        })?;
    let next = revisions::read(tx, &document, id)?;
    validate_plan(date, &next)?;
    push_current(tx, date, !redo)?;
    tx.execute("DELETE FROM day_snapshots WHERE id=?1", [id])?;
    write(tx, &next, true)?;
    Ok(next)
}
