mod common;

use axum::{body::Body, http::Request};
use common::request;
use deepblock_server::{
    app, models::today_string, routes::storage::GENERATION_HEADER, state::AppState,
    storage::PlanningStore,
};
use serde_json::{Value, json};
use tower::ServiceExt;

fn batch() -> Value {
    json!({"submission_id":"mine", "reason":"Lunch", "operations":[
        {"op":"create","block_id":"draft","label":"Break","start":"12:00","duration":30},
        {"op":"update","block_id":"draft","label":"Lunch"}
    ]})
}

#[tokio::test]
async fn concurrent_retries_have_one_receipt_and_keep_later_edits_after_restart() {
    let dir = tempfile::tempdir().unwrap();
    let date = "2099-05-01";
    let save = format!("/plan/replan?date={date}");
    let snapshot = {
        let state = AppState::for_test(dir.path());
        let router = app(state.clone());
        let generation = state.planning_store().unwrap().generation().unwrap();
        let post = || {
            router.clone().oneshot(
                Request::post(&save)
                    .header(GENERATION_HEADER, &generation)
                    .header("content-type", "application/json")
                    .body(Body::from(batch().to_string()))
                    .unwrap(),
            )
        };
        let (one, two) = tokio::join!(post(), post());
        let mut flags = [one.unwrap(), two.unwrap()].map(|res| {
            assert_eq!(res.status(), 200);
            res.headers()["x-deepblock-replayed"]
                .to_str()
                .unwrap()
                .to_owned()
        });
        flags.sort();
        assert_eq!(flags, ["false", "true"]);
        let first = state.load_plan(date).unwrap();
        assert_eq!(first.revisions.len(), 1);
        assert_eq!(first.change_log.len(), 2);
        assert_eq!(first.revisions[0].blocks.len(), 1);
        let other =
            json!({"operations":[{"op":"create","label":"Walk","start":"13:00","duration":30}]});
        assert_eq!(request(&router, "POST", &save, Some(other)).await.0, 200);
        state.planning_store().unwrap().load_day(date).unwrap()
    };
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let store = state.planning_store().unwrap();
    let intents = store.intents(date).unwrap();
    let (status, retry) = request(&router, "POST", &save, Some(batch())).await;
    assert_eq!(status, 200);
    assert_eq!(
        retry,
        request(&router, "GET", &format!("/plan/{date}"), None)
            .await
            .1
    );
    assert_eq!(retry["revisions"][1]["blocks"][1]["label"], "Walk");

    for key in ["reason", "copy_mode", "operations"] {
        let mut different = batch();
        different[key] = match key {
            "reason" => json!("Changed"),
            "copy_mode" => json!("empty"),
            _ => json!([{"op":"create","label":"Duplicate","start":"09:00","duration":30}]),
        };
        let (status, body) = request(&router, "POST", &save, Some(different)).await;
        assert_eq!(status, 409);
        assert_eq!(body["detail_code"], "submission_reused");
    }
    assert_eq!(store.load_day(date).unwrap(), snapshot);
    assert_eq!(store.intents(date).unwrap(), intents);
    // IDs are scoped to a day.
    assert_eq!(
        request(
            &router,
            "POST",
            "/plan/replan?date=2099-05-02",
            Some(batch())
        )
        .await
        .0,
        200
    );
}

#[tokio::test]
async fn attribution_is_bound_to_the_receipt_and_only_labels_new_operations() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let date = "2099-05-06";
    let save = format!("/plan/replan?date={date}");
    let (_, original) = request(&router, "POST", &save, Some(batch())).await;
    // The fingerprint must remain byte-compatible with pre-attribution receipts.
    let old: deepblock_server::models::ReplanRequest = serde_json::from_value(batch()).unwrap();
    let mut edits = json!([old.operations, old.copy_mode, old.reason]);
    edits.sort_all_objects();
    let db = rusqlite::Connection::open(PlanningStore::path(&state.paths)).unwrap();
    let stored: String = db
        .query_row(
            "SELECT fingerprint FROM replan_receipts WHERE date=?1 AND submission_id='mine'",
            [date],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(
        stored,
        deepblock_server::bundle::digest(&serde_json::to_vec(&edits).unwrap())
    );

    let mut next = batch();
    next["agent"] = json!("local.assistant-1_v2");
    assert_eq!(
        request(&router, "POST", &save, Some(next.clone())).await.0,
        409
    );
    next["submission_id"] = json!("next");
    next["operations"][0]["start"] = json!("13:00");
    let (status, saved) = request(&router, "POST", &save, Some(next.clone())).await;
    assert_eq!(status, 200);
    let entries = saved["change_log"].as_array().unwrap();
    assert_eq!(entries.len(), 4);
    assert_eq!(entries[..2], original["change_log"].as_array().unwrap()[..]);
    for entry in &entries[2..] {
        assert_eq!(entry["details"]["agent"], next["agent"]);
        assert_eq!(entry["details"]["submission_id"], "next");
    }
    assert_eq!(
        request(&router, "POST", &save, Some(next.clone())).await.1,
        saved
    );
    for agent in [json!("another-agent"), Value::Null] {
        next["agent"] = agent;
        let (status, error) = request(&router, "POST", &save, Some(next.clone())).await;
        assert_eq!(status, 409);
        assert_eq!(error["detail_code"], "submission_reused");
    }
    assert_eq!(
        request(&router, "GET", &format!("/plan/{date}"), None)
            .await
            .1,
        saved
    );
}

