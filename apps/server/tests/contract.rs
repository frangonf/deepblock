mod common;

use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use common::request;
use deepblock_server::{app, routes::storage::GENERATION_HEADER, state::AppState};
use serde_json::{Value, json};
use tower::ServiceExt;

#[tokio::test]
async fn examples_and_rejections_match_the_router() {
    let dir = tempfile::tempdir().unwrap();
    let router = app(AppState::for_test(dir.path()));
    let doc: Value = serde_json::from_str(include_str!("../../../docs/openapi.json")).unwrap();
    let example = |path: &str, method: &str| {
        doc["paths"][path][method]["requestBody"]["content"]["application/json"]["example"].clone()
    };
    let (status, storage) = request(&router, "GET", "/storage/status", None).await;
    assert_eq!(status, 200);
    let advertised = &doc["paths"]["/storage/status"]["get"]["responses"]["200"]["content"]["application/json"]
        ["example"]["capabilities"];
    assert_eq!(&storage["capabilities"], advertised);
    for flag in ["replan_receipts", "agent_attribution"] {
        assert!(advertised.as_array().unwrap().contains(&json!(flag)));
    }
    let patch = example("/config", "patch");
    let (status, config) = request(&router, "PATCH", "/config", Some(patch)).await;
    assert_eq!(status, 200);
    assert_eq!(config["time_format"], "24h");
    assert_eq!(request(&router, "GET", "/config", None).await.1, config);
    let date = "/plan/2098-01-03";
    let save = "/plan/replan?date=2098-01-03";
    let before = request(&router, "GET", date, None).await.1;
    let mut batch = example("/plan/replan", "post");
    batch["base_revision"] = before["revisions"][0].clone();
    for (generation, expected) in [
        (None, StatusCode::PRECONDITION_REQUIRED),
        (Some("old"), StatusCode::CONFLICT),
    ] {
        let mut builder = Request::post(save).header("content-type", "application/json");
        if let Some(value) = generation {
            builder = builder.header(GENERATION_HEADER, value);
        }
        let reply = router
            .clone()
            .oneshot(builder.body(Body::from(batch.to_string())).unwrap())
            .await
            .unwrap();
        assert_eq!(reply.status(), expected);
        assert!(
            reply.headers()["content-type"]
                .to_str()
                .unwrap()
                .starts_with("text/plain")
        );
    }
    let mut invalid = batch.clone();
    invalid["operations"]
        .as_array_mut()
        .unwrap()
        .push(json!({"op":"create","label":"Wrong","start":"29:00","duration":15}));
    assert_eq!(request(&router, "POST", save, Some(invalid)).await.0, 400);
    assert_eq!(request(&router, "GET", date, None).await.1, before);
    let (status, saved) = request(&router, "POST", save, Some(batch.clone())).await;
    assert_eq!(status, 200);
    assert_eq!(saved["revisions"][0]["blocks"][0]["duration"], 45);
    let (status, error) = request(&router, "POST", save, Some(batch)).await;
    assert_eq!(status, 409);
    assert_eq!(error["code"], "conflict");
    assert_eq!(request(&router, "GET", date, None).await.1, saved);
}
