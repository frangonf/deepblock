mod common;
use chrono::{Days, Local};
use common::request;
use deepblock_server::{app, state::AppState};
use serde_json::json;

#[tokio::test]
async fn only_the_final_revision_of_prior_days_contributes_and_estimation_is_read_only() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let project = uuid::Uuid::new_v4().to_string();
    let (_, base) = request(&router, "GET", "/context", None).await;
    let mut catalog = base.clone();
    catalog["projects"] = json!([{"id":project,"name":"Study","ownership":"personal"}]);
    let (status, _) = request(
        &router,
        "PUT",
        "/context",
        Some(json!({"base":base,"catalog":catalog})),
    )
    .await;
    assert!(status.is_success());
    let today = Local::now().date_naive();
    for offset in [0, 1, 2, 28, 29] {
        let date = today - Days::new(offset);
        let path = format!("/plan/replan?date={date}");
        let (status,result)=request(&router,"POST",&path,Some(json!({"operations":[{"op":"create","label":"Task","start":"09:00","duration":30,"project_id":project,"actual_duration":15}]}))).await;
        assert!(status.is_success(), "{result}");
        let id = &result["revisions"][0]["blocks"][0]["id"];
        let (status, _) = request(
            &router,
            "POST",
            &path,
            Some(json!({"operations":[{"op":"update","block_id":id,"actual_duration":45}]})),
        )
        .await;
        assert!(status.is_success());
    }
    let store = state.planning_store().unwrap();
    let before = store.export(&state.paths).unwrap();
    let (_, e) = request(
        &router,
        "GET",
        &format!("/review/estimate?project={project}&minutes=40"),
        None,
    )
    .await;
    assert_eq!(e["reported"], 3, "{e}");
    assert_eq!(e["suggested_minutes"], 60);
    assert_eq!(store.export(&state.paths).unwrap(), before);
}

#[tokio::test]
async fn voluntary_interruptions_are_distinct_from_unreported_time_and_clearable() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let today = Local::now().date_naive();
    let mut last = String::new();
    for offset in [1, 2, 3] {
        let date = today - Days::new(offset);
        let (status, plan) = request(
            &router,
            "POST",
            &format!("/plan/replan?date={date}"),
            Some(json!({"operations":[
                {"op":"create","label":"Private","start":"09:00","duration":30}
            ]})),
        )
        .await;
        assert!(status.is_success(), "{plan}");
        let id = plan["revisions"][0]["blocks"][0]["id"].as_str().unwrap();
        last = format!("/blocks/{id}/outcome?date={date}");
        let outcome = json!({
            "completed": true, "actual_duration": 45,
            "interruption_minutes": if offset == 1 { 0 } else { 15 }
        });
        let (status, plan) = request(&router, "PATCH", &last, Some(outcome)).await;
        assert_eq!(status, 200, "{plan}");
        assert_eq!(plan["revisions"].as_array().unwrap().len(), 1);
    }
    let url = "/review/estimate?minutes=40";
    let original = request(&router, "GET", url, None).await.1;
    assert_eq!(original["finished"]["suggested_minutes"], 60);
    assert_eq!(original["with_interruptions"]["suggested_minutes"], 80);
    assert_eq!(original["with_interruptions"]["reported"], 3);
    assert!(!original.to_string().contains("Private"));
    assert_eq!(
        request(
            &router,
            "GET",
            "/review/estimate?minutes=40&project=other",
            None
        )
        .await
        .1["eligible"],
        0
    );
    for (payload, expected) in [
        (json!({"focus_rating":3}), 200),
        (json!({"interruption_minutes":1441}), 400),
    ] {
        assert_eq!(
            request(&router, "PATCH", &last, Some(payload)).await.0,
            expected
        );
        assert_eq!(request(&router, "GET", url, None).await.1, original);
    }
    let (status, _) = request(
        &router,
        "PATCH",
        &last,
        Some(json!({"interruption_minutes":null})),
    )
    .await;
    assert_eq!(status, 200);
    let revised = request(&router, "GET", url, None).await.1;
    assert_eq!(revised["finished"], original["finished"]);
    assert_eq!(revised["with_interruptions"]["reported"], 2);
    assert_eq!(
        revised["with_interruptions"]["suggested_minutes"],
        serde_json::Value::Null
    );
}