#[tokio::test]
async fn invalid_attribution_is_rejected_by_preview_and_commit_before_any_write() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let date = "2099-05-07";
    let save = format!("/plan/replan?date={date}");
    let base = state.load_plan(date).unwrap();
    let mut payload = batch();
    for agent in ["", "-leading", "a b", "a\n", "a/b", "ñ", &"x".repeat(65)] {
        payload["agent"] = json!(agent);
        assert!(
            deepblock_server::routes::plans::preview_replan(
                &base,
                serde_json::from_value(payload.clone()).unwrap()
            )
            .is_err()
        );
        let (status, error) = request(&router, "POST", &save, Some(payload.clone())).await;
        assert_eq!(status, 400);
        assert_eq!(error["detail_code"], "agent_label");
    }
    let empty = json!({"agent":"test","operations":[]});
    assert_eq!(request(&router, "POST", &save, Some(empty)).await.0, 400);
    assert_eq!(state.load_plan(date).unwrap(), base);
    payload["agent"] = json!("x".repeat(64));
    assert_eq!(request(&router, "POST", &save, Some(payload)).await.0, 200);
}

#[tokio::test]
async fn undo_does_not_make_an_accepted_id_available_again() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let date = today_string();
    let (status, saved) = request(&router, "POST", "/plan/replan", Some(batch())).await;
    assert_eq!(status, 200);
    assert_eq!(request(&router, "POST", "/plan/undo", None).await.0, 200);
    let history = state.load_history(&date).unwrap();
    let (status, body) = request(&router, "POST", "/plan/replan?active=true", Some(batch())).await;
    assert_eq!(status, 409);
    assert_eq!(body["detail_code"], "submission_undone");
    assert_eq!(state.load_history(&date).unwrap(), history);
    assert_eq!(request(&router, "POST", "/plan/redo", None).await.1, saved);
    assert_eq!(
        request(&router, "POST", "/plan/replan", Some(batch()))
            .await
            .1,
        saved
    );
}

#[tokio::test]
async fn receipt_failure_rolls_back_the_batch_and_does_not_consume_the_id() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let date = "2099-05-03";
    let store = state.planning_store().unwrap();
    let db = rusqlite::Connection::open(PlanningStore::path(&state.paths)).unwrap();
    db.execute_batch("CREATE TRIGGER reject_receipt AFTER INSERT ON replan_receipts BEGIN SELECT RAISE(ABORT,'disk fault'); END;").unwrap();
    let path = format!("/plan/replan?date={date}&active=true");
    assert_eq!(request(&router, "POST", &path, Some(batch())).await.0, 500);
    assert_eq!(store.load_day(date).unwrap(), None);
    assert!(store.intents(date).unwrap().is_empty());
    db.execute_batch("DROP TRIGGER reject_receipt;").unwrap();
    assert_eq!(request(&router, "POST", &path, Some(batch())).await.0, 200);
}

#[tokio::test]
async fn upgrading_schema_five_preserves_data_and_refuses_unverifiable_replays() {
    let dir = tempfile::tempdir().unwrap();
    let date = "2099-05-04";
    let path = format!("/plan/replan?date={date}");
    let (file, before) = {
        let state = AppState::for_test(dir.path());
        let router = app(state.clone());
        assert_eq!(request(&router, "POST", &path, Some(batch())).await.0, 200);
        (
            PlanningStore::path(&state.paths),
            state
                .planning_store()
                .unwrap()
                .export(&state.paths)
                .unwrap(),
        )
    };
    rusqlite::Connection::open(file)
        .unwrap()
        .execute_batch("DROP TABLE session_proposals; DROP TABLE schedule_group_days; DROP TABLE schedule_groups; DROP TABLE replan_receipts; PRAGMA user_version=5;")
        .unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let (status, body) = request(&router, "POST", &path, Some(batch())).await;
    assert_eq!(status, 409);
    assert_eq!(body["detail_code"], "submission_unverified");
    assert_eq!(
        state
            .planning_store()
            .unwrap()
            .export(&state.paths)
            .unwrap(),
        before
    );
    let mut next = batch();
    next["submission_id"] = json!("new");
    assert_eq!(request(&router, "POST", &path, Some(next)).await.0, 200);
}

#[tokio::test]
async fn an_allowed_browser_origin_can_read_the_replay_flag() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let generation = state.planning_store().unwrap().generation().unwrap();
    let response = app(state)
        .oneshot(
            Request::post("/plan/replan?date=2099-05-01")
                .header("origin", "http://localhost:5173")
                .header(GENERATION_HEADER, &generation)
                .header("content-type", "application/json")
                .body(Body::from(batch().to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    assert_eq!(response.headers()["x-deepblock-replayed"], "false");
    let exposed = response.headers()["access-control-expose-headers"]
        .to_str()
        .unwrap();
    assert!(
        exposed
            .split(',')
            .any(|name| name.trim().eq_ignore_ascii_case("x-deepblock-replayed")),
        "{exposed}"
    );
}
