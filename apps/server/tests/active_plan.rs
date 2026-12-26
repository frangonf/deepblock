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

#[tokio::test]
async fn a_client_can_find_its_own_save_after_losing_the_reply() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let date = "2099-07-13";
    let read = format!("/plan/{date}?active=true");
    let base = request(&router, "GET", &read, None).await.1["revisions"][0].clone();
    let mut payload = json!({"base_revision":base,"submission_id":"mine","operations":[
        {"op":"create","block_id":"draft-1","label":"Draft","start":"09:00","duration":30},
        {"op":"update","block_id":"draft-1","label":"Final"}
    ]});
    let save = format!("/plan/replan?date={date}&active=true");
    assert_eq!(
        request(&router, "POST", &save, Some(payload.clone()))
            .await
            .0,
        200
    );
    let other =
        json!({"operations":[{"op":"create","label":"Other","start":"11:00","duration":30}]});
    assert_eq!(request(&router, "POST", &save, Some(other)).await.0, 200);

    // One entry per operation, in order, naming the block it resolved to.
    let plan = state.load_plan(date).unwrap();
    let block = &plan.active_revision().unwrap().blocks[0].id;
    assert_eq!(plan.change_log.len(), 3);
    assert!(
        plan.change_log[..2]
            .iter()
            .all(|entry| &entry.block_id == block && entry.details["submission_id"] == "mine")
    );
    assert!(plan.change_log[2].details.is_empty());

    // Check an accepted retry before the original, now stale precondition.
    let latest = request(&router, "GET", &read, None).await.1;
    let (status, retry) = request(&router, "POST", &save, Some(payload.clone())).await;
    assert_eq!(status, 200);
    assert_eq!(retry, latest);
    payload["submission_id"] = json!("a-new-save");
    assert_eq!(
        request(&router, "POST", &save, Some(payload.clone()))
            .await
            .0,
        409
    );
    for id in ["", &"x".repeat(65)] {
        payload["submission_id"] = json!(id);
        assert_eq!(
            request(&router, "POST", &save, Some(payload.clone()))
                .await
                .0,
            400
        );
    }
    assert_eq!(state.load_plan(date).unwrap(), plan);
}
