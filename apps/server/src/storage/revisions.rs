//! Revision payloads are immutable. Heads and bounded undo stacks share their links.
use crate::{
    error::{AppError, AppResult},
    messages,
    models::{ChangeLogEntry, DayPlan},
};
use rusqlite::{Connection, Transaction, params};
use sha2::{Digest, Sha256};

#[derive(serde::Serialize, serde::Deserialize)]
struct Header<'a> {
    schema_version: u8,
    date: std::borrow::Cow<'a, str>,
    revision_count: usize,
    note_path: Option<String>,
    change_log: std::borrow::Cow<'a, [ChangeLogEntry]>,
}

pub(super) fn header(day: &DayPlan) -> AppResult<String> {
    counted_header(day, day.revisions.len())
}

pub(super) fn counted_header(day: &DayPlan, revision_count: usize) -> AppResult<String> {
    Ok(serde_json::to_string(&Header {
        schema_version: day.schema_version,
        date: day.date.as_str().into(),
        revision_count,
        note_path: day.note_path.clone(),
        change_log: day.change_log.as_slice().into(),
    })?)
}

pub(super) fn link(tx: &Transaction<'_>, plan: &DayPlan, snapshot: i64) -> AppResult<()> {
    link_from(tx, plan, snapshot, 0)
}

pub(super) fn link_from(
    tx: &Transaction<'_>,
    plan: &DayPlan,
    snapshot: i64,
    offset: usize,
) -> AppResult<()> {
    let date = &plan.date;
    let mut store = tx.prepare_cached(
        "INSERT INTO revision_content(date,digest,document)
        VALUES (?1,?2,?3) ON CONFLICT(date,digest) DO NOTHING",
    )?;
    let mut link=tx.prepare_cached("INSERT INTO revision_links(date,snapshot,position,digest)
        VALUES (?1,?2,?3,?4) ON CONFLICT(date,snapshot,position) DO UPDATE SET digest=excluded.digest
        WHERE digest<>excluded.digest")?;
    for (pos, rev) in plan.revisions.iter().enumerate() {
        let text = serde_json::to_string(rev)?;
        let key: [u8; 32] = Sha256::digest(text.as_bytes()).into();
        store.execute(params![date, key, text])?;
        link.execute(params![date, snapshot, (offset + pos) as i64, key])?;
    }
    tx.execute(
        "DELETE FROM revision_links WHERE date=?1 AND snapshot=?2 AND position>=?3",
        params![date, snapshot, (offset + plan.revisions.len()) as i64],
    )?;
    Ok(())
}

pub(super) fn collect(tx: &Transaction<'_>, date: &str) -> AppResult<()> {
    tx.execute(
        "DELETE FROM revision_content AS c WHERE date=?1 AND NOT EXISTS
        (SELECT 1 FROM revision_links AS l WHERE l.date=c.date AND l.digest=c.digest)",
        [date],
    )?;
    Ok(())
}

pub(super) fn read(db: &Connection, document: &str, snapshot: i64) -> AppResult<DayPlan> {
    read_view(db, document, snapshot, false).map(|(day, _)| day)
}

// Offset counts the immutable prefix omitted from a compact view.
pub(super) fn read_view(
    db: &Connection,
    document: &str,
    snapshot: i64,
    active: bool,
) -> AppResult<(DayPlan, usize)> {
    let header: Header<'_> = serde_json::from_str(document)?;
    let offset = if active {
        header.revision_count.saturating_sub(1)
    } else {
        0
    };
    let mut query = db.prepare_cached(
        "SELECT l.position,c.document FROM revision_links l
        JOIN revision_content c USING(date,digest)
        WHERE l.date=?1 AND l.snapshot=?2 AND l.position>=?3 ORDER BY l.position",
    )?;
    let mut rows = query.query(params![header.date.as_ref(), snapshot, offset as i64])?;
    let mut revisions = Vec::new();
    while let Some(row) = rows.next()? {
        if row.get::<_, i64>(0)? != (offset + revisions.len()) as i64 {
            return Err(AppError::BadRequest(messages::database_integrity()));
        }
        revisions.push(serde_json::from_str(&row.get::<_, String>(1)?)?);
    }
    if revisions.is_empty() || header.revision_count != offset + revisions.len() {
        return Err(AppError::BadRequest(messages::database_integrity()));
    }
    Ok((
        DayPlan {
            schema_version: header.schema_version,
            date: header.date.into_owned(),
            revisions,
            note_path: header.note_path,
            change_log: header.change_log.into_owned(),
        },
        offset,
    ))
}
