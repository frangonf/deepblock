//! Place only the reviewed task sessions. The client owns gap selection and calendar overlays.
use std::collections::{BTreeMap, BTreeSet};

use axum::{Json, extract::State};
use serde::{Deserialize, Serialize};

use super::{
    blocks::validate_block_request,
    plans::validate_agent,
    schedule::{self, Mode, Request},
};
use crate::{
    config::BlockConfig,
    error::{AppError, AppResult},
    messages,
    models::{
        AddBlockRequest, Backlog, BacklogStatus, Block, ChangeLogEntry, ChangeType, now_timestamp,
        today_string,
    },
    range_review::validate_range,
    state::AppState,
    storage::validate_associations,
};

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Proposal {
    pub(super) submission_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) agent: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    progress_fingerprint: Option<String>,
    first: String,
    last: String,
    task: Backlog,
    pub(super) sessions: Vec<Session>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Session {
    pub(super) date: String,
    pub(super) start: String,
    duration: u16,
}

#[derive(Serialize)]
pub(super) struct Preview {
    fingerprint: String,
    block_ids: BTreeMap<String, String>,
}

impl Proposal {
    fn dates(&self) -> AppResult<BTreeSet<String>> {
        validate_agent(self.agent.as_deref())?;
        if self.submission_id.trim().is_empty() || self.submission_id.len() > 64 {
            return Err(AppError::BadRequest(messages::submission_id()));
        }
        let (first, last) = validate_range(&self.first, &self.last)?;
        // Already-linked minutes on unselected days also inform the review.
        let dates: BTreeSet<_> = first
            .iter_days()
            .take_while(|d| *d <= last)
            .map(|d| d.to_string())
            .collect();
        let mut selected = BTreeSet::new();
        if self.sessions.is_empty()
            || self.sessions.len() > dates.len()
            || self
                .sessions
                .iter()
                .any(|s| !dates.contains(&s.date) || !selected.insert(&s.date))
        {
            return Err(AppError::BadRequest(messages::session_dates()));
        }
        Ok(dates)
    }

    fn task_metadata(&self, state: &AppState) -> AppResult<BTreeMap<String, serde_json::Value>> {
        let tasks = state.load_backlog()?;
        let task = &self.task;
        if !tasks.contains(task) {
            return Err(AppError::Conflict(messages::task_changed()));
        }
        let details = task
            .details
            .as_ref()
            .filter(|d| d.estimate.is_some())
            .ok_or_else(|| AppError::BadRequest(messages::session_task()))?;
        if task.status == BacklogStatus::Done
            || details.waiting
            || details.after.as_ref().is_some_and(|id| {
                !tasks
                    .iter()
                    .any(|t| t.id == *id && t.status == BacklogStatus::Done)
            })
        {
            return Err(AppError::Conflict(messages::session_task()));
        }
        let mut metadata = BTreeMap::from([("backlog_task_id".to_owned(), task.id.clone().into())]);
        if let Some(project) = &details.project_id {
            metadata.insert("project_id".to_owned(), project.clone().into());
            let catalog = state
                .planning_store()?
                .load_resource("context")?
                .unwrap_or_default();
            validate_associations(&metadata, &catalog)?;
        }
        Ok(metadata)
    }
}

impl Session {
    fn validate(&self, today: &str, config: &BlockConfig) -> AppResult<()> {
        if self.date.as_str() < today {
            return Err(AppError::BadRequest(messages::session_dates()));
        }
        let minimum = config.min_duration.max(15);
        if !(minimum..=config.max_duration).contains(&self.duration) {
            return Err(AppError::BadRequest(messages::session_duration(
                &minimum,
                &config.max_duration,
            )));
        }
        validate_block_request(&self.start, self.duration)
    }
}

pub(super) async fn schedule_sessions(
    State(state): State<AppState>,
    Json(Request { mode, proposal }): Json<Request<Proposal>>,
) -> AppResult<Json<Preview>> {
    run(state, mode, proposal, None).await.map(Json)
}

