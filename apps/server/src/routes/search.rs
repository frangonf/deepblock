use crate::{error::AppResult, state::AppState};
use axum::{Json, extract::State};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub struct Search {
    query: String,
}

#[derive(Serialize)]
pub struct Hit {
    kind: &'static str,
    date: Option<String>,
    id: Option<String>,
    text: String,
}

pub async fn search(
    State(state): State<AppState>,
    Json(input): Json<Search>,
) -> AppResult<Json<Vec<Hit>>> {
    let term = input.query.trim().to_lowercase();
    if term.is_empty() || term.len() > 1024 {
        return Ok(Json(Vec::new()));
    }
    let hits = state
        .io(move |s| {
            let matches = |s: &str| s.to_lowercase().contains(&term);
            let mut hits = Vec::new();
            for (date, body) in crate::storage::read_notes(&s.paths)?.into_iter().rev() {
                if let Some(line) = body.lines().find(|line| matches(line)) {
                    hits.push(Hit {
                        kind: "note",
                        date: Some(date),
                        id: None,
                        text: line.chars().take(240).collect(),
                    });
                    if hits.len() == 100 {
                        break;
                    }
                }
            }
            let limit = hits.len() + 100;
            for task in s.load_backlog()? {
                if matches(&task.label)
                    || task
                        .details
                        .is_some_and(|d| d.steps.iter().any(|step| matches(&step.label)))
                {
                    hits.push(Hit {
                        kind: "task",
                        date: None,
                        id: Some(task.id),
                        text: task.label.chars().take(240).collect(),
                    });
                    if hits.len() == limit {
                        break;
                    }
                }
            }
            for (date, id, label) in s.planning_store()?.search_blocks(&term)? {
                hits.push(Hit {
                    kind: "block",
                    date: Some(date),
                    id: Some(id),
                    text: label.chars().take(240).collect(),
                });
            }
            Ok(hits)
        })
        .await?;
    Ok(Json(hits))
}
