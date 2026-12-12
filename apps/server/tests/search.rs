mod common;
use common::request;
use deepblock_server::{app, state::AppState};
use serde_json::json;
#[tokio::test]
async fn search_covers_saved_content_without_creating_plans() {
    let dir = tempfile::tempdir().unwrap();
    let router = app(AppState::for_test(dir.path()));
    request(&router, "POST", "/backlog", Some(json!({"label":"Café"}))).await;
    request(
        &router,
        "PUT",
        "/notes/2040-04-04",
        Some(json!({"content":"Decision: CAFÉ [[2040-04-01]]"})),
    )
    .await;
    request(&router,"POST","/plan/replan?date=2040-04-05",Some(json!({"operations":[{"op":"create","label":"Read café","duration":20,"start":"08:00"}]}))).await;
    let (_, hits) = request(&router, "POST", "/search", Some(json!({"query":"café"}))).await;
    assert_eq!(hits.as_array().unwrap().len(), 3);
    assert_eq!(hits[2]["date"], "2040-04-05");
    let (_, hits) = request(
        &router,
        "POST",
        "/search",
        Some(json!({"query":"[[2040-04-01]]"})),
    )
    .await;
    assert_eq!(hits[0]["date"], "2040-04-04");
}
