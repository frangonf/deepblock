use std::collections::BTreeMap;

use axum::{
    Json,
    extract::{Query, State},
};
use serde_json::Value;

use crate::{
    error::{AppError, AppResult},
    models::{
        AddBlockRequest, Block, ChangeLogEntry, ChangeType, DayPlan, ReplanOperation,
        ReplanRequest, ReviseRequest, RevisionCopyMode, now_timestamp, today_string,
    },
    revision::{append_revision, normalize_blocks},
    routes::blocks::{
        active_block_index, block_update_details, displace_overlapping_blocks, resolve_plan_date,
        validate_block_request,
    },
    state::AppState,
};

/// Tells a verified retry from a first save. Listed in the CORS policy so
/// allowed browser origins can read it.
pub(super) const REPLAYED_HEADER: &str = "x-deepblock-replayed";

#[derive(Default, serde::Deserialize)]
pub struct PlanQuery {
    date: Option<String>,
    #[serde(default)]
    active: bool,
}

async fn read_plan(state: &AppState, date: String, active: bool) -> AppResult<(DayPlan, usize)> {
    if active {
        state
            .io(move |s| s.planning_store()?.load_active(&date))
            .await
    } else {
        Ok((state.load_plan_async(&date).await?, 0))
    }
}

pub async fn get_today_plan(
    State(state): State<AppState>,
    Query(query): Query<PlanQuery>,
) -> AppResult<Json<DayPlan>> {
    Ok(Json(
        read_plan(&state, today_string(), query.active).await?.0,
    ))
}

pub async fn get_plan_by_date(
    State(state): State<AppState>,
    axum::extract::Path(date): axum::extract::Path<String>,
    Query(query): Query<PlanQuery>,
) -> AppResult<Json<DayPlan>> {
    crate::models::validate_date_param(&date)?;
    Ok(Json(read_plan(&state, date, query.active).await?.0))
}

pub async fn revise_plan(
    State(state): State<AppState>,
    Json(request): Json<ReviseRequest>,
) -> AppResult<Json<DayPlan>> {
    let date = today_string();
    let date_lock = state.lock_for_date(&date);
    let _date_guard = date_lock.lock().await;
    let mut plan = state.load_plan_async(&date).await?;

    let copy_mode = match (request.copy_mode, request.copy_future_blocks) {
        (Some(mode), _) => mode,
        (None, Some(true)) => RevisionCopyMode::All,
        (None, Some(false)) => RevisionCopyMode::FromNow,
        (None, None) => {
            state
                .settings
                .read()
                .await
                .client
                .default_revision_copy_mode
        }
    };

    append_revision(&mut plan, request.reason, copy_mode)?;

    let plan = state.commit_edit_async(plan).await?;
    state.events.send_day("plan_revised", &plan.date);

    Ok(Json(plan))
}

pub async fn undo_plan(State(state): State<AppState>) -> AppResult<Json<DayPlan>> {
    let date = today_string();
    let date_lock = state.lock_for_date(&date);
    let _date_guard = date_lock.lock().await;
    let previous_plan = state.step_history_async(date, false).await?;
    state.events.send_day("plan_undo", &previous_plan.date);

    Ok(Json(previous_plan))
}

pub async fn redo_plan(State(state): State<AppState>) -> AppResult<Json<DayPlan>> {
    let date = today_string();
    let date_lock = state.lock_for_date(&date);
    let _date_guard = date_lock.lock().await;
    let next_plan = state.step_history_async(date, true).await?;
    state.events.send_day("plan_redo", &next_plan.date);

    Ok(Json(next_plan))
}

