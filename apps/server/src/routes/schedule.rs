//! Moves, repeats and task sessions share ordered locks, preview checks and an atomic commit.
use std::collections::{BTreeMap, BTreeSet};

use axum::{Json, extract::State};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::{
    blocks::{parse_hhmm, validate_block_request},
    plans::start_revision,
};
use crate::{
    error::{AppError, AppResult},
    messages,
    models::{Block, BlockStatus, DayPlan, now_timestamp, today_string, validate_date_param},
    revision::normalize_blocks,
    state::AppState,
    storage::groups::Operation,
};

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
enum Kind {
    Move,
    Repeat,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Proposal {
    kind: Kind,
    source: String,
    block: Block,
    dates: Vec<String>,
    start: String,
    // Optional inclusive latest start, expressed in local wall time.
    latest: Option<String>,
}

#[derive(Deserialize)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub(super) enum Mode {
    Preview,
    Commit { fingerprint: String },
}

#[derive(Deserialize)]
pub(super) struct Request<P> {
    #[serde(flatten)]
    pub(super) mode: Mode,
    pub(super) proposal: P,
}

#[derive(Serialize)]
pub(super) struct Preview {
    fingerprint: String,
    slots: BTreeMap<String, Option<String>>,
    // Start of the copy each day already has. Saving leaves these days alone.
    repeated: BTreeMap<String, String>,
}

pub(super) fn digest(bytes: &[u8]) -> String {
    use std::fmt::Write;
    let mut hex = String::with_capacity(64);
    for byte in Sha256::digest(bytes) {
        write!(hex, "{byte:02x}").expect("writing to a string");
    }
    hex
}

impl Proposal {
    fn dates(&self) -> AppResult<BTreeSet<String>> {
        let invalid = || AppError::BadRequest(messages::schedule_dates());
        if self.dates.is_empty()
            || self.dates.len() > 52
            || (self.kind == Kind::Move && self.dates.len() != 1)
        {
            return Err(invalid());
        }
        let today = today_string();
        let mut dates = BTreeSet::from([self.source.clone()]);
        validate_date_param(&self.source)?;
        if self.source < today {
            return Err(invalid());
        }
        for date in &self.dates {
            validate_date_param(date)?;
            if date < &today
                || !dates.insert(date.clone())
                || (self.kind == Kind::Repeat && date <= &self.source)
            {
                return Err(invalid());
            }
        }
        Ok(dates)
    }

    fn validate_source(&self, saved: &DayPlan) -> AppResult<()> {
        let b = &self.block;
        if !saved
            .active_revision()
            .is_some_and(|head| head.blocks.contains(b))
        {
            return Err(AppError::Conflict(messages::schedule_changed()));
        }
        if b.status == BlockStatus::Cancelled
            || (self.kind == Kind::Move
                && (b.is_fixed()
                    || b.status == BlockStatus::Done
                    || b.actual_duration.is_some()
                    || b.focus_rating.is_some()
                    || b.reality.is_some()
                    || b.metadata.contains_key("outcome_completed")))
        {
            return Err(AppError::Conflict(messages::schedule_fixed()));
        }
        validate_block_request(&self.start, b.duration)?;
        if let Some(latest) = &self.latest {
            validate_block_request(latest, b.duration)?;
            if latest < &self.start || b.is_fixed() {
                return Err(AppError::BadRequest(messages::schedule_fixed()));
            }
        }
        Ok(())
    }

    fn occurrence(&self, date: &str) -> AppResult<Block> {
        let mut block = self.block.clone();
        if self.kind == Kind::Repeat {
            let origin = serde_json::to_vec(&(&self.source, &block.id, date))?;
            // Stable per source and day, including after a lost response.
            block.id = digest(&origin)[..16].to_owned();
            block.created_at = now_timestamp();
            block.reality = None;
            block.focus_rating = None;
            block.actual_duration = None;
            block.artifacts.clear();
            block.content_path = None;
            block.status = if self.block.is_fixed() {
                BlockStatus::Confirmed
            } else {
                BlockStatus::Proposed
            };
            block
                .metadata
                .retain(|key, _| matches!(key.as_str(), "project_id" | "goal_id" | "fixed_time"));
            block
                .metadata
                .insert("repeat_source_date".into(), self.source.clone().into());
            block
                .metadata
                .insert("repeat_source_block".into(), self.block.id.clone().into());
        }
        Ok(block)
    }
}

// An exact proposal has no later fallback. Never displace an existing block.
pub(super) fn available_start(
    block: &Block,
    day: &DayPlan,
    earliest: &str,
    latest: Option<&str>,
) -> AppResult<Option<String>> {
    let head = day
        .active_revision()
        .ok_or_else(|| AppError::BadRequest(messages::missing_revision()))?;
    if head.blocks.iter().any(|b| b.id == block.id) {
        return Ok(None);
    }
    let mut start = parse_hhmm(earliest)?;
    let latest = parse_hhmm(latest.unwrap_or(earliest))?;
    let mut busy = head
        .blocks
        .iter()
        .filter(|b| b.status != BlockStatus::Cancelled)
        .collect::<Vec<_>>();
    busy.sort_by_key(|b| &b.start);
    for other in busy {
        let time = parse_hhmm(&other.start)?;
        if time >= start.saturating_add(block.duration) {
            break;
        }
        start = start.max(time.saturating_add(other.duration));
        if start > latest {
            return Ok(None);
        }
    }
    Ok(Some(format!("{:02}:{:02}", start / 60, start % 60)))
}

