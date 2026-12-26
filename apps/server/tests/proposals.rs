mod common;
use axum::Router;
use common::request;
use deepblock_server::{
    app,
    models::{Backlog, BacklogStatus, TaskDetails},
    state::AppState,
    storage::PlanningStore,
};
use serde_json::{Value, json};

const A: &str = "2099-04-06";
const B: &str = "2099-04-07";
const BASE: &str = "/plan/proposals";

fn setup() -> (tempfile::TempDir, AppState, Router, Value) {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let task = Backlog {
        id: "write".into(),
        label: "Write".into(),
        status: BacklogStatus::Todo,
        details: Some(TaskDetails {
            estimate: Some(90),
            ..Default::default()
        }),
    };
    state.save_backlog(std::slice::from_ref(&task)).unwrap();
    let proposal = json!({
        "first":A,"last":B,"submission_id":"review","agent":"planning-helper","task":task,
        "sessions":[{"date":A,"start":"09:00","duration":30},{"date":B,"start":"13:30","duration":60}]
    });
    let router = app(state.clone());
    (dir, state, router, proposal)
}

async fn post(router: &Router, url: &str, data: &Value, status: u16) -> Value {
    let (actual, body) = request(router, "POST", url, Some(data.clone())).await;
    assert_eq!(actual, status, "{body}");
    body
}

async fn get(router: &Router, url: &str) -> Value {
    let (actual, body) = request(router, "GET", url, None).await;
    assert_eq!(actual, 200, "{body}");
    body
}

fn receipt(item: &Value) -> Value {
    json!({"fingerprint":item["fingerprint"],"sessions":item["proposal"]["sessions"]})
}

#[tokio::test]
async fn submit_retry_edit_and_approve_across_restart() {
    let (dir, state, router, proposal) = setup();
    let store = state.planning_store().unwrap();
    let original = store.export(&state.paths).unwrap();
    let mut events = state.events.subscribe();
    let saved = post(&router, BASE, &proposal, 200).await;
    assert_eq!(
        events.try_recv().unwrap().r#type.as_deref(),
        Some("proposals_changed")
    );
    assert_eq!(saved["proposal"], proposal);
    assert_eq!(saved["status"], "pending");
    assert_eq!(store.export(&state.paths).unwrap(), original);
    assert_eq!(get(&router, "/plan/proposals/count").await["pending"], 1);
    assert_eq!(post(&router, BASE, &proposal, 200).await, saved);
    let mut changed = proposal.clone();
    changed["agent"] = json!("another");
    post(&router, BASE, &changed, 409).await;
    let url = format!("{BASE}/{}", saved["id"].as_str().unwrap());
    drop(router);
    drop(state);
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    assert_eq!(get(&router, BASE).await, json!([saved]));
    let selection = json!([{"date":B,"start":"11:15","duration":45}]);
    let edit = json!({"sessions":selection});
    let review = post(&router, &format!("{url}/review"), &edit, 200).await;
    assert_ne!(review["fingerprint"], saved["fingerprint"]);
    assert_eq!(get(&router, &url).await, saved);
    let approve = format!("{url}/approve");
    post(
        &router,
        &approve,
        &json!({"sessions":selection,"fingerprint":saved["fingerprint"]}),
        409,
    )
    .await;
    let body = json!({"sessions":selection,"fingerprint":review["fingerprint"]});
    let decided = post(&router, &approve, &body, 200).await;
    assert_eq!(decided["status"], "approved");
    assert_eq!(decided["proposal"]["sessions"], selection);
    assert_eq!(decided["block_ids"], review["block_ids"]);
    assert_eq!(decided["fingerprint"], review["fingerprint"]);
    assert_eq!(post(&router, BASE, &proposal, 200).await, decided);
    assert_eq!(get(&router, "/plan/proposals/count").await["pending"], 0);
    post(&router, &approve, &body, 409).await;
    post(&router, &format!("{url}/reject"), &json!({}), 409).await;
    assert!(
        state
            .load_plan(A)
            .unwrap()
            .active_revision()
            .unwrap()
            .blocks
            .is_empty()
    );
    let plan = state.load_plan(B).unwrap();
    let blocks = &plan.active_revision().unwrap().blocks;
    assert_eq!(blocks.len(), 1);
    assert_eq!(blocks[0].start, "11:15");
    assert_eq!(blocks[0].id, review["block_ids"][B]);
    assert_eq!(
        plan.change_log.last().unwrap().details["agent"],
        "planning-helper"
    );

    let history = get(&router, "/plan/transactions?submission_id=review").await;
    assert_eq!(history[0]["id"], decided["fingerprint"]);
    assert_eq!(history[0]["dates"], json!([B]));
    let undo = format!(
        "/plan/transactions/{}/undo",
        decided["fingerprint"].as_str().unwrap()
    );
    let reversal = post(&router, &undo, &json!({"mode":"preview"}), 200).await;
    post(
        &router,
        &undo,
        &json!({"mode":"commit","fingerprint":reversal["fingerprint"]}),
        200,
    )
    .await;
    assert!(
        state
            .load_plan(B)
            .unwrap()
            .active_revision()
            .unwrap()
            .blocks
            .is_empty()
    );
    assert_eq!(get(&router, &url).await, decided);
    let store = state.planning_store().unwrap();
    deepblock_server::replacement::replace(&state.paths, store, original).unwrap();
    assert_eq!(get(&router, BASE).await, json!([]));
    assert_eq!(request(&router, "GET", &url, None).await.0, 404);
}

