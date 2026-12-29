mod common;

use axum::Router;
use common::request;
use deepblock_server::{app, replacement, state::AppState, storage::PlanningStore};
use rusqlite::Connection;
use serde_json::{Value, json};

const A: &str = "2099-01-20";
const B: &str = "2099-01-21";
const C: &str = "2099-01-22";

async fn add(router: &Router, date: &str, label: &str, start: &str) -> Value {
    let (status, plan) = request(
        router,
        "POST",
        &format!("/plan/replan?date={date}"),
        Some(json!({"operations":[
            {"op":"create","label":label,"start":start,"duration":30}
        ]})),
    )
    .await;
    assert_eq!(status, 200, "{plan}");
    plan["revisions"].as_array().unwrap().last().unwrap()["blocks"]
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["label"] == label)
        .unwrap()
        .clone()
}
async fn preview(router: &Router, kind: &str, block: &Value) -> Value {
    let dates = if kind == "move" { vec![B] } else { vec![B, C] };
    let proposal = json!({"kind":kind,"source":A,"dates":dates,"start":"10:00","block":block});
    let (status, body) = request(
        router,
        "POST",
        "/plan/schedule",
        Some(json!({"proposal":proposal,"mode":"preview"})),
    )
    .await;
    assert_eq!(status, 200, "{body}");
    json!({"mode":"commit","proposal":proposal,"fingerprint":body["fingerprint"]})
}
fn count(db: &Connection) -> i64 {
    db.query_row("SELECT count(*) FROM schedule_groups", [], |row| row.get(0))
        .unwrap()
}

#[tokio::test]
async fn move_receipt_survives_restart_but_not_dataset_replacement() {
    let dir = tempfile::tempdir().unwrap();
    let (id, block) = {
        let state = AppState::for_test(dir.path());
        let router = app(state.clone());
        let block = add(&router, A, "Write", "09:00").await;
        add(&router, B, "Stay", "11:30").await;
        let batch = preview(&router, "move", &block).await;
        let db = Connection::open(PlanningStore::path(&state.paths)).unwrap();
        assert_eq!(count(&db), 0);
        let id = batch["fingerprint"].clone();
        assert_eq!(
            request(&router, "POST", "/plan/schedule", Some(batch))
                .await
                .0,
            200
        );
        (id, block)
    };
    let state = AppState::for_test(dir.path());
    let store = state.planning_store().unwrap();
    let db = Connection::open(PlanningStore::path(&state.paths)).unwrap();
    let (saved, kind, removed, added): (String, String, String, String) = db
        .query_row(
            "SELECT id,kind,a.removed,b.added FROM schedule_groups g
         JOIN schedule_group_days a ON g.sequence=a.group_sequence AND a.date=?1
         JOIN schedule_group_days b ON g.sequence=b.group_sequence AND b.date=?2",
            [A, B],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .unwrap();
    assert_eq!(id, saved);
    assert_eq!(kind, "move");
    assert_eq!(
        serde_json::from_str::<Value>(&removed).unwrap(),
        json!([block])
    );
    assert_eq!(serde_json::from_str::<Vec<Value>>(&added).unwrap().len(), 1);
    let portable = store.export(&state.paths).unwrap();
    replacement::replace(&state.paths, store, portable).unwrap();
    assert_eq!(count(&db), 0);
    assert_eq!(
        db.query_row("SELECT count(*) FROM schedule_group_days", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        0
    );
}

#[tokio::test]
async fn failed_append_rolls_back_receipt_and_retry_is_distinct_after_restoring_both_days() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let block = add(&router, A, "Copy", "09:00").await;
    let originals = [state.load_plan(B).unwrap(), state.load_plan(C).unwrap()];
    let batch = preview(&router, "repeat", &block).await;
    let db = Connection::open(PlanningStore::path(&state.paths)).unwrap();
    db.execute_batch(
        "CREATE TRIGGER fail_day BEFORE INSERT ON days WHEN NEW.date='2099-01-22'
                      BEGIN SELECT RAISE(ABORT,'forced'); END;",
    )
    .unwrap();
    assert_eq!(
        request(&router, "POST", "/plan/schedule", Some(batch.clone()))
            .await
            .0,
        500
    );
    assert_eq!(count(&db), 0);
    assert!(state.load_plan(B).unwrap().revisions[0].blocks.is_empty());
    db.execute_batch("DROP TRIGGER fail_day").unwrap();
    assert_eq!(
        request(&router, "POST", "/plan/schedule", Some(batch.clone()))
            .await
            .0,
        200
    );
    for plan in originals {
        state.save_plan(&plan).unwrap();
    }
    let fresh = preview(&router, "repeat", &block).await;
    assert_ne!(fresh["fingerprint"], batch["fingerprint"]);
    assert_eq!(
        request(&router, "POST", "/plan/schedule", Some(batch))
            .await
            .0,
        409
    );
    assert_eq!(
        request(&router, "POST", "/plan/schedule", Some(fresh))
            .await
            .0,
        200
    );
    assert_eq!(count(&db), 2);
}

#[test]
fn upgrade_from_six_preserves_the_dataset() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let generation = state.planning_store().unwrap().generation().unwrap();
    let path = PlanningStore::path(&state.paths);
    drop(state);
    Connection::open(path)
        .unwrap()
        .execute_batch(
            "DROP TABLE schedule_group_days; DROP TABLE schedule_groups; PRAGMA user_version=6;",
        )
        .unwrap();
    let reopened = AppState::for_test(dir.path());
    let store = reopened.planning_store().unwrap();
    assert_eq!(store.generation().unwrap(), generation);
    let db = Connection::open(PlanningStore::path(&reopened.paths)).unwrap();
    assert_eq!(count(&db), 0);
}