pub(super) async fn run(
    state: AppState,
    mode: Mode,
    proposal: Proposal,
    inbox_id: Option<String>,
) -> AppResult<Preview> {
    let dates = proposal.dates()?;
    let days = schedule::lock_dates(&state, &dates).await;
    let backlog = state.backlog_lock.clone().lock_owned().await;
    let settings = state.settings.clone().read_owned().await;
    let reason = messages::session_reason(&proposal.task.label).to_string();
    state
        .io(move |state| {
            // Keep ownership through the transaction even if the caller disconnects.
            let _guards = (days, backlog);
            let config = &settings.client.blocks;
            let metadata = proposal.task_metadata(&state)?;
            let (mut heads, fingerprint) =
                schedule::reviewed_heads(&state, dates, &mode, &(&proposal, config))?;
            if matches!(mode, Mode::Preview)
                && let Some(expected) = &proposal.progress_fingerprint
                && &state
                    .planning_store()?
                    .task_progress(&proposal.task.id)?
                    .fingerprint
                    != expected
            {
                return Err(AppError::Conflict(messages::task_progress_changed()));
            }
            let today = today_string();
            let mut block_ids = BTreeMap::new();
            let mut changes = Vec::new();
            for session in &proposal.sessions {
                session.validate(&today, config)?;
                if proposal.progress_fingerprint.is_some()
                    && session.date == today
                    && session.start <= chrono::Local::now().format("%H:%M").to_string()
                {
                    return Err(AppError::Conflict(messages::schedule_changed()));
                }
                let day = heads
                    .remove(&session.date)
                    .ok_or_else(|| AppError::BadRequest(messages::session_dates()))?;
                let mut block = Block::from_request(
                    AddBlockRequest {
                        label: proposal.task.label.clone(),
                        start: session.start.clone(),
                        duration: session.duration,
                        block_type: config.default_block_type,
                        metadata: metadata.clone(),
                        ..Default::default()
                    },
                    &[],
                );
                // The fingerprint includes the client's submission ID. Two independent
                // reviews of the same slots must have distinct receipts after a lost reply.
                block.id = schedule::digest(format!("{fingerprint}:{}", session.date).as_bytes())
                    [..16]
                    .to_owned();
                if schedule::available_start(&block, &day.0, &block.start, None)?.is_none() {
                    return Err(AppError::Conflict(messages::schedule_conflict()));
                }
                // Session review IDs live outside the replan receipt namespace.
                let entry = proposal.agent.as_ref().map(|agent| ChangeLogEntry {
                    timestamp: now_timestamp(),
                    change_type: ChangeType::Add,
                    block_id: block.id.clone(),
                    block_label: block.label.clone(),
                    details: BTreeMap::from([
                        ("agent".into(), agent.clone().into()),
                        (
                            "session_submission_id".into(),
                            proposal.submission_id.clone().into(),
                        ),
                    ]),
                });
                block_ids.insert(session.date.clone(), block.id.clone());
                let (mut plan, position) =
                    schedule::revise(day, reason.clone(), |blocks| blocks.push(block))?;
                plan.change_log.extend(entry);
                changes.push((plan, position));
            }
            let preview = Preview {
                fingerprint,
                block_ids,
            };
            if matches!(mode, Mode::Commit { .. }) {
                schedule::commit(
                    &state,
                    &changes,
                    &preview.fingerprint,
                    crate::storage::groups::Operation::Sessions {
                        submission: &proposal.submission_id,
                        agent: proposal.agent.as_deref(),
                    },
                    |tx| {
                        crate::storage::check_task_progress(
                            tx,
                            &proposal.task.id,
                            proposal.progress_fingerprint.as_deref(),
                        )?;
                        if let Some(id) = &inbox_id {
                            super::proposals::decide(tx, id, &proposal, &preview)?;
                        } else {
                            crate::storage::proposals::check_direct_submission(
                                tx,
                                &proposal.submission_id,
                            )?;
                        }
                        Ok(())
                    },
                )?;
                if inbox_id.is_some() {
                    state.events.send_refresh("proposals_changed");
                }
            }
            Ok(preview)
        })
        .await
}
