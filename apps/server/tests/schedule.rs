mod common;
use common::request;
use deepblock_server::{app, state::AppState};
use serde_json::{Value, json};

const A: &str = "2099-03-26";
const B: &str = "2099-03-27";
const C: &str = "2099-03-28";

async fn seed(router: &axum::Router, date: &str, fixed: bool) -> Value {
    let (status, plan) = request(router, "POST", &format!("/plan/replan?date={date}"), Some(json!({
        "operations":[{"op":"create", "start":"09:00", "duration":50, "label":"Read", "metadata":{"fixed_time":fixed}}]
    }))).await;
    assert_eq!(status, 200, "{plan}");
    plan["revisions"][0]["blocks"][0].clone()
}

async fn preview(router: &axum::Router, proposal: &Value) -> Value {
    let (status, response) = request(
        router,
        "POST",
        "/plan/schedule",
        Some(json!({"mode":"preview","proposal":proposal})),
    )
    .await;
    assert_eq!(status, 200, "{response}");
    response
}

async fn apply(router: &axum::Router, proposal: &Value, preview: &Value) -> u16 {
    request(
        router,
        "POST",
        "/plan/schedule",
        Some(json!({"mode":"commit","proposal":proposal,"fingerprint":preview["fingerprint"]})),
    )
    .await
    .0
    .as_u16()
}

#[tokio::test]
async fn flexible_move_rechecks_both_heads_and_keeps_history_and_identity() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let original = seed(&router, A, false).await;
    let proposal = json!({"kind":"move","source":A,"dates":[B],"start":"09:00","latest":"10:00","block":original});
    let stale = preview(&router, &proposal).await;
    assert!(state.load_plan(B).unwrap().revisions[0].blocks.is_empty());
    let fixed = seed(&router, B, true).await;
    assert_eq!(apply(&router, &proposal, &stale).await, 409);
    assert_eq!(state.load_plan(A).unwrap().revisions.len(), 1);
    let next = preview(&router, &proposal).await;
    assert_eq!(next["slots"][B], "09:50");
    let (one, two) = tokio::join!(
        apply(&router, &proposal, &next),
        apply(&router, &proposal, &next)
    );
    assert!(matches!((one, two), (200, 409) | (409, 200)));
    let from = state.load_plan(A).unwrap();
    let to = state.load_plan(B).unwrap();
    assert_eq!(from.revisions.len(), 2);
    assert!(from.revisions[1].blocks.is_empty());
    assert_eq!(to.revisions.len(), 2);
    assert_eq!(to.revisions[1].blocks[0], to.revisions[0].blocks[0]);
    assert_eq!(to.revisions[1].blocks[1].id, from.revisions[0].blocks[0].id);
    assert_eq!(to.revisions[1].blocks[1].start, "09:50");
    let locked = json!({"kind":"move","source":B,"dates":[C],"start":"09:00","block":fixed});
    assert_eq!(
        request(
            &router,
            "POST",
            "/plan/schedule",
            Some(json!({"mode":"preview","proposal":locked}))
        )
        .await
        .0,
        409
    );
}

#[tokio::test]
async fn repeat_checks_whole_set_and_never_duplicates_or_copies_reports() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    seed(&router, A, false).await;
    let mut source = state.load_plan(A).unwrap();
    let task = &mut source.revisions[0].blocks[0];
    task.artifacts.push("ref".to_string());
    task.actual_duration = Some(0);
    task.metadata
        .insert("outcome_completed".to_owned(), json!(true));
    state.save_plan(&source).unwrap();
    seed(&router, C, true).await;
    let mut p = json!({"kind":"repeat","source":A,"dates":[B,C],"block":source.revisions[0].blocks[0],"start":"09:00"});
    let blocked = preview(&router, &p).await;
    assert!(blocked["slots"][C].is_null());
    assert_eq!(apply(&router, &p, &blocked).await, 409);
    assert!(
        state
            .planning_store()
            .unwrap()
            .load_day(B)
            .unwrap()
            .is_none()
    );
    p["start"] = json!("11:00");
    assert_eq!(apply(&router, &p, &blocked).await, 409);
    let next = preview(&router, &p).await;
    assert_eq!(apply(&router, &p, &next).await, 200);
    assert_eq!(apply(&router, &p, &next).await, 409);
    p["start"] = json!("13:00");
    assert!(preview(&router, &p).await["slots"][B].is_null());
    assert_eq!(state.load_plan(A).unwrap(), source);
    let one = state.load_plan(B).unwrap();
    let two = state.load_plan(C).unwrap();
    let b = &one.revisions[0].blocks[0];
    assert_ne!(b.id, two.revisions[1].blocks[1].id);
    assert!(b.actual_duration.is_none() && b.artifacts.is_empty());
    assert!(!b.metadata.contains_key("outcome_completed"));
    assert_eq!(b.metadata["repeat_source_date"], A);
    for invalid in [
        json!([B, B]),
        json!([]),
        json!([A]),
        json!(["2000-01-01"]),
        json!(["2099-02-29"]),
    ] {
        p["dates"] = invalid;
        assert_eq!(
            request(
                &router,
                "POST",
                "/plan/schedule",
                Some(json!({"mode":"preview","proposal":p}))
            )
            .await
            .0,
            400
        );
    }
}

#[tokio::test]
async fn repeating_again_names_the_existing_copies_and_adds_only_new_days() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let block = seed(&router, A, false).await;
    let mut p = json!({"kind":"repeat","source":A,"dates":[B],"start":"09:00","block":block});
    let first = preview(&router, &p).await;
    assert_eq!(first["repeated"], json!({}));
    assert_eq!(apply(&router, &p, &first).await, 200);
    let copy = state.load_plan(B).unwrap();
    p["start"] = json!("11:00");
    let again = preview(&router, &p).await;
    assert_eq!(again["repeated"], json!({ B: "09:00" }));
    assert!(again["slots"][B].is_null());
    assert_eq!(apply(&router, &p, &again).await, 409);
    p["dates"] = json!([B, C]);
    let more = preview(&router, &p).await;
    assert_eq!(more["slots"], json!({ B: null, C: "11:00" }));
    assert_eq!(apply(&router, &p, &more).await, 200);
    assert_eq!(state.load_plan(B).unwrap(), copy);
    assert_eq!(state.load_plan(C).unwrap().revisions[0].blocks.len(), 1);
}

#[tokio::test]
async fn failure_inside_the_second_append_rolls_back_the_source_and_undo_log() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let block = seed(&router, A, false).await;
    let mut target = state.load_plan(B).unwrap();
    // Imported revision names may conflict with the next generated ID.
    target.revisions[0].id = "B".into();
    state.save_plan(&target).unwrap();
    let before = state.planning_store().unwrap().load_day(A).unwrap();
    let p = json!({"kind":"move","source":A,"dates":[B],"start":"09:00","block":block});
    let plan = preview(&router, &p).await;
    assert_eq!(apply(&router, &p, &plan).await, 400);
    assert_eq!(state.planning_store().unwrap().load_day(A).unwrap(), before);
    assert_eq!(state.load_plan(B).unwrap(), target);
}