#[tokio::test]
async fn read_receipts_by_id_day_and_cursor_without_exposing_other_blocks() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let block = add(&router, A, "Write", "09:00").await;
    add(&router, B, "Stay private", "15:00").await;
    let list = "/plan/transactions";
    let first = preview(&router, "repeat", &block).await;
    let url = format!("{list}/{}", first["fingerprint"].as_str().unwrap());
    assert_eq!(request(&router, "GET", &url, None).await.0, 404);
    assert_eq!(
        request(&router, "POST", "/plan/schedule", Some(first.clone()))
            .await
            .0,
        200
    );
    let (status, receipt) = request(&router, "GET", &url, None).await;
    assert_eq!(status, 200, "{receipt}");
    assert_eq!(receipt["dates"], json!([B, C]));
    assert_eq!(receipt["kind"], "repeat");
    assert_eq!(receipt["changes"][0]["added"][0]["label"], "Write");
    assert!(!receipt.to_string().contains("Stay private"));
    let mut second = preview(&router, "move", &block).await;
    second["proposal"]["start"] = json!("11:00");
    let (_, new) = request(
        &router,
        "POST",
        "/plan/schedule",
        Some(json!({"mode":"preview","proposal":second["proposal"]})),
    )
    .await;
    second["fingerprint"] = new["fingerprint"].clone();
    assert_eq!(
        request(&router, "POST", "/plan/schedule", Some(second.clone()))
            .await
            .0,
        200
    );
    let latest = request(&router, "GET", &format!("{list}?limit=1&date={A}"), None)
        .await
        .1;
    assert_eq!(latest[0]["id"], second["fingerprint"]);
    assert!(latest[0].get("changes").is_none());
    let cursor = latest[0]["sequence"].as_i64().unwrap();
    let older = request(&router, "GET", &format!("{list}?before={cursor}"), None)
        .await
        .1;
    assert_eq!(older[0]["id"], first["fingerprint"]);
    assert_eq!(
        request(&router, "GET", &format!("{list}?limit=101"), None)
            .await
            .0,
        400
    );
}
