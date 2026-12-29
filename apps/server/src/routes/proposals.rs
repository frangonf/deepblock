//! Agents submit sessions, never a pre-approved schedule. A reviewer can change
//! the slots, but not the task, origin, submission ID or reviewed date range.
use axum::{
    Json,
    extract::{Path, State},
};
use chrono::{Local, Timelike};
use serde::Deserialize;
use serde_json::{Value, json};

use super::{
    blocks::parse_hhmm,
    schedule::Mode,
    sessions::{self, Preview, Proposal, Session},
};
use crate::{
    bundle::digest,
    error::{AppError, AppResult},
    messages,
    state::AppState,
    storage::proposals::{self, Entry},
};

pub(super) fn future_slots(proposal: &Proposal) -> AppResult<()> {
    let now = Local::now();
    let today = now.date_naive().to_string();
    for slot in &proposal.sessions {
        if slot.date < today
            || (slot.date == today
                && u32::from(parse_hhmm(&slot.start)?) <= now.num_seconds_from_midnight() / 60)
        {
            return Err(AppError::BadRequest(messages::proposal_elapsed()));
        }
    }
    Ok(())
}

fn document(proposal: &Proposal, preview: &Preview) -> AppResult<String> {
    #[derive(serde::Serialize)]
    struct Document<'a> {
        proposal: &'a Proposal,
        #[serde(flatten)]
        preview: &'a Preview,
    }
    Ok(serde_json::to_string(&Document { proposal, preview })?)
}

pub(super) async fn list(State(state): State<AppState>) -> AppResult<Json<Vec<Entry>>> {
    state
        .io(|s| s.planning_store()?.proposals())
        .await
        .map(Json)
}

pub(super) async fn count(State(state): State<AppState>) -> AppResult<Json<Value>> {
    let pending = state.io(|s| s.planning_store()?.pending_count()).await?;
    Ok(Json(json!({"pending":pending})))
}

pub(super) async fn get(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> AppResult<Json<Entry>> {
    state
        .io(move |s| s.planning_store()?.proposal(&id))
        .await
        .map(Json)
}

pub(super) async fn submit(
    State(state): State<AppState>,
    Json(proposal): Json<Proposal>,
) -> AppResult<Json<Entry>> {
    if proposal.agent.is_none() {
        return Err(AppError::BadRequest(messages::agent_label()));
    }
    let submission = proposal.submission_id.clone();
    let key = digest(&serde_json::to_vec(&proposal)?);
    let lookup_id = submission.clone();
    let lookup_key = key.clone();
    // Check an exact retry before looking for newly occupied times. The user
    // may already have approved the proposal after the first response was lost.
    if let Some(prior) = state
        .io(move |s| s.planning_store()?.prior_proposal(&lookup_id, &lookup_key))
        .await?
    {
        return Ok(Json(prior));
    }
    future_slots(&proposal)?;
    let preview = sessions::run(state.clone(), Mode::Preview, proposal.clone(), None).await?;
    let payload = document(&proposal, &preview)?;
    state
        .io(move |s| {
            let entry = s
                .planning_store()?
                .submit_proposal(&submission, &key, &payload)?;
            s.events.send_refresh("proposals_changed");
            Ok(Json(entry))
        })
        .await
}

async fn edited(state: &AppState, id: String, sessions: Vec<Session>) -> AppResult<Proposal> {
    let mut entry = state.io(move |s| s.planning_store()?.proposal(&id)).await?;
    if entry.status != "pending" {
        return Err(AppError::Conflict(messages::proposal_closed()));
    }
    let mut proposal: Proposal = serde_json::from_value(entry.document["proposal"].take())?;
    proposal.sessions = sessions;
    future_slots(&proposal)?;
    Ok(proposal)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Edit {
    sessions: Vec<Session>,
}

pub(super) async fn review(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(edit): Json<Edit>,
) -> AppResult<Json<Preview>> {
    let proposal = edited(&state, id, edit.sessions).await?;
    sessions::run(state, Mode::Preview, proposal, None)
        .await
        .map(Json)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Approval {
    sessions: Vec<Session>,
    fingerprint: String,
}

// Called inside the same transaction as the selected dates after the server
// has checked the exact task, settings, times and full date range again.
pub(super) fn decide(
    tx: &rusqlite::Transaction<'_>,
    id: &str,
    proposal: &Proposal,
    preview: &Preview,
) -> AppResult<()> {
    future_slots(proposal)?;
    proposals::approve(tx, id, &document(proposal, preview)?)
}

pub(super) async fn approve(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(approval): Json<Approval>,
) -> AppResult<Json<Entry>> {
    let proposal = edited(&state, id.clone(), approval.sessions).await?;

    sessions::run(
        state.clone(),
        Mode::Commit {
            fingerprint: approval.fingerprint,
        },
        proposal,
        Some(id.clone()),
    )
    .await?;
    get(State(state), Path(id)).await
}

pub(super) async fn reject(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> AppResult<Json<Entry>> {
    state
        .io(move |s| {
            let entry = s.planning_store()?.reject_proposal(&id)?;
            s.events.send_refresh("proposals_changed");
            Ok(Json(entry))
        })
        .await
}
