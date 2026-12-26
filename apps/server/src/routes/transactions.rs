use crate::{
    error::{AppError, AppResult},
    messages,
    models::validate_date_param,
    state::AppState,
    storage::groups::{Receipt, Summary},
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