pub(super) fn revise(
    (mut day, offset): (DayPlan, usize),
    reason: String,
    edit: impl FnOnce(&mut Vec<Block>),
) -> AppResult<(DayPlan, usize)> {
    start_revision(&mut day, offset, Some(reason), None)?;
    let position = offset + day.revisions.len() - 1;
    day.revisions.drain(..day.revisions.len() - 1);
    edit(&mut day.revisions[0].blocks);
    normalize_blocks(&mut day.revisions[0].blocks);
    Ok((day, position))
}

// Always lock in date order, including for two simultaneous opposite moves.
pub(super) async fn lock_dates(
    state: &AppState,
    dates: &BTreeSet<String>,
) -> Vec<tokio::sync::OwnedMutexGuard<()>> {
    let mut guards = Vec::new();
    for day in dates {
        guards.push(state.lock_for_date(day).lock_owned().await);
    }
    guards
}

type Heads = BTreeMap<String, (DayPlan, usize)>;

pub(super) fn reviewed_heads(
    state: &AppState,
    dates: BTreeSet<String>,
    mode: &Mode,
    proposal: &impl Serialize,
) -> AppResult<(Heads, String)> {
    let store = state.planning_store()?;
    let mut heads = BTreeMap::new();
    let mut history = Vec::with_capacity(dates.len());
    for day in dates {
        history.push(store.review_history(&day)?);
        heads.insert(day.clone(), store.load_active(&day)?);
    }
    let fingerprint = digest(&serde_json::to_vec(&(
        store.generation()?,
        proposal,
        &heads,
        history,
    ))?);
    if let Mode::Commit {
        fingerprint: expected,
    } = mode
        && expected != &fingerprint
    {
        return Err(AppError::Conflict(messages::schedule_changed()));
    }
    Ok((heads, fingerprint))
}

pub(super) fn commit(
    state: &AppState,
    changes: &[(DayPlan, usize)],
    id: &str,
    operation: Operation<'_>,
    guard: impl FnOnce(&rusqlite::Transaction<'_>) -> AppResult<()>,
) -> AppResult<()> {
    state
        .planning_store()?
        .append_heads(changes, id, operation, guard)?;
    for (day, _) in changes {
        state.events.send_day("plan_revised", &day.date);
    }
    Ok(())
}

pub(super) async fn schedule(
    State(state): State<AppState>,
    Json(request): Json<Request<Proposal>>,
) -> AppResult<Json<Preview>> {
    let Request { mode, proposal } = request;
    let dates = proposal.dates()?;
    let guards = lock_dates(&state, &dates).await;
    let incoming = match proposal.kind {
        Kind::Move => messages::schedule_from(&proposal.source),
        Kind::Repeat => messages::schedule_repeat(&proposal.source),
    }
    .to_string();
    let outgoing = messages::schedule_move(&proposal.dates[0]).to_string();
    let result = state
        .io(move |state| {
            let _guards = guards;
            let (mut heads, fingerprint) = reviewed_heads(&state, dates, &mode, &proposal)?;
            let source = heads
                .remove(&proposal.source)
                .ok_or_else(|| AppError::BadRequest(messages::schedule_dates()))?;
            proposal.validate_source(&source.0)?;
            let mut slots = BTreeMap::new();
            let mut repeated = BTreeMap::new();
            let mut changes = Vec::new();
            if proposal.kind == Kind::Move {
                changes.push(revise(source, outgoing, |blocks| {
                    blocks.retain(|b| b.id != proposal.block.id);
                })?);
            }
            for (date, day) in heads {
                let mut block = proposal.occurrence(&date)?;
                let slot =
                    available_start(&block, &day.0, &proposal.start, proposal.latest.as_deref())?;
                if proposal.kind == Kind::Repeat
                    && let Some(copy) = day
                        .0
                        .active_revision()
                        .and_then(|head| head.blocks.iter().find(|b| b.id == block.id))
                {
                    repeated.insert(date.clone(), copy.start.clone());
                }
                slots.insert(date, slot.clone());
                if let Some(start) = slot {
                    block.start = start;
                    changes.push(revise(day, incoming.clone(), |blocks| blocks.push(block))?);
                }
            }
            if matches!(mode, Mode::Commit { .. }) {
                let blocked = slots
                    .iter()
                    .any(|(date, slot)| slot.is_none() && !repeated.contains_key(date));
                if blocked || changes.is_empty() {
                    return Err(AppError::Conflict(messages::schedule_conflict()));
                }
                let operation = match proposal.kind {
                    Kind::Move => Operation::Move,
                    Kind::Repeat => Operation::Repeat,
                };
                commit(&state, &changes, &fingerprint, operation, |_| Ok(()))?;
            }
            Ok(Preview {
                fingerprint,
                slots,
                repeated,
            })
        })
        .await?;
    Ok(Json(result))
}
