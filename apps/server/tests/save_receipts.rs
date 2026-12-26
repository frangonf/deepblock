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
        .execute_batch("DROP TABLE replan_receipts; PRAGMA user_version=5;")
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
