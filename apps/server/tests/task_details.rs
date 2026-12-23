mod common;
use axum::http::StatusCode;
use common::request;
use deepblock_server::{app, state::AppState};
use serde_json::json;

#[tokio::test]
async fn details_survive_status_edits_and_reject_stale_writes_and_cycles() {
    let dir = tempfile::tempdir().unwrap();
    let router = app(AppState::for_test(dir.path()));
    for label in ["one", "two"] {
        assert_eq!(
            request(&router, "POST", "/backlog", Some(json!({"label":label})))
                .await
                .0,
            StatusCode::OK
        );
    }
    let (_, tasks) = request(&router, "GET", "/backlog", None).await;
    let url = |i: usize| format!("/backlog/{}", tasks[i]["id"].as_str().unwrap());
    let patch = |i: usize| {
        Some(
            json!({"status":"todo","base":tasks[i],"details":{"estimate":20,"after":tasks[1-i]["id"]}}),
        )
    };
    assert_eq!(
        request(&router, "PATCH", &url(0), patch(0)).await.0,
        StatusCode::OK
    );
    assert_eq!(
        request(&router, "PATCH", &url(0), patch(0)).await.0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        request(&router, "PATCH", &url(1), patch(1)).await.0,
        StatusCode::BAD_REQUEST
    );
    let (_, changed) = request(&router, "PATCH", &url(0), Some(json!({"status":"done"}))).await;
    assert_eq!(changed[0]["details"]["estimate"], 20);
    let (_, left) = request(&router, "DELETE", &url(1), None).await;
    assert!(left[0]["details"]["after"].is_null());
}

#[tokio::test]
async fn repeated_captures_preserve_local_progress() {
    let dir = tempfile::tempdir().unwrap();
    let router = app(AppState::for_test(dir.path()));
    let id = uuid::Uuid::new_v4().to_string();
    let input = |label: &str| Some(json!({"label":label,"id":id}));
    assert_eq!(
        request(&router, "POST", "/capture", input("Read")).await.0,
        StatusCode::OK
    );
    request(
        &router,
        "PATCH",
        &format!("/backlog/{id}"),
        Some(json!({"status":"done"})),
    )
    .await;
    let (_, entry) = request(&router, "POST", "/capture", input("Read")).await;
    assert_eq!(entry["status"], "done");
    assert_eq!(
        request(&router, "POST", "/capture", input("Replace"))
            .await
            .0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        request(&router, "GET", "/backlog", None)
            .await
            .1
            .as_array()
            .unwrap()
            .len(),
        1
    );
}
