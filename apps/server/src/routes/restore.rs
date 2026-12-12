use std::collections::BTreeMap;

use axum::{
    Json,
    extract::{Query, State},
};
use serde::Deserialize;

use super::blocks::{PlanDateQuery, parse_hhmm, resolve_plan_date, validate_block_request};
use crate::{
    error::{AppError, AppResult},
    messages,
    models::{Block, BlockStatus, Revision, RevisionCopyMode, today_string},
    revision::append_revision,
    state::AppState,
};

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Mode {
    Preview,
    Commit,
}

#[derive(Deserialize)]
pub(super) struct RestoreRequest {
    mode: Mode,
    base_revision: Revision,
    source_revision: Revision,
}

fn fixed(block: &Block) -> bool {
    block.status != BlockStatus::Cancelled
        && block
            .metadata
            .get("fixed_time")
            .and_then(|value| value.as_bool())
            .unwrap_or(block.status == BlockStatus::Confirmed)
}

// Restore planning fields while retaining current feedback and attachments on shared blocks.
// A time-window audit only describes the interval against which it was recorded.
fn schedule(source: &Revision, active: &Revision) -> AppResult<Vec<Block>> {
    let current: BTreeMap<_, _> = active.blocks.iter().map(|b| (&b.id, b)).collect();
    let mut blocks = source.blocks.clone();
    for block in &mut blocks {
        validate_block_request(&block.start, block.duration)?;
        if let Some(latest) = current.get(&block.id) {
            block.actual_duration = latest.actual_duration;
            block.focus_rating = latest.focus_rating;
            block.artifacts.clone_from(&latest.artifacts);
            block.reality = if block.start == latest.start
                && block.duration == latest.duration
                && block.block_type == latest.block_type
            {
                latest.reality.clone()
            } else {
                None
            };
            if latest.status == BlockStatus::Done || block.status == BlockStatus::Done {
                block.status = latest.status;
            }
            for key in ["outcome_completed", "fixed_time"] {
                if let Some(value) = latest.metadata.get(key) {
                    block.metadata.insert(key.into(), value.clone());
                } else {
                    block.metadata.remove(key);
                }
            }
            if fixed(latest) && !fixed(block) {
                block.metadata.insert("fixed_time".into(), true.into());
            }
        }
    }

    for locked in active.blocks.iter().filter(|block| fixed(block)) {
        let conflict = || AppError::Conflict(messages::restore_fixed(&locked.label, &locked.start));
        let start = parse_hhmm(&locked.start)?;
        let mut retained = false;
        for block in blocks
            .iter()
            .filter(|block| block.status != BlockStatus::Cancelled)
        {
            if block.id == locked.id {
                retained = block.start == locked.start && block.duration == locked.duration;
            } else {
                let other = parse_hhmm(&block.start)?;
                if other < start.saturating_add(locked.duration) && start < other + block.duration {
                    return Err(conflict());
                }
            }
        }
        if !retained {
            return Err(conflict());
        }
    }
    if blocks == active.blocks {
        return Err(AppError::BadRequest(messages::restore_same()));
    }
    Ok(blocks)
}

/// Both steps resolve the same stored snapshots under the date lock. Only commit
/// persists the appended revision and one undo point.
pub(super) async fn restore_revision(
    State(state): State<AppState>,
    Query(query): Query<PlanDateQuery>,
    Json(request): Json<RestoreRequest>,
) -> AppResult<Json<Revision>> {
    let date = resolve_plan_date(query.date)?;
    let lock = state.lock_for_date(&date);
    let _guard = lock.lock().await;
    if date < today_string() {
        return Err(AppError::BadRequest(messages::restore_date()));
    }
    let mut plan = state.load_plan_async(&date).await?;
    let (active, earlier) = plan
        .revisions
        .split_last()
        .ok_or_else(|| AppError::BadRequest(messages::missing_revision()))?;
    if active != &request.base_revision {
        return Err(AppError::Conflict(messages::draft_conflict()));
    }
    let source = earlier
        .iter()
        .find(|saved| *saved == &request.source_revision)
        .ok_or_else(|| AppError::Conflict(messages::restore_source()))?;
    let blocks = schedule(source, active)?;
    let reason = messages::restore_reason(&source.id).to_string();
    let history = if matches!(request.mode, Mode::Commit) {
        let mut history = state.load_history_async(&date).await?;
        history.snapshot(&plan);
        Some(history)
    } else {
        None
    };
    append_revision(&mut plan, Some(reason), RevisionCopyMode::Empty)?;
    let revision = plan
        .active_revision_mut()
        .ok_or_else(|| AppError::BadRequest(messages::missing_revision()))?;
    revision.blocks = blocks;
    let result = revision.clone();
    if let Some(history) = history {
        state.commit_plan_async(&plan, &history).await?;
        state.events.send_refresh("plan_revised");
    }
    Ok(Json(result))
}
