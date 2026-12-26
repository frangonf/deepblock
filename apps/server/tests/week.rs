mod common;
use axum::Router;
use common::request;
use deepblock_server::{app, state::AppState, storage::PlanningStore};
use serde_json::{Value, json};

const FIRST: &str = "2099-03-23";
const NEXT: &str = "2099-03-24";
const THIRD: &str = "2099-03-25";
const URL: &str = "/plan/week";

async fn add(router: &Router, date: &str, label: &str) {
    let (status, response) = request(
        router,
        "POST",
        &format!("/plan/replan?date={date}"),
        Some(json!({"operations":[
            {"op":"create","label":label,"start":"09:00","duration":60}
        ]})),
    )
    .await;
    assert_eq!(status, 200, "{response}");
}
async fn read(router: &Router, first: &str) -> Value {
    let (status, response) = request(router, "GET", &format!("{URL}?first={first}"), None).await;
    assert_eq!(status, 200, "{response}");
    response
}
fn proposal(week: &Value, moves: Value) -> Value {
    json!({"mode":"preview","proposal":{"first":FIRST,"base":week["base"],"moves":moves}})
}
async fn post(router: &Router, data: &Value, status: u16) -> Value {
    let (actual, response) = request(router, "POST", URL, Some(data.clone())).await;
    assert_eq!(actual, status, "{response}");
    response
}
async fn preview(router: &Router, mut data: Value) -> Value {
    let response = post(router, &data, 200).await;
    data["mode"] = json!("commit");
    data["fingerprint"] = response["fingerprint"].clone();
    data
}

#[tokio::test]
async fn selective_mixes_respect_unselected_blocks_and_commit_swaps_as_one_reversible_move() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    for (date, label) in [(FIRST, "Read"), (NEXT, "Write"), (THIRD, "Keep")] {
        add(&router, date, label).await;
    }
    let before = state.load_plan(THIRD).unwrap();
    let week = read(&router, FIRST).await;
    let a = json!({"key":week["blocks"][0]["key"],"date":NEXT,"start":"09:00"});
    let b = json!({"key":week["blocks"][1]["key"],"date":FIRST,"start":"09:00"});
    post(&router, &proposal(&week, json!([a])), 409).await;
    post(&router, &proposal(&week, json!([a, a])), 409).await;
    let intent = preview(&router, proposal(&week, json!([a, b]))).await;
    assert_eq!(read(&router, FIRST).await, week);
    let db = rusqlite::Connection::open(PlanningStore::path(&state.paths)).unwrap();
    db.execute_batch("CREATE TRIGGER broken BEFORE INSERT ON intents WHEN NEW.date='2099-03-24' BEGIN SELECT RAISE(ABORT,'forced'); END;").unwrap();
    post(&router, &intent, 500).await;
    assert_eq!(read(&router, FIRST).await, week);
    db.execute_batch("DROP TRIGGER broken").unwrap();
    let send = || request(&router, "POST", URL, Some(intent.clone()));
    let (a, b) = tokio::join!(send(), send());
    assert!(matches!(
        (a.0.as_u16(), b.0.as_u16()),
        (200, 409) | (409, 200)
    ));
    let changed = read(&router, FIRST).await;
    assert_eq!(changed["blocks"][0]["label"], "Write");
    assert_eq!(changed["blocks"][1]["label"], "Read");
    assert_eq!(state.load_plan(THIRD).unwrap(), before);
    let id = intent["fingerprint"].as_str().unwrap();
    let url = format!("/plan/transactions/{id}");
    let saved = request(&router, "GET", &url, None).await.1;
    assert_eq!(saved["dates"], json!([FIRST, NEXT]));
    let url = format!("{url}/undo");
    let undo = request(&router, "POST", &url, Some(json!({"mode":"preview"})))
        .await
        .1;
    assert_eq!(
        request(
            &router,
            "POST",
            &url,
            Some(json!({"mode":"commit","fingerprint":undo["fingerprint"]}))
        )
        .await
        .0,
        200
    );
    let restored = read(&router, FIRST).await;
    assert_eq!(restored["blocks"], week["blocks"]);
    assert_ne!(restored["base"], week["base"]);
    post(&router, &intent, 409).await;
}

#[tokio::test]
async fn selected_times_and_entire_week_are_checked_again_after_review() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    add(&router, FIRST, "Read").await;
    let week = read(&router, FIRST).await;
    let proposal_for = |date: &str| {
        proposal(
            &week,
            json!([{"key":week["blocks"][0]["key"],"date":date,"start":"11:00"}]),
        )
    };
    post(&router, &proposal_for("2099-03-30"), 400).await;
    let mut intent = preview(&router, proposal_for(FIRST)).await;
    intent["proposal"]["moves"][0]["start"] = json!("12:00");
    post(&router, &intent, 409).await;
    intent["proposal"]["moves"][0]["start"] = json!("11:00");
    add(&router, THIRD, "New").await;
    post(&router, &intent, 409).await;
    assert_eq!(
        state
            .load_plan(FIRST)
            .unwrap()
            .active_revision()
            .unwrap()
            .blocks[0]
            .start,
        "09:00"
    );
    let current = read(&router, FIRST).await;
    intent["proposal"]["base"] = current["base"].clone();
    intent["mode"] = json!("preview");
    let fresh = preview(&router, intent).await;
    post(&router, &fresh, 200).await;
    assert_eq!(
        state
            .load_plan(FIRST)
            .unwrap()
            .active_revision()
            .unwrap()
            .blocks[0]
            .start,
        "11:00"
    );
}

#[tokio::test]
async fn protected_blocks_and_elapsed_time_never_move() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    add(&router, FIRST, "Keep").await;
    let mut plan = state.load_plan(FIRST).unwrap();
    for field in [
        "fixed_time",
        "outcome_completed",
        "outcome_interruption_minutes",
    ] {
        let block = &mut plan.revisions[0].blocks[0];
        block.metadata.clear();
        block.metadata.insert(
            field.into(),
            if field == "fixed_time" {
                json!(true)
            } else {
                json!(0)
            },
        );
        state.save_plan(&plan).unwrap();
        let week = read(&router, FIRST).await;
        assert_eq!(week["blocks"][0]["flexible"], false);
        post(
            &router,
            &proposal(
                &week,
                json!([{"key":week["blocks"][0]["key"],"date":NEXT,"start":"11:00"}]),
            ),
            409,
        )
        .await;
    }
    let old = "2001-01-01";
    let mut elapsed = plan;
    elapsed.date = old.into();
    elapsed.revisions[0].blocks[0].metadata.clear();
    state.save_plan(&elapsed).unwrap();
    let week = read(&router, old).await;
    let mut data = proposal(
        &week,
        json!([{"key":week["blocks"][0]["key"],"date":old,"start":"11:00"}]),
    );
    data["proposal"]["first"] = json!(old);
    post(&router, &data, 409).await;
}