pub(super) fn validate_agent(agent: Option<&str>) -> AppResult<()> {
    if let Some(label) = agent
        && (label.len() > 64
            || !label
                .as_bytes()
                .first()
                .is_some_and(u8::is_ascii_alphanumeric)
            || !label
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-')))
    {
        return Err(AppError::BadRequest(crate::messages::agent_label()));
    }
    Ok(())
}

fn validate_request(request: &ReplanRequest) -> AppResult<()> {
    validate_agent(request.agent.as_deref())?;
    if request.agent.is_some() && request.operations.is_empty() {
        return Err(AppError::BadRequest(crate::messages::agent_operations()));
    }
    if request
        .submission_id
        .as_ref()
        .is_some_and(|id| id.is_empty() || id.len() > 64)
    {
        return Err(AppError::BadRequest(crate::messages::submission_id()));
    }
    Ok(())
}

/// Commits the first draft into an untouched bootstrap A; later batches
/// append one revision and one history snapshot, not one per operation. The whole batch is atomic: if any
/// operation fails, nothing is persisted.
pub async fn replan_batch(
    State(state): State<AppState>,
    Query(date_query): Query<PlanQuery>,
    Json(request): Json<ReplanRequest>,
) -> AppResult<impl axum::response::IntoResponse> {
    let date = resolve_plan_date(date_query.date)?;
    validate_request(&request)?;

    let guard = state.lock_for_date(&date).lock_owned().await;
    let (mut plan, offset) = read_plan(&state, date, date_query.active).await?;
    state
        .io(move |state| {
            // A disconnected client must not release the date while SQLite is committing.
            let _guard = guard;
            let store = state.planning_store()?;
            let receipt = if let Some(id) = &request.submission_id {
                let fingerprint = edit_fingerprint(&request)?;
                let logged = plan.change_log.iter().any(|entry| {
                    entry.details.get("submission_id").and_then(Value::as_str) == Some(id.as_str())
                });
                match store.replan_fingerprint(&plan.date, id)? {
                    Some(saved) if saved == fingerprint => {
                        if !logged && !request.operations.is_empty() {
                            return Err(AppError::Conflict(crate::messages::submission_undone()));
                        }
                        // Return the current view, including work saved after the lost reply.
                        return Ok(([(REPLAYED_HEADER, "true")], Json(plan)));
                    }
                    Some(_) => {
                        return Err(AppError::Conflict(crate::messages::submission_reused()));
                    }
                    // A portable import or older version can have a log but no verifiable receipt.
                    None if logged => {
                        return Err(AppError::Conflict(crate::messages::submission_unverified()));
                    }
                    None => Some((id.clone(), fingerprint)),
                }
            } else {
                None
            };
            apply_replan(&mut plan, request, offset, false)?;
            let position = date_query.active.then(|| {
                let position = offset + plan.revisions.len() - 1;
                plan.revisions.drain(..plan.revisions.len() - 1);
                position
            });
            let plan = store.commit_replan(plan, position, receipt)?;
            state.events.send_day("plan_replanned", &plan.date);
            Ok(([(REPLAYED_HEADER, "false")], Json(plan)))
        })
        .await
}

// The base is a precondition on the first write. A CLI retry can read a newer
// base automatically. Preserve the exact encoding of existing unlabelled receipts.
fn edit_fingerprint(request: &ReplanRequest) -> AppResult<String> {
    let edits = (&request.operations, &request.copy_mode, &request.reason);
    let mut value = match &request.agent {
        Some(agent) => serde_json::to_value((edits, agent))?,
        None => serde_json::to_value(edits)?,
    };
    value.sort_all_objects();
    Ok(crate::bundle::digest(&serde_json::to_vec(&value)?))
}

/// Run the commit algorithm on an isolated copy. Draft references stay
/// addressable across edits until the server allocates persistent block IDs.
pub fn preview_replan(base: &DayPlan, request: ReplanRequest) -> AppResult<DayPlan> {
    validate_request(&request)?;
    let mut preview = base.clone();
    apply_replan(&mut preview, request, 0, true)?;
    Ok(preview)
}

pub(super) fn start_revision(
    plan: &mut DayPlan,
    offset: usize,
    reason: Option<String>,
    copy_mode: Option<RevisionCopyMode>,
) -> AppResult<()> {
    let untouched_bootstrap = offset == 0
        && plan.revisions.len() == 1
        && plan.change_log.is_empty()
        && plan.active_revision().is_some_and(|revision| {
            revision.id == "A"
                && revision.blocks.is_empty()
                && revision.reason.as_deref() == Some("Initial plan")
        });
    if untouched_bootstrap {
        let initial = &mut plan.revisions[0];
        initial.created_at = now_timestamp();
        if reason.is_some() {
            initial.reason = reason;
        }
    } else {
        crate::revision::append_revision_at(
            plan,
            offset + plan.revisions.len(),
            reason,
            copy_mode.unwrap_or(RevisionCopyMode::All),
        )?;
    }

    Ok(())
}

fn apply_replan(
    plan: &mut DayPlan,
    request: ReplanRequest,
    offset: usize,
    preview: bool,
) -> AppResult<()> {
    if request
        .base_revision
        .as_ref()
        .is_some_and(|base| Some(base) != plan.active_revision())
    {
        return Err(AppError::Conflict(crate::messages::draft_conflict()));
    }

    start_revision(plan, offset, request.reason, request.copy_mode)?;

    let logged = plan.change_log.len();
    // Client (draft) identifiers created inside this batch, mapped to the
    // server-generated block ids they resolve to.
    let mut created_ids: BTreeMap<String, String> = BTreeMap::new();
    let resolve_id = |created_ids: &BTreeMap<String, String>, block_id: &str| -> String {
        created_ids
            .get(block_id)
            .cloned()
            .unwrap_or_else(|| block_id.to_string())
    };

    for operation in &request.operations {
        match operation {
            ReplanOperation::Create { block_id, fields } => {
                let label = fields
                    .label
                    .clone()
                    .ok_or_else(|| AppError::BadRequest(crate::messages::missing_label()))?;
                let start = fields
                    .start
                    .clone()
                    .ok_or_else(|| AppError::BadRequest(crate::messages::missing_start()))?;
                let duration = fields
                    .duration
                    .ok_or_else(|| AppError::BadRequest(crate::messages::missing_duration()))?;
                validate_block_request(&start, duration)?;

                let active_revision = plan
                    .active_revision_mut()
                    .ok_or_else(|| AppError::BadRequest(crate::messages::missing_revision()))?;
                let mut block = Block::from_request(
                    AddBlockRequest {
                        label,
                        start,
                        duration,
                        block_type: fields.block_type.unwrap_or_default(),
                        metadata: Default::default(),
                        artifacts: None,
                        ..Default::default()
                    },
                    &active_revision.blocks,
                );
                block.apply_update(fields.clone());

                if let Some(client_id) = block_id {
                    if preview {
                        if client_id.is_empty()
                            || active_revision.blocks.iter().any(|b| b.id == *client_id)
                        {
                            return Err(AppError::BadRequest(crate::messages::block_id()));
                        }
                        block.id.clone_from(client_id);
                    }
                    created_ids.insert(client_id.clone(), block.id.clone());
                }
                let entry = ChangeLogEntry {
                    timestamp: now_timestamp(),
                    change_type: ChangeType::Add,
                    block_id: block.id.clone(),
                    block_label: block.label.clone(),
                    details: Default::default(),
                };
                active_revision.blocks.push(block);
                normalize_blocks(&mut active_revision.blocks);
                plan.change_log.push(entry);
            }
            ReplanOperation::Update { block_id, payload } => {
                let resolved_id = resolve_id(&created_ids, block_id);
                let block_index = active_block_index(plan, &resolved_id)?;
                let active_revision = plan
                    .active_revision_mut()
                    .ok_or_else(|| AppError::BadRequest(crate::messages::missing_revision()))?;
                let block = &mut active_revision.blocks[block_index];
                let before = block.clone();
                block.apply_update(payload.clone());
                validate_block_request(&block.start, block.duration)?;
                let affects_schedule =
                    before.start != block.start || before.duration != block.duration;

                if affects_schedule {
                    displace_overlapping_blocks(&mut active_revision.blocks, &resolved_id)?;
                } else {
                    normalize_blocks(&mut active_revision.blocks);
                }

                let after = plan
                    .active_revision()
                    .and_then(|revision| revision.blocks.iter().find(|b| b.id == resolved_id))
                    .cloned()
                    .ok_or_else(|| AppError::NotFound(crate::messages::block_missing(&block_id)))?;
                let details = block_update_details(&before, &after);

                plan.change_log.push(ChangeLogEntry {
                    timestamp: now_timestamp(),
                    change_type: ChangeType::Update,
                    block_id: after.id.clone(),
                    block_label: after.label.clone(),
                    details,
                });
            }
            ReplanOperation::Delete { block_id } => {
                let resolved_id = resolve_id(&created_ids, block_id);
                let block_index = active_block_index(plan, &resolved_id)?;

                let active_revision = plan
                    .active_revision_mut()
                    .ok_or_else(|| AppError::BadRequest(crate::messages::missing_revision()))?;
                let removed = active_revision.blocks.remove(block_index);

                let mut details = BTreeMap::new();
                details.insert("removed".to_string(), Value::String(removed.id.clone()));
                plan.change_log.push(ChangeLogEntry {
                    timestamp: now_timestamp(),
                    change_type: ChangeType::Delete,
                    block_id: removed.id.clone(),
                    block_label: removed.label.clone(),
                    details,
                });
            }
        }
    }

    for entry in &mut plan.change_log[logged..] {
        if let Some(id) = &request.submission_id {
            entry
                .details
                .insert("submission_id".into(), Value::String(id.clone()));
        }
        if let Some(agent) = &request.agent {
            entry
                .details
                .insert("agent".into(), Value::String(agent.clone()));
        }
    }

    Ok(())
}
