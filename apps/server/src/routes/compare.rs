use std::collections::{BTreeMap, BTreeSet};

use axum::{
    Json,
    extract::{Query, State},
};
use serde_json::{Value, json};

use crate::{
    error::{AppError, AppResult},
    models::{
        Block, BlockDiff, BlockDiffChangeType, CompareQuery, PlanComparisonResponse, today_string,
    },
    routes::blocks::{block_update_details, build_change_pair},
    state::AppState,
};

fn block_summary_details(block: &Block) -> BTreeMap<String, Value> {
    BTreeMap::from([
        ("start".to_string(), Value::String(block.start.clone())),
        ("duration".to_string(), json!(block.duration)),
        ("type".to_string(), json!(block.block_type)),
    ])
}

fn comparison_details(before: &Block, after: &Block) -> BTreeMap<String, Value> {
    let mut details = block_update_details(before, after);
    if let Some(value) = build_change_pair(&before.created_at, &after.created_at) {
        details.insert("created_at".to_string(), value);
    }
    if let Some(value) = build_change_pair(&before.reality, &after.reality) {
        details.insert("reality".to_string(), value);
    }
    // Expose outcome fields in comparisons. Keep the change log intact.
    if let Some(mut metadata) = details.remove("metadata") {
        for key in ["completed", "interruption_minutes"] {
            let field = format!("outcome_{key}");
            let take = |value: &mut Value| value.as_object_mut()?.remove(&field);
            let old = take(&mut metadata["before"]);
            let new = take(&mut metadata["after"]);
            if let Some(value) = build_change_pair(&old, &new) {
                details.insert(key.to_string(), value);
            }
        }
        if metadata["before"] != metadata["after"] {
            details.insert("metadata".to_string(), metadata);
        }
    }
    details
}

pub async fn compare_plan(
    State(state): State<AppState>,
    Query(query): Query<CompareQuery>,
) -> AppResult<Json<PlanComparisonResponse>> {
    let plan = state
        .load_plan_async(&query.date.unwrap_or_else(today_string))
        .await?;
    let base_revision = if let Some(base) = query.base {
        plan.revisions
            .iter()
            .find(|revision| revision.id == base)
            .ok_or_else(|| AppError::NotFound(crate::messages::revision_missing(&base)))?
    } else {
        plan.baseline_revision()
            .ok_or_else(|| AppError::BadRequest(crate::messages::empty_history()))?
    };
    let compare_revision = if let Some(compare) = query.compare {
        plan.revisions
            .iter()
            .find(|revision| revision.id == compare)
            .ok_or_else(|| AppError::NotFound(crate::messages::revision_missing(&compare)))?
    } else {
        plan.revisions
            .last()
            .ok_or_else(|| AppError::BadRequest(crate::messages::empty_history()))?
    };

    let base_map = base_revision
        .blocks
        .iter()
        .map(|block| (block.id.clone(), block))
        .collect::<BTreeMap<_, _>>();
    let compare_map = compare_revision
        .blocks
        .iter()
        .map(|block| (block.id.clone(), block))
        .collect::<BTreeMap<_, _>>();

    let mut added = Vec::new();
    let mut removed = Vec::new();
    let mut modified = Vec::new();

    let ids = base_map
        .keys()
        .chain(compare_map.keys())
        .cloned()
        .collect::<BTreeSet<_>>();

    for block_id in ids {
        match (base_map.get(&block_id), compare_map.get(&block_id)) {
            (None, Some(block)) => added.push(BlockDiff {
                block_id: block.id.clone(),
                label: block.label.clone(),
                change_type: BlockDiffChangeType::Added,
                details: block_summary_details(block),
            }),
            (Some(block), None) => removed.push(BlockDiff {
                block_id: block.id.clone(),
                label: block.label.clone(),
                change_type: BlockDiffChangeType::Removed,
                details: block_summary_details(block),
            }),
            (Some(before), Some(after)) if before != after => modified.push(BlockDiff {
                block_id: after.id.clone(),
                label: after.label.clone(),
                change_type: BlockDiffChangeType::Modified,
                details: comparison_details(before, after),
            }),
            _ => {}
        }
    }

    let response = PlanComparisonResponse {
        base_revision: base_revision.id.clone(),
        compare_revision: compare_revision.id.clone(),
        summary: format!(
            "{} added, {} removed, {} modified",
            added.len(),
            removed.len(),
            modified.len()
        ),
        added,
        removed,
        modified,
        change_log: plan
            .change_log
            .iter()
            .map(serde_json::to_value)
            .collect::<Result<Vec<Value>, _>>()?,
    };

    Ok(Json(response))
}
