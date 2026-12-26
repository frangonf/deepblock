mod common;

use axum::{Router, http::StatusCode};
use common::request;
use deepblock_server::{app, models::today_string, state::AppState};
use serde_json::{Value, json};
use tempfile::tempdir;

const RESTORE: &str = "/plan/restore-revision";

async fn seed(app: &Router, fixed: bool) -> Value {
    let (status, first) = request(
        app,
        "POST",
        "/plan/replan",
        Some(json!({"operations":[
            {"op":"create","label":"Write","start":"09:00","duration":45},
            {"op":"create","label":"Break","start":"10:00","duration":15}
        ]})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let blocks = &first["revisions"][0]["blocks"];
    let (status, second) = request(
        app,
        "POST",
        "/plan/replan",
        Some(json!({"operations":[
            {"op":"update","block_id":blocks[0]["id"],"start":"11:00","metadata":{"fixed_time":fixed}},
            {"op":"delete","block_id":blocks[1]["id"]},
            {"op":"create","label":"Call","start":"12:00","duration":30}
        ]})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    json!({"mode":"commit","base_revision":second["revisions"][1],"source_revision":second["revisions"][0]})
}

#[tokio::test]
async fn preview_is_read_only_and_restore_preserves_ids_feedback_and_one_undo_point() {
    let dir = tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let app = app(state.clone());
    let mut payload = seed(&app, false).await;
    let id = payload["source_revision"]["blocks"][0]["id"]
        .as_str()
        .unwrap();
    let (status, latest) = request(
        &app,
        "PATCH",
        &format!("/blocks/{id}/outcome"),
        Some(json!({"actual_duration":22,"interruption_minutes":7,"completed":false,"focus_rating":4})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    payload["base_revision"] = latest["revisions"][1].clone();
    let before = state.load_today_plan().unwrap();
    let history = state.load_history(&before.date).unwrap();

    payload["mode"] = json!("preview");
    let (status, preview) = request(&app, "POST", RESTORE, Some(payload.clone())).await;
    assert_eq!(status, StatusCode::OK, "{preview}");
    assert_eq!(state.load_today_plan().unwrap(), before);
    assert_eq!(state.load_history(&before.date).unwrap(), history);

    payload["mode"] = json!("commit");
    let (status, saved) = request(&app, "POST", RESTORE, Some(payload.clone())).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(saved["id"], "C");
    assert_eq!(saved["reason"], "Restored from revision A");
    assert_eq!(saved["blocks"], preview["blocks"]);
    assert_eq!(saved["blocks"].as_array().unwrap().len(), 2);
    let write = &saved["blocks"][0];
    assert_eq!(write["id"], payload["source_revision"]["blocks"][0]["id"]);
    assert_eq!(write["start"], "09:00");
    assert_eq!(write["actual_duration"], 22);
    assert_eq!(write["metadata"]["outcome_interruption_minutes"], 7);
    assert_eq!(write["focus_rating"], 4);
    assert_eq!(write["metadata"]["outcome_completed"], false);
    assert_eq!(saved["blocks"][1], payload["source_revision"]["blocks"][1]);
    let plan = state.load_today_plan().unwrap();
    assert_eq!(plan.revisions.len(), 3);
    assert_eq!(plan.revisions[..2], before.revisions);
    assert_eq!(
        request(&app, "POST", RESTORE, Some(payload)).await.0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        request(&app, "POST", "/plan/undo", None).await.0,
        StatusCode::OK
    );
    assert_eq!(state.load_today_plan().unwrap(), before);
}

#[tokio::test]
async fn stale_and_substituted_snapshots_past_dates_and_no_ops_do_not_write() {
    let dir = tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let app = app(state.clone());
    let payload = seed(&app, false).await;
    let before = state.load_today_plan().unwrap();
    let history = state.load_history(&today_string()).unwrap();
    for field in ["base_revision", "source_revision"] {
        let mut modified = payload.clone();
        modified[field]["blocks"][0]["label"] = json!("Changed under same ID");
        assert_eq!(
            request(&app, "POST", RESTORE, Some(modified)).await.0,
            StatusCode::CONFLICT
        );
    }
    let mut current = payload.clone();
    current["source_revision"] = payload["base_revision"].clone();
    assert_eq!(
        request(&app, "POST", RESTORE, Some(current)).await.0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        request(
            &app,
            "POST",
            "/plan/restore-revision?date=2001-01-01",
            Some(payload.clone())
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(state.load_today_plan().unwrap(), before);
    assert_eq!(state.load_history(&before.date).unwrap(), history);

    let (_, plan) = request(
        &app,
        "POST",
        "/plan/revise",
        Some(json!({"copy_mode":"all"})),
    )
    .await;
    let no_change = json!({"mode":"commit","base_revision":plan["revisions"][2],"source_revision":plan["revisions"][1]});
    assert_eq!(
        request(&app, "POST", RESTORE, Some(no_change)).await.0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(state.load_today_plan().unwrap().revisions.len(), 3);
}

#[tokio::test]
async fn restoring_cannot_move_drop_or_overlap_fixed_time() {
    let dir = tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let app = app(state.clone());
    let payload = seed(&app, true).await;
    let before = state.load_today_plan().unwrap();
    for case in ["move", "drop", "overlap"] {
        let mut plan = before.clone();
        let source = &mut plan.revisions[0].blocks;
        match case {
            "drop" => {
                source.remove(0);
            }
            "overlap" => {
                source[0].start = "11:00".into();
                source[1].start = "11:30".into();
            }
            _ => {}
        }
        state.save_plan(&plan).unwrap();
        let mut body = payload.clone();
        body["source_revision"] = json!(plan.revisions[0]);
        for mode in ["preview", "commit"] {
            body["mode"] = json!(mode);
            let (status, detail) = request(&app, "POST", RESTORE, Some(body.clone())).await;
            assert_eq!(status, StatusCode::CONFLICT, "{case} {detail}");
            assert!(detail.to_string().contains("Write"));
            assert_eq!(state.load_today_plan().unwrap(), plan);
        }
    }
}

#[tokio::test]
async fn restoring_a_different_type_clears_the_audit_but_retains_artifacts() {
    let dir = tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let app = app(state.clone());
    let mut payload = seed(&app, false).await;
    let mut plan = state.load_today_plan().unwrap();
    let latest = &mut plan.revisions[1].blocks[0];
    latest.start = "09:00".into();
    latest.block_type = deepblock_server::models::BlockType::Focus;
    latest.reality = Some(serde_json::from_value(json!({"focus_score":80})).unwrap());
    latest.artifacts = vec!["notes.md".into()];
    state.save_plan(&plan).unwrap();
    payload["base_revision"] = json!(plan.revisions[1]);
    let (status, result) = request(&app, "POST", RESTORE, Some(payload)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(result["blocks"][0]["artifacts"], json!(["notes.md"]));
    assert!(result["blocks"][0]["reality"].is_null());
    assert!(
        state.load_today_plan().unwrap().revisions[1].blocks[0]
            .reality
            .is_some()
    );
}

#[tokio::test]
async fn late_intent_write_failure_rolls_back_the_plan_and_undo_history() {
    let dir = tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let app = app(state.clone());
    let payload = seed(&app, false).await;
    let before = state.load_today_plan().unwrap();
    let history = state.load_history(&before.date).unwrap();
    let uri = format!("/intent/{}/history", before.date);
    let (status, intents) = request(&app, "GET", &uri, None).await;
    assert_eq!(status, StatusCode::OK);
    let db =
        rusqlite::Connection::open(deepblock_server::storage::PlanningStore::path(&state.paths))
            .unwrap();
    // commit_day has already written the day (including history) at this point.
    db.execute_batch("CREATE TRIGGER reject_intent BEFORE INSERT ON intents BEGIN SELECT RAISE(ABORT, 'injected intent failure'); END;").unwrap();
    let (status, detail) = request(&app, "POST", RESTORE, Some(payload.clone())).await;
    db.execute_batch("DROP TRIGGER reject_intent").unwrap();
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
    assert!(!detail.to_string().contains("injected intent failure"));
    assert_eq!(state.load_today_plan().unwrap(), before);
    assert_eq!(state.load_history(&before.date).unwrap(), history);
    assert_eq!(request(&app, "GET", &uri, None).await.1, intents);
    let (status, version) = request(&app, "POST", RESTORE, Some(payload)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(version["id"], "C");
    assert_ne!(request(&app, "GET", &uri, None).await.1, intents);
}

#[tokio::test]
async fn concurrent_restore_and_replan_share_a_single_winner() {
    let dir = tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let app = app(state.clone());
    let payload = seed(&app, false).await;
    let before = state.load_today_plan().unwrap();
    let replan = json!({"base_revision":payload["base_revision"],"operations":[{
        "op":"update","block_id":payload["base_revision"]["blocks"][0]["id"],"start":"07:30"
    }]});
    let (restore, edit) = tokio::join!(
        request(&app, "POST", RESTORE, Some(payload)),
        request(&app, "POST", "/plan/replan", Some(replan)),
    );
    let current = state.load_today_plan().unwrap();
    assert_eq!(current.revisions.len(), 3);
    assert_eq!(current.revisions[..2], before.revisions);
    let winner = &current.revisions[2];
    let expected = match (restore.0, edit.0) {
        (StatusCode::OK, StatusCode::CONFLICT) => restore.1,
        (StatusCode::CONFLICT, StatusCode::OK) => edit.1["revisions"][2].clone(),
        other => panic!("expected exactly one conflict, got {other:?}"),
    };
    assert_eq!(json!(winner), expected);
    assert_eq!(
        request(&app, "POST", "/plan/undo", None).await.0,
        StatusCode::OK
    );
    assert_eq!(state.load_today_plan().unwrap(), before);
    assert_eq!(
        request(&app, "POST", "/plan/redo", None).await.0,
        StatusCode::OK
    );
    assert_eq!(state.load_today_plan().unwrap(), current);
}

#[tokio::test]
async fn selected_restore_keeps_unselected_blocks_and_rechecks_the_exact_base() {
    let dir = tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let app = app(state.clone());
    let mut p = seed(&app, false).await;
    let before = state.load_today_plan().unwrap();
    let id = p["source_revision"]["blocks"][0]["id"].clone();
    for invalid in [json!({"block_ids":null}), json!({"block_id":id})] {
        let mut malformed = p.clone();
        malformed
            .as_object_mut()
            .unwrap()
            .extend(invalid.as_object().unwrap().clone());
        assert_eq!(request(&app, "POST", RESTORE, Some(malformed)).await.0, 422);
    }
    p["mode"] = json!("commit_selected");
    assert_eq!(request(&app, "POST", RESTORE, Some(p.clone())).await.0, 400);
    for invalid in [json!([]), json!(["absent"]), json!([id, id])] {
        p["block_ids"] = invalid;
        assert_eq!(request(&app, "POST", RESTORE, Some(p.clone())).await.0, 400);
    }
    p["block_ids"] = json!([id]);
    p["mode"] = json!("commit");
    assert_eq!(request(&app, "POST", RESTORE, Some(p.clone())).await.0, 400);
    p["mode"] = json!("preview_selected");
    let (status, result) = request(&app, "POST", RESTORE, Some(p.clone())).await;
    assert_eq!(status, 200, "{result}");
    assert_eq!(state.load_today_plan().unwrap(), before);
    assert_eq!(result["blocks"][0]["start"], "09:00");
    assert_eq!(result["blocks"][1], p["base_revision"]["blocks"][1]);
    assert_eq!(result["blocks"].as_array().unwrap().len(), 2);
    p["mode"] = json!("commit_selected");
    let (status, saved) = request(&app, "POST", RESTORE, Some(p.clone())).await;
    assert_eq!(status, 200);
    assert_eq!(saved["blocks"], result["blocks"]);
    assert_eq!(saved["reason"], "Restored selected changes from revision A");
    assert_eq!(request(&app, "POST", RESTORE, Some(p)).await.0, 409);
    assert_eq!(state.load_today_plan().unwrap().revisions.len(), 3);
    assert_eq!(request(&app, "POST", "/plan/undo", None).await.0, 200);
    assert_eq!(state.load_today_plan().unwrap(), before);
}

#[tokio::test]
async fn partial_restore_cannot_displace_unselected_work_or_remove_a_protected_block() {
    let dir = tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let app = app(state.clone());
    let mut p = seed(&app, false).await;
    p["mode"] = json!("commit_selected");
    let mut plan = state.load_today_plan().unwrap();
    let active = plan.active_revision_mut().unwrap();
    active.blocks[1].start = "09:15".into();
    p["block_ids"] = json!([active.blocks[0].id]);
    p["base_revision"] = json!(active);
    state.save_plan(&plan).unwrap();
    assert_eq!(request(&app, "POST", RESTORE, Some(p.clone())).await.0, 409);
    let active = plan.active_revision_mut().unwrap();
    p["block_ids"] = json!([active.blocks[1].id]);
    active.blocks[1]
        .metadata
        .insert("fixed_time".into(), json!(true));
    p["base_revision"] = json!(active);
    state.save_plan(&plan).unwrap();
    assert_eq!(request(&app, "POST", RESTORE, Some(p)).await.0, 409);
    assert_eq!(state.load_today_plan().unwrap(), plan);
}
