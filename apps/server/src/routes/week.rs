//! A week alternative is a set of exact relocations. The browser keeps the
//! alternatives. Only the reviewed selection becomes a saved group of moves.
use std::collections::{BTreeMap, BTreeSet};

use axum::{
    Json,
    extract::{Query, State},
};
use chrono::{Datelike, Local, NaiveDate, Weekday};
use serde::{Deserialize, Serialize};

use super::{
    blocks::validate_block_request,
    schedule::{self, Mode, Request},
};
use crate::{
    error::{AppError, AppResult},
    messages,
    models::{Block, BlockStatus, ChangeLogEntry, ChangeType, now_timestamp, validate_date_param},
    state::AppState,
    storage::groups::Operation,
};

#[derive(Deserialize)]
pub(super) struct Window {
    first: String,
}

impl Window {
    fn dates(&self) -> AppResult<BTreeSet<String>> {
        validate_date_param(&self.first)?;
        let date = self.first.parse::<NaiveDate>().map_err(|_| invalid())?;
        if date.weekday() != Weekday::Mon {
            return Err(invalid());
        }
        let dates = date
            .iter_days()
            .take(7)
            .map(|d| d.to_string())
            .collect::<BTreeSet<_>>();
        if dates.len() != 7 || dates.iter().any(|d| d.len() != 10) {
            return Err(invalid());
        }
        Ok(dates)
    }
}

fn invalid() -> AppError {
    AppError::BadRequest(messages::week_selection())
}

fn stale() -> AppError {
    AppError::Conflict(messages::schedule_changed())
}

fn key(date: &str, block: &Block) -> AppResult<String> {
    Ok(schedule::digest(&serde_json::to_vec(&(date, block))?))
}

#[derive(Serialize)]
pub(super) struct Week {
    base: String,
    blocks: Vec<Slot>,
}

#[derive(Serialize)]
struct Slot {
    key: String,
    date: String,
    start: String,
    duration: u16,
    label: String,
    flexible: bool,
}

pub(super) async fn read(
    State(state): State<AppState>,
    Query(window): Query<Window>,
) -> AppResult<Json<Week>> {
    let dates = window.dates()?;
    let locks = schedule::lock_dates(&state, &dates).await;
    state
        .io(move |s| {
            let _locks = locks;
            let (heads, base) =
                schedule::reviewed_heads(&s, dates, &Mode::Preview, &("week", &window.first))?;
            let mut blocks = Vec::new();
            for (date, (day, _)) in heads {
                let revision = day.active_revision().ok_or_else(stale)?;
                for b in &revision.blocks {
                    if b.status != BlockStatus::Cancelled {
                        blocks.push(Slot {
                            key: key(&date, b)?,
                            date: date.clone(),
                            start: b.start.clone(),
                            duration: b.duration,
                            label: b.label.clone(),
                            flexible: b.can_reschedule(),
                        });
                    }
                }
            }
            Ok(Json(Week { base, blocks }))
        })
        .await
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Proposal {
    first: String,
    base: String,
    moves: Vec<Move>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Move {
    key: String,
    date: String,
    start: String,
}

#[derive(Serialize)]
pub(super) struct Preview {
    fingerprint: String,
}

pub(super) async fn merge(
    State(state): State<AppState>,
    Json(Request { mode, proposal }): Json<Request<Proposal>>,
) -> AppResult<Json<Preview>> {
    let dates = Window {
        first: proposal.first.clone(),
    }
    .dates()?;
    if !(1..=256).contains(&proposal.moves.len()) {
        return Err(invalid());
    }
    let locks = schedule::lock_dates(&state, &dates).await;
    let reason = messages::week_reason().to_string();
    state
        .io(move |s| {
            let _locks = locks;
            let (mut heads, base) =
                schedule::reviewed_heads(&s, dates, &Mode::Preview, &("week", &proposal.first))?;
            // The base already binds all seven heads, undo stacks and the dataset.
            let fingerprint = schedule::digest(&serde_json::to_vec(&("merge_week", &proposal))?);
            if base != proposal.base
                || matches!(&mode, Mode::Commit{fingerprint: expected} if expected!=&fingerprint)
            {
                return Err(stale());
            }
            let now = Local::now();
            let today = now.date_naive().to_string();
            let minute = now.format("%H:%M").to_string();
            let future =
                |date: &str, start: &str| (date, start) > (today.as_str(), minute.as_str());
            let mut sources = BTreeMap::new();
            for (date, (day, _)) in &heads {
                for b in &day.active_revision().ok_or_else(stale)?.blocks {
                    sources.insert(key(date, b)?, (date.clone(), b));
                }
            }
            let mut affected = BTreeSet::new();
            let mut changes = Vec::new();
            for target in &proposal.moves {
                let (source, block) = sources.remove(&target.key).ok_or_else(stale)?;
                validate_block_request(&target.start, block.duration)?;
                if !heads.contains_key(&target.date)
                    || (source == target.date && block.start == target.start)
                {
                    return Err(invalid());
                }
                if !block.can_reschedule()
                    || !future(&source, &block.start)
                    || !future(&target.date, &target.start)
                {
                    return Err(AppError::Conflict(messages::week_protected()));
                }
                affected.insert(source.clone());
                affected.insert(target.date.clone());
                changes.push((source, block.clone(), target));
            }
            let mut plans = BTreeMap::new();
            for date in affected {
                let original = heads.remove(&date).ok_or_else(stale)?;
                // Remove all sources before placing any destination so swaps are
                // possible. Unselected sources still occupy their original slots.
                let plan = schedule::revise(original, reason.clone(), |blocks| {
                    blocks.retain(|b| {
                        !changes
                            .iter()
                            .any(|(source, old, _)| source == &date && old.id == b.id)
                    });
                })?;
                plans.insert(date, plan);
            }
            for (source, mut block, target) in changes {
                let details = BTreeMap::from([
                    ("from_date".into(), source.clone().into()),
                    ("from_start".into(), block.start.clone().into()),
                    ("to_date".into(), target.date.clone().into()),
                    ("to_start".into(), target.start.clone().into()),
                ]);
                let log = |change_type| ChangeLogEntry {
                    timestamp: now_timestamp(),
                    change_type,
                    block_id: block.id.clone(),
                    block_label: block.label.clone(),
                    details: details.clone(),
                };
                let same = source == target.date;
                if !same {
                    plans
                        .get_mut(&source)
                        .ok_or_else(stale)?
                        .0
                        .change_log
                        .push(log(ChangeType::Delete));
                }
                let (day, _) = plans.get_mut(&target.date).ok_or_else(stale)?;
                if schedule::available_start(&block, day, &target.start, None)?.is_none() {
                    return Err(AppError::Conflict(messages::schedule_conflict()));
                }
                day.change_log.push(log(if same {
                    ChangeType::Move
                } else {
                    ChangeType::Add
                }));
                block.start = target.start.clone();
                day.active_revision_mut()
                    .ok_or_else(stale)?
                    .blocks
                    .push(block);
            }
            if matches!(mode, Mode::Commit { .. }) {
                let mut plans: Vec<_> = plans.into_values().collect();
                for (day, _) in &mut plans {
                    crate::revision::normalize_blocks(&mut day.revisions[0].blocks);
                }
                schedule::commit(&s, &plans, &fingerprint, Operation::Move, |_| Ok(()))?;
            }
            Ok(Json(Preview { fingerprint }))
        })
        .await
}
