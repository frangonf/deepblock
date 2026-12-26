use crate::{
    error::{AppError, AppResult},
    models::{
        BlockOutcomeRequest, BlockStatus, ChangeLogEntry, ChangeType, DayPlan, now_timestamp,
        today_string,
    },
    routes::blocks::{PlanDateQuery, active_block_index, block_update_details, resolve_plan_date},
    state::AppState,
};
use axum::{
    Json,
    extract::{Path, Query, State},
};
use serde_json::Value;

/// Annotate the active head's outcome without changing scheduling intent or
/// applying the automatic plan-revision policy, including for historical days.
pub async fn patch_outcome(
    State(state): State<AppState>,
    Path(block_id): Path<String>,
    Query(query): Query<PlanDateQuery>,
    Json(request): Json<BlockOutcomeRequest>,
) -> AppResult<Json<DayPlan>> {
    let date = resolve_plan_date(query.date)?;
    if date > today_string() {
        return Err(AppError::BadRequest(crate::messages::outcome_date()));
    }
    if request
        .actual_duration
        .flatten()
        .is_some_and(|minutes| minutes > 1440)
    {
        return Err(AppError::BadRequest(crate::messages::actual_duration()));
    }
    if request
        .interruption_minutes
        .flatten()
        .is_some_and(|minutes| minutes > 1440)
    {
        return Err(AppError::BadRequest(crate::messages::interruption_minutes()));
    }
    if request
        .focus_rating
        .flatten()
        .is_some_and(|rating| !(1..=5).contains(&rating))
    {
        return Err(AppError::BadRequest(crate::messages::focus_rating()));
    }
    let lock = state.lock_for_date(&date);
    let _guard = lock.lock().await;
    let mut plan = state.load_plan_async(&date).await?;
    let index = active_block_index(&plan, &block_id)?;
    let before = plan
        .revisions
        .last()
        .ok_or_else(|| AppError::BadRequest(crate::messages::no_revision()))?
        .blocks[index]
        .clone();
    if before.status == BlockStatus::Cancelled {
        return Err(AppError::BadRequest(crate::messages::cancelled_outcome()));
    }
    let mut after = before.clone();
    if let Some(value) = request.actual_duration {
        after.actual_duration = value;
    }
    if let Some(value) = request.focus_rating {
        after.focus_rating = value;
    }
    for (key, field) in [
        (
            "outcome_completed",
            request.completed.map(|v| v.map(Value::from)),
        ),
        (
            "outcome_interruption_minutes",
            request.interruption_minutes.map(|v| v.map(Value::from)),
        ),
    ] {
        match field {
            Some(Some(value)) => {
                after.metadata.insert(key.into(), value);
            }
            Some(None) => {
                after.metadata.remove(key);
            }
            None => {}
        }
    }
    if before == after {
        return Ok(Json(plan));
    }
    let details = block_update_details(&before, &after);
    plan.active_revision_mut()
        .ok_or_else(|| AppError::BadRequest(crate::messages::no_revision()))?
        .blocks[index] = after;
    plan.change_log.push(ChangeLogEntry {
        timestamp: now_timestamp(),
        change_type: ChangeType::Update,
        block_id,
        block_label: before.label,
        details,
    });
    let plan = state.commit_edit_async(plan).await?;
    state.events.send_day("block_outcome_updated", &plan.date);
    Ok(Json(plan))
}
