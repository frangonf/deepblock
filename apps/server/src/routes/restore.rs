use std::collections::{BTreeMap, BTreeSet};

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
    // Legacy servers ignore unknown JSON fields. Distinct modes keep an
    // older server from treating a selective commit as a full restore.
    PreviewSelected,
    CommitSelected,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct RestoreRequest {
    mode: Mode,
    base_revision: Revision,
    source_revision: Revision,
    // None retains the full restore used by existing clients. An empty
    // selection must never silently become a full restore.
    #[serde(default, deserialize_with = "selected_ids")]
    block_ids: Option<Vec<String>>,
}

fn selected_ids<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Vec<String>>, D::Error> {
    Vec::deserialize(d).map(Some)
}

pub(super) fn fixed(block: &Block) -> bool {
    block.status != BlockStatus::Cancelled
        && block
            .metadata
            .get("fixed_time")
            .and_then(|value| value.as_bool())
            .unwrap_or(block.status == BlockStatus::Confirmed)
}

// Restore planning fields while retaining current feedback and attachments on shared blocks.
// A time-window audit only describes the interval against which it was recorded.
fn schedule(
    source: &Revision,
    active: &Revision,
    selection: Option<&[String]>,
) -> AppResult<Vec<Block>> {
    let current: BTreeMap<_, _> = active.blocks.iter().map(|b| (&b.id, b)).collect();
    let ids = selection.map(|ids| ids.iter().map(String::as_str).collect::<BTreeSet<_>>());
    let mut blocks = if let Some(selected) = &ids {
        let known: BTreeSet<_> = source
            .blocks
            .iter()
            .chain(&active.blocks)
            .map(|b| b.id.as_str())
            .collect();
        if selected.is_empty()
            || selected.len() != selection.unwrap_or_default().len()
            || !selected.is_subset(&known)
        {
            return Err(AppError::BadRequest(messages::restore_selection()));
        }
        let mut merged = active
            .blocks
            .iter()
            .filter(|b| !selected.contains(b.id.as_str()))
            .chain(
                source
                    .blocks
                    .iter()
                    .filter(|b| selected.contains(b.id.as_str())),
            )
            .cloned()
            .collect::<Vec<_>>();
        crate::revision::normalize_blocks(&mut merged);
        merged
    } else {
        source.blocks.clone()
    };
    for block in &mut blocks {
        validate_block_request(&block.start, block.duration)?;
        if ids
            .as_ref()
            .is_some_and(|set| !set.contains(block.id.as_str()))
        {
            continue;
        }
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
    if let Some(selected) = &ids {
        // Restoring one side of a swap must not push an unrelated block.
        // Leave existing overlaps between untouched blocks alone.
        let mut last_end = 0;
        let mut selected_end = 0;
        for block in blocks.iter().filter(|b| b.status != BlockStatus::Cancelled) {
            let start = parse_hhmm(&block.start)?;
            let chosen = selected.contains(block.id.as_str());
            if start < selected_end || (chosen && start < last_end) {
                return Err(AppError::Conflict(messages::restore_overlap(&block.label)));
            }
            last_end = last_end.max(start + block.duration);
            if chosen {
                selected_end = start + block.duration;
            }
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
    if matches!(request.mode, Mode::PreviewSelected | Mode::CommitSelected)
        != request.block_ids.is_some()
    {
        return Err(AppError::BadRequest(messages::restore_selection()));
    }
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
    let blocks = schedule(source, active, request.block_ids.as_deref())?;
    let reason = match &request.block_ids {
        Some(_) => messages::restore_selected(&source.id),
        None => messages::restore_reason(&source.id),
    }
    .to_string();
    append_revision(&mut plan, Some(reason), RevisionCopyMode::Empty)?;
    let revision = plan
        .active_revision_mut()
        .ok_or_else(|| AppError::BadRequest(messages::missing_revision()))?;
    revision.blocks = blocks;
    let result = revision.clone();
    if matches!(request.mode, Mode::Commit | Mode::CommitSelected) {
        state.commit_edit_async(plan).await?;
        state.events.send_day("plan_revised", &date);
    }
    Ok(Json(result))
}
