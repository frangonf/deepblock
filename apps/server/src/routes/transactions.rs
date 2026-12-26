use super::schedule::{self, Mode};
use crate::{
    error::{AppError, AppResult},
    messages,
    models::{ChangeLogEntry, ChangeType, now_timestamp, validate_date_param},
    state::AppState,
    storage::groups::{DayChange, Operation, Receipt, Summary},
};
use axum::{
    Json,
    extract::{Path, Query, State},
};

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Filter {
    date: Option<String>,
    submission_id: Option<String>,
    before: Option<i64>,
    limit: Option<u16>,
}

pub(super) async fn list(
    State(state): State<AppState>,
    Query(filter): Query<Filter>,
) -> AppResult<Json<Vec<Summary>>> {
    if let Some(date) = &filter.date {
        validate_date_param(date)?;
    }
    let limit = filter.limit.unwrap_or(25);
    let before = filter.before.unwrap_or(i64::MAX);
    if !(1..=100).contains(&limit) || before <= 0 {
        return Err(AppError::BadRequest(messages::group_range()));
    }
    state
        .io(move |s| {
            s.planning_store()?
                .groups(
                    filter.date.as_deref(),
                    filter.submission_id.as_deref(),
                    before,
                    limit,
                )
                .map(Json)
        })
        .await
}

pub(super) async fn show(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> AppResult<Json<Receipt>> {
    state
        .io(move |s| s.planning_store()?.receipt(&id).map(Json))
        .await
}

#[derive(serde::Serialize)]
pub(super) struct Reversal {
    original: String,
    fingerprint: String,
    changes: Vec<DayChange>,
}

// Restore only what this operation removed. Whole-day snapshots could erase
// unrelated edits made between the original action and this review.
pub(super) async fn undo(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(mode): Json<Mode>,
) -> AppResult<Json<Reversal>> {
    let key = id.clone();
    let receipt = state.io(move |s| s.planning_store()?.receipt(&key)).await?;
    if receipt.summary.reverses.is_some() || receipt.summary.reversed_by.is_some() {
        return Err(AppError::Conflict(messages::group_reversed()));
    }
    let dates = receipt.summary.dates.into_iter().collect();
    let locks = schedule::lock_dates(&state, &dates).await;
    let reason = messages::group_reason().to_string();
    state
        .io(move |s| {
            let _locks = locks;
            let (mut heads, fingerprint) =
                schedule::reviewed_heads(&s, dates, &mode, &("reverse", &id))?;
            let now = chrono::Local::now();
            let today = now.date_naive().to_string();
            let minute = now.format("%H:%M").to_string();
            let mut plans = Vec::new();
            let mut changes = Vec::new();
            for change in receipt.changes {
                let date = change.date;
                let conflict = || AppError::Conflict(messages::group_conflict(&date));
                if date < today {
                    return Err(AppError::Conflict(messages::group_past(&date)));
                }
                for block in change.added.iter().chain(&change.removed) {
                    if date == today && block.start <= minute {
                        return Err(AppError::Conflict(messages::group_past(&date)));
                    }
                    if s.planning_store()?.later_group_touches(
                        receipt.summary.sequence,
                        &date,
                        &block.id,
                    )? {
                        return Err(conflict());
                    }
                }
                let original = heads.remove(&date).ok_or_else(conflict)?;
                let mut day = original.0.clone();
                let active = day.active_revision_mut().ok_or_else(conflict)?;
                let before_id = active.id.clone();
                for block in &change.added {
                    let position = active
                        .blocks
                        .iter()
                        .position(|saved| saved == block)
                        .ok_or_else(conflict)?;
                    active.blocks.remove(position);
                }
                for block in &change.removed {
                    if schedule::available_start(block, &day, &block.start, None)?.is_none() {
                        return Err(conflict());
                    }
                    day.active_revision_mut()
                        .ok_or_else(conflict)?
                        .blocks
                        .push(block.clone());
                }
                // The input has already been checked and modified on a private copy.
                // Append from the original saved head so emptying A cannot reuse A.
                let restored =
                    std::mem::take(&mut day.active_revision_mut().ok_or_else(conflict)?.blocks);

                let (mut plan, position) =
                    schedule::revise(original, reason.clone(), |blocks| *blocks = restored)?;
                for (blocks, kind) in [
                    (&change.added, ChangeType::Delete),
                    (&change.removed, ChangeType::Add),
                ] {
                    for block in blocks {
                        plan.change_log.push(ChangeLogEntry {
                            timestamp: now_timestamp(),
                            change_type: kind,
                            block_id: block.id.clone(),
                            block_label: block.label.clone(),
                            details: std::collections::BTreeMap::from([(
                                "reverses".into(),
                                id.clone().into(),
                            )]),
                        });
                    }
                }
                changes.push(DayChange {
                    date,
                    before_id,
                    after_id: plan.revisions[0].id.clone(),
                    added: change.removed,
                    removed: change.added,
                });
                plans.push((plan, position));
            }
            if matches!(mode, Mode::Commit { .. }) {
                schedule::commit(
                    &s,
                    &plans,
                    &fingerprint,
                    Operation::Reversal { original: &id },
                    |_| Ok(()),
                )?;
            }
            Ok(Json(Reversal {
                original: id,
                fingerprint,
                changes,
            }))
        })
        .await
}
