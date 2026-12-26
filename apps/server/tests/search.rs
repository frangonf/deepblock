mod common;
use common::request;
use deepblock_server::{app, state::AppState};
use serde_json::json;
#[tokio::test]
async fn search_covers_saved_content_without_creating_plans() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    std::fs::write(state.paths.notes_dir().join("README.md"), "Unmanaged café").unwrap();
    let router = app(state);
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

#[tokio::test]
async fn search_skips_cancelled_blocks_for_long_and_short_terms() {
    let dir = tempfile::tempdir().unwrap();
    let router = app(AppState::for_test(dir.path()));
    let edit = "/plan/replan?date=2055-02-02";
    let (_, plan) = request(
        &router,
        "POST",
        edit,
        Some(json!({"operations":[
            {"op":"create","label":"Review budget","start":"10:00","duration":30},
            {"op":"create","label":"Budget call","start":"11:00","duration":30,"next_action":"Ask qz"}
        ]})),
    )
    .await;
    let blocks = plan["revisions"][0]["blocks"].as_array().unwrap();
    let (review, call) = (
        blocks[0]["id"].as_str().unwrap(),
        blocks[1]["id"].as_str().unwrap(),
    );
    let search = async |query: &str| {
        let (_, hits) = request(&router, "POST", "/search", Some(json!({"query":query}))).await;
        let mut ids: Vec<_> = hits
            .as_array()
            .unwrap()
            .iter()
            .map(|hit| hit["id"].as_str().unwrap().to_owned())
            .collect();
        ids.sort_by_key(|id| review != id);
        ids
    };
    assert_eq!(search("budget").await, [review, call]);
    assert_eq!(search("qz").await, [call]);

    let set = async |status: &str| {
        let update = json!({"op":"update","block_id":call,"status":status});
        request(&router, "POST", edit, Some(json!({"operations":[update]}))).await
    };
    set("cancelled").await;
    assert_eq!(search("budget").await, [review]);
    // Terms under three characters bypass the trigram index.
    assert!(search("qz").await.is_empty());
    set("proposed").await;
    assert_eq!(search("qz").await, [call]);
}
