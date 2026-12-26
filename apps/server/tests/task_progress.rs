mod common;
use common::request;
use deepblock_server::{app, models::DayPlan, state::AppState};
use serde_json::{Value, json};

#[tokio::test]
async fn progress_reads_only_current_linked_sessions_and_respects_undo_and_missing_reports() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let path = "/plan/task-progress?task_id=paper";
    let read = || request(&router, "GET", path, None);
    assert_eq!(read().await.1["sessions"], json!([]));
    let block = |id, status, actual: Option<u16>, task| {
        json!({
            "id":id, "label":"Private label","created_at":"2020-01-01T10:00:00","start":"09:00","duration":120,
            "type":"focus","status":status,"actual_duration":actual,"metadata":{"backlog_task_id":task},
        })
    };
    let day = |date: &str, blocks: Value| {
        let mut day = DayPlan::new(date);
        day.active_revision_mut().unwrap().blocks = serde_json::from_value(blocks).unwrap();
        state.save_plan(&day).unwrap();
    };
    day(
        "2020-03-08",
        json!([
            block("one", "done", Some(65), "paper"),
            block("cancelled", "cancelled", Some(10), "paper"),
            block("foreign", "done", Some(10), "book")
        ]),
    );
    day("2020-03-09", json!([block("two", "done", None, "paper")]));
    day(
        "2020-03-10",
        json!([block("three", "confirmed", None, "paper")]),
    );

    let create = || {
        request(
            &router,
            "POST",
            "/plan/replan",
            Some(
                json!({"operations":[{"op":"create","label":"Later","start":"10:00","duration":60,"metadata":{"backlog_task_id":"paper"}}]}),
            ),
        )
    };
    let first = create().await;
    assert_eq!(first.0, 200);
    let id = first.1["revisions"][0]["blocks"][0]["id"].as_str().unwrap();
    let before = read().await.1;
    let (status, changed) = request(
        &router,
        "POST",
        "/plan/replan",
        Some(json!({"operations":[{"op":"update","block_id":id,"duration":90}]})),
    )
    .await;
    assert_eq!(status, 200, "{changed}");
    let progress = read().await.1;
    assert_eq!(progress["sessions"].as_array().unwrap().len(), 4);
    assert_eq!(progress["sessions"][3]["duration"], 90);
    assert_ne!(before["fingerprint"], progress["fingerprint"]);
    assert!(!progress.to_string().contains("Private label"));
    assert_eq!(request(&router, "POST", "/plan/undo", None).await.0, 200);
    assert_eq!(read().await.1, before);

    let (status, _) = request(
        &router,
        "PATCH",
        "/blocks/two/outcome?date=2020-03-09",
        Some(json!({"actual_duration":0,"completed":false})),
    )
    .await;
    assert_eq!(status, 200);
    let progress = read().await.1;
    assert_ne!(before["fingerprint"], progress["fingerprint"]);
    let days = &progress["sessions"];
    assert_eq!(days[0]["actual_duration"], 65);
    assert_eq!(days[0]["completed"], true);
    assert_eq!(days[1]["actual_duration"], 0);
    assert_eq!(days[1]["completed"], false);
    assert_eq!(days[2]["actual_duration"], Value::Null);
    assert_eq!(days[2]["completed"], Value::Null);

    drop(router);
    drop(state);
    let router = app(AppState::for_test(dir.path()));
    assert_eq!(request(&router, "GET", path, None).await.1, progress);
    assert_eq!(
        request(&router, "GET", "/plan/task-progress?task_id=", None)
            .await
            .0,
        400
    );
}
