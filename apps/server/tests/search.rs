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

#[tokio::test]
async fn calendar_and_literal_search_follow_active_content_across_edits_and_reopen() {
    let dir = tempfile::tempdir().unwrap();
    let date = "2055-02-02";
    let router = app(AppState::for_test(dir.path()));
    let edit = format!("/plan/replan?date={date}");
    let (_,plan)=request(&router,"POST",&edit,Some(json!({"operations":[
        {"op":"create","label":"Año \"Plan\"","start":"10:00","duration":30,"next_action":"Draft OR read"},
        {"op":"create","label":"Later","start":"11:00","duration":30,"status":"cancelled"}
    ]}))).await;
    let id = plan["revisions"][0]["blocks"][0]["id"].clone();
    assert!(id.is_string(), "{plan}");
    for query in ["ÑO", "ño \"pla", "draft OR read", "\"Plan\""] {
        let (_, hits) = request(&router, "POST", "/search", Some(json!({"query":query}))).await;
        assert_eq!(hits[0]["id"], id, "{query} {hits}");
    }
    let (_, updated) = request(
        &router,
        "POST",
        &edit,
        Some(json!({"operations":[
            {"op":"update","block_id":id,"label":"New commitment","next_action":"Complete"}
        ]})),
    )
    .await;
    assert_eq!(updated["revisions"].as_array().unwrap().len(), 2);
    drop(router);
    let router = app(AppState::for_test(dir.path()));
    for query in ["año", "draft OR read", "missing OR absent"] {
        let (_, hits) = request(&router, "POST", "/search", Some(json!({"query":query}))).await;
        assert_eq!(hits, json!([]));
    }
    let (_, hits) = request(&router, "POST", "/search", Some(json!({"query":"ommit"}))).await;
    assert_eq!(hits[0]["id"], id);
    let (_, days) = request(
        &router,
        "GET",
        "/plan/calendar?start=2055-02-01&end=2055-02-28",
        None,
    )
    .await;
    assert_eq!(
        days,
        json!({"2055-02-02":[{"id":id,"label":"New commitment","start":"10:00","duration":30}]})
    );
    let (status, _) = request(
        &router,
        "GET",
        "/plan/calendar?start=2055-01-01&end=2055-02-01",
        None,
    )
    .await;
    assert_eq!(status, axum::http::StatusCode::BAD_REQUEST);
}
