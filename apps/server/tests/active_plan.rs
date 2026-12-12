mod common;

use common::request;
use deepblock_server::{app, models::today_string, state::AppState};
use serde_json::json;

#[tokio::test]
async fn compact_edits_share_the_full_plan_and_keep_undo_and_conflict_semantics() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let date = today_string();
    let read = format!("/plan/{date}?active=true");
    let save = format!("/plan/replan?date={date}&active=true");
    let mut previous = request(&router, "GET", &read, None).await.1;
    let mut history = vec![];
    for i in 0..28 {
        let head = previous["revisions"][0].clone();
        let op = if i == 0 {
            json!({"op":"create","label":"Original","start":"09:00","duration":30})
        } else {
            json!({"op":"update","block_id":head["blocks"][0]["id"],"label":format!("Work {i}")})
        };
        let payload = json!({"base_revision":head,"operations":[op]});
        let (status, compact) = request(&router, "POST", &save, Some(payload.clone())).await;
        assert_eq!(status, 200, "{compact}");
        assert_eq!(compact["revisions"].as_array().unwrap().len(), 1);
        assert_eq!(request(&router, "GET", &read, None).await.1, compact);
        assert_eq!(request(&router, "POST", &save, Some(payload)).await.0, 409);
        history.push(compact["revisions"][0].clone());
        previous = compact;
    }
    assert_eq!(history.last().unwrap()["id"], "AB");
    assert_eq!(
        request(&router, "GET", "/plan/today?active=true", None)
            .await
            .1,
        previous
    );
    let full = request(&router, "GET", "/plan/today", None).await.1;
    assert_eq!(full["revisions"], json!(history));
    assert_eq!(full["change_log"], previous["change_log"]);
    assert_eq!(
        request(&router, "POST", "/plan/undo", None).await.1["revisions"],
        json!(&history[..27])
    );
    assert_eq!(request(&router, "POST", "/plan/redo", None).await.1, full);
    assert_eq!(state.load_history(&date).unwrap().undo.len(), 28);
}

#[tokio::test]
async fn compact_append_rejects_reuse_of_an_imported_revision_id() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let mut plan = state.load_plan("2099-07-12").unwrap();
    plan.revisions[0].id = "C".into();
    let mut head = plan.revisions[0].clone();
    head.id = "B".into();
    plan.revisions.push(head);
    state.save_plan(&plan).unwrap();
    let router = app(state.clone());
    let response = request(
        &router,
        "POST",
        "/plan/replan?date=2099-07-12&active=true",
        Some(json!({"operations":[{"op":"create","label":"Draft","start":"09:00","duration":30}]})),
    )
    .await;
    assert_eq!(response.0, 400);
    assert_eq!(state.load_plan(&plan.date).unwrap(), plan);
    assert!(state.load_history(&plan.date).unwrap().undo.is_empty());
}