#[tokio::test]
async fn peer_edits_require_a_fresh_preview_and_invalid_sessions_never_save() {
    let (_dir, state, router, proposal) = setup();
    let mut invalid = proposal.clone();
    invalid["agent"] = Value::Null;
    post(&router, BASE, &invalid, 400).await;
    let saved = post(&router, BASE, &proposal, 200).await;
    let url = format!("{BASE}/{}", saved["id"].as_str().unwrap());
    post(&router,&format!("/plan/replan?date={A}"),&json!({"operations":[
        {"op":"create","label":"Meeting","start":"15:00","duration":60,"metadata":{"fixed_time":true}}
    ]}),200).await;
    post(&router, &format!("{url}/approve"), &receipt(&saved), 409).await;
    let review = format!("{url}/review");
    post(
        &router,
        &review,
        &json!({"sessions":[{"date":A,"start":"15:00","duration":60}]}),
        409,
    )
    .await;
    post(
        &router,
        &review,
        &json!({"sessions":[{"date":"2099-04-08","start":"10:00","duration":60}]}),
        400,
    )
    .await;
    let fresh = post(
        &router,
        &review,
        &json!({"sessions":proposal["sessions"]}),
        200,
    )
    .await;
    assert_ne!(fresh["fingerprint"], saved["fingerprint"]);
    let mut approved = receipt(&saved);
    approved["fingerprint"] = fresh["fingerprint"].clone();
    post(&router, &format!("{url}/approve"), &approved, 200).await;
    assert_eq!(
        state
            .load_plan(A)
            .unwrap()
            .active_revision()
            .unwrap()
            .blocks
            .len(),
        2
    );
}

#[tokio::test]
async fn rejected_or_expired_proposals_cannot_be_applied() {
    let (_dir, state, router, mut proposal) = setup();
    let rejected = post(&router, BASE, &proposal, 200).await;
    let url = format!("{BASE}/{}", rejected["id"].as_str().unwrap());
    let item = post(&router, &format!("{url}/reject"), &json!({}), 200).await;
    assert_eq!(item["status"], "rejected");
    post(&router, &format!("{url}/approve"), &receipt(&rejected), 409).await;
    proposal["submission_id"] = json!("expired");
    let expired = post(&router, BASE, &proposal, 200).await;
    let db = rusqlite::Connection::open(PlanningStore::path(&state.paths)).unwrap();
    db.execute(
        "UPDATE session_proposals SET expires=unixepoch()-1 WHERE status='pending'",
        [],
    )
    .unwrap();
    let url = format!("{BASE}/{}", expired["id"].as_str().unwrap());
    assert_eq!(get(&router, &url).await["status"], "expired");
    assert_eq!(get(&router, "/plan/proposals/count").await["pending"], 0);
    post(&router, &format!("{url}/approve"), &receipt(&expired), 409).await;
    post(&router, &format!("{url}/reject"), &json!({}), 409).await;
    assert!(
        state
            .planning_store()
            .unwrap()
            .calendar(A, B)
            .unwrap()
            .is_empty()
    );
}

