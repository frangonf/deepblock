use crate::{
    error::AppResult,
    range_review::{self, RangeReview},
    state::AppState,
};
use axum::{
    Json,
    extract::{Query, State},
};
use serde::Deserialize;

#[derive(Deserialize)]
pub struct RangeQuery {
    start: String,
    end: String,
}

pub async fn review_range(
    State(state): State<AppState>,
    Query(query): Query<RangeQuery>,
) -> AppResult<Json<RangeReview>> {
    range_review::validate_range(&query.start, &query.end)?;
    Ok(Json(
        state
            .io(move |s| {
                let plans = s.planning_store()?.days_between(&query.start, &query.end)?;
                range_review::summarize(&plans, &query.start, &query.end)
            })
            .await?,
    ))
}

pub async fn calendar(
    State(state): State<AppState>,
    Query(query): Query<RangeQuery>,
) -> AppResult<Json<crate::storage::Calendar>> {
    state
        .io(move |s| s.planning_store()?.calendar(&query.start, &query.end))
        .await
        .map(Json)
}

#[derive(Deserialize)]
pub struct EstimateQuery {
    project: Option<String>,
    minutes: u16,
}
pub async fn estimate(
    State(state): State<AppState>,
    Query(query): Query<EstimateQuery>,
) -> AppResult<Json<crate::estimates::Estimate>> {
    state
        .io(move |s| {
            s.planning_store()?
                .project_estimate(query.project.as_deref(), query.minutes)
        })
        .await
        .map(Json)
}

#[derive(Deserialize)]
pub struct TaskQuery {
    task_id: String,
}

pub async fn task_progress(
    State(state): State<AppState>,
    Query(query): Query<TaskQuery>,
) -> AppResult<Json<crate::storage::TaskProgress>> {
    state
        .io(move |s| s.planning_store()?.task_progress(&query.task_id))
        .await
        .map(Json)
}

#[derive(Deserialize)]
pub(super) struct DeadlineQuery {
    through: String,
}

pub(super) async fn deadline_progress(
    State(state): State<AppState>,
    Query(query): Query<DeadlineQuery>,
) -> AppResult<Json<crate::storage::DeadlineProgress>> {
    state
        .io(move |s| s.planning_store()?.deadline_progress(&query.through))
        .await
        .map(Json)
}
