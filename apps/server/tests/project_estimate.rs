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