#[tokio::test]
async fn approval_rolls_back_with_a_failed_second_day() {
    let (_dir, state, router, proposal) = setup();
    let saved = post(&router, BASE, &proposal, 200).await;
    let url = format!("{BASE}/{}", saved["id"].as_str().unwrap());
    let db = rusqlite::Connection::open(PlanningStore::path(&state.paths)).unwrap();
    db.execute_batch(
        "CREATE TRIGGER stop_b BEFORE INSERT ON days WHEN NEW.date='2099-04-07'
                      BEGIN SELECT RAISE(ABORT,'disk fault'); END;",
    )
    .unwrap();
    post(&router, &format!("{url}/approve"), &receipt(&saved), 500).await;
    assert_eq!(get(&router, &url).await, saved);
    assert!(
        state
            .planning_store()
            .unwrap()
            .calendar(A, B)
            .unwrap()
            .is_empty()
    );
    assert_eq!(get(&router, "/plan/transactions").await, json!([]));
    db.execute_batch("DROP TRIGGER stop_b;").unwrap();
    post(&router, &format!("{url}/approve"), &receipt(&saved), 200).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn racing_decisions_have_one_winner() {
    let (_dir, state, router, proposal) = setup();
    let saved = post(&router, BASE, &proposal, 200).await;
    let url = format!("{BASE}/{}", saved["id"].as_str().unwrap());
    let approve = format!("{url}/approve");
    let reject = format!("{url}/reject");
    let (a, b) = tokio::join!(
        request(&router, "POST", &approve, Some(receipt(&saved))),
        request(&router, "POST", &reject, Some(json!({}))),
    );
    let mut results = [a.0.as_u16(), b.0.as_u16()];
    results.sort();
    assert_eq!(results, [200, 409]);
    let result = get(&router, &url).await;
    let active = state.planning_store().unwrap().calendar(A, B).unwrap();
    if a.0 == 200 {
        assert_eq!(result["status"], "approved");
        assert_eq!(active.len(), 2);
    } else {
        assert_eq!(result["status"], "rejected");
        assert!(active.is_empty());
    }
}

#[tokio::test]
async fn upgrade_preserves_existing_plans_and_starts_with_an_empty_inbox() {
    let (dir, state, router, proposal) = setup();
    post(
        &router,
        &format!("/plan/replan?date={A}"),
        &json!({"operations":[
            {"op":"create","label":"Meeting","start":"15:00","duration":60}
        ]}),
        200,
    )
    .await;
    let before = state
        .planning_store()
        .unwrap()
        .export(&state.paths)
        .unwrap();
    let path = PlanningStore::path(&state.paths);
    drop(router);
    drop(state);
    let db = rusqlite::Connection::open(path).unwrap();
    db.execute_batch("DROP TABLE session_proposals; PRAGMA user_version=7;")
        .unwrap();
    drop(db);
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    assert_eq!(get(&router, BASE).await, json!([]));
    let store = state.planning_store().unwrap();
    assert_eq!(store.export(&state.paths).unwrap(), before);
    post(&router, BASE, &proposal, 200).await;
    assert_eq!(get(&router, "/plan/proposals/count").await["pending"], 1);
    assert_eq!(store.export(&state.paths).unwrap(), before);
}

#[tokio::test]
async fn inbox_and_direct_session_writes_cannot_claim_the_same_submission() {
    let (_dir, _state, router, proposal) = setup();
    let direct = "/plan/sessions";
    let preview = post(
        &router,
        direct,
        &json!({"proposal":proposal,"mode":"preview"}),
        200,
    )
    .await;
    let commit = json!({"proposal":proposal,"mode":"commit","fingerprint":preview["fingerprint"]});
    let pending = post(&router, BASE, &proposal, 200).await;
    post(&router, direct, &commit, 409).await;
    post(
        &router,
        &format!("{BASE}/{}/reject", pending["id"].as_str().unwrap()),
        &json!({}),
        200,
    )
    .await;
    post(&router, direct, &commit, 409).await;
    assert_eq!(get(&router, "/plan/transactions").await, json!([]));

    let mut other = proposal;
    other["submission_id"] = json!("direct");
    let fresh = post(
        &router,
        direct,
        &json!({"proposal":other,"mode":"preview"}),
        200,
    )
    .await;
    post(
        &router,
        direct,
        &json!({"proposal":other,"mode":"commit","fingerprint":fresh["fingerprint"]}),
        200,
    )
    .await;
    other["sessions"][0]["start"] = json!("15:00");
    other["sessions"][1]["start"] = json!("15:00");
    post(&router, BASE, &other, 409).await;
    assert_eq!(get(&router, "/plan/proposals/count").await["pending"], 0);
}
