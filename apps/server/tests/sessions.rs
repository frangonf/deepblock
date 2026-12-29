mod common;
use axum::Router;
use common::request;
use deepblock_server::{
    app,
    models::{Backlog, BacklogStatus, BlockType, TaskDetails},
    state::AppState,
};
use serde_json::{Value, json};

const A: &str = "2099-03-26";
const B: &str = "2099-03-27";
const C: &str = "2099-03-28";

fn setup() -> (tempfile::TempDir, AppState, Router, Value) {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let task = Backlog {
        id: "writing".into(),
        label: "Draft".into(),
        status: BacklogStatus::InProgress,
        details: Some(TaskDetails {
            estimate: Some(90),
            ..Default::default()
        }),
    };
    state.save_backlog(std::slice::from_ref(&task)).unwrap();
    let proposal = json!({
        "first":A,"last":C,"task":task,"submission_id":"my-review",
        "sessions":[{"date":A,"start":"09:00","duration":30},{"date":C,"start":"14:00","duration":60}]
    });
    let router = app(state.clone());
    (dir, state, router, proposal)
}

async fn preview(router: &Router, proposal: &Value, status: u16) -> Value {
    let (actual, body) = request(
        router,
        "POST",
        "/plan/sessions",
        Some(json!({"mode":"preview","proposal":proposal})),
    )
    .await;
    assert_eq!(actual, status, "{body}");
    body
}

async fn commit(router: &Router, proposal: &Value, reviewed: &Value) -> u16 {
    let (status, body) = request(
        router,
        "POST",
        "/plan/sessions",
        Some(json!({"mode":"commit","proposal":proposal,"fingerprint":reviewed["fingerprint"]})),
    )
    .await;
    if status.is_success() {
        assert_eq!(&body, reviewed);
    }
    status.as_u16()
}

async fn seed(router: &Router, day: &str, start: &str, fixed: bool) {
    let (status, body) = request(
        router,
        "POST",
        &format!("/plan/replan?date={day}"),
        Some(
            json!({"operations":[{"op":"create","label":"Call","start":start,"duration":30,
                                   "metadata":{"fixed_time":fixed}}]}),
        ),
    )
    .await;
    assert_eq!(status, 200, "{body}");
}

#[tokio::test]
async fn read_only_preview_and_one_atomic_save_keep_existing_blocks_history_and_links() {
    let (_dir, state, router, mut proposal) = setup();
    let store = state.planning_store().unwrap();
    let project = uuid::Uuid::new_v4().to_string();
    store
        .save_resource(
            "context",
            &json!({"schema_version":1,"goals":[],
        "projects":[{"id":project,"name":"Work","ownership":"personal"}]}),
        )
        .unwrap();
    proposal["task"]["details"]["project_id"] = json!(project);
    let task: Backlog = serde_json::from_value(proposal["task"].clone()).unwrap();
    state.save_backlog(&[task]).unwrap();
    state
        .settings
        .write()
        .await
        .client
        .blocks
        .default_block_type = BlockType::Focus;
    seed(&router, A, "08:30", true).await;
    let before = store.export(&state.paths).unwrap();
    let reviewed = preview(&router, &proposal, 200).await;
    assert_eq!(reviewed["block_ids"].as_object().unwrap().len(), 2);
    assert_ne!(reviewed["block_ids"][A], reviewed["block_ids"][C]);
    assert_eq!(preview(&router, &proposal, 200).await, reviewed);
    assert_eq!(store.export(&state.paths).unwrap(), before);

    assert_eq!(commit(&router, &proposal, &reviewed).await, 200);
    let saved = store.export(&state.paths).unwrap();
    assert_eq!(saved.resources, before.resources);
    assert_eq!(saved.intents.len(), before.intents.len() + 2);
    assert!(!saved.days.contains_key(B));
    let revisions = &saved.days[A].plan.revisions;
    assert_eq!(revisions.len(), 2);
    assert_eq!(revisions[0], before.days[A].plan.revisions[0]);
    assert_eq!(revisions[1].blocks[0], revisions[0].blocks[0]);
    assert_eq!(saved.days[C].plan.revisions.len(), 1);
    let calendar = serde_json::to_value(store.calendar(A, C).unwrap()).unwrap();
    for (date, start, duration) in [(A, "09:00", 30), (C, "14:00", 60)] {
        let session = saved.days[date]
            .plan
            .active_revision()
            .unwrap()
            .blocks
            .last()
            .unwrap();
        assert_eq!(session.id, reviewed["block_ids"][date]);
        assert_eq!(session.label, "Draft");
        assert_eq!(session.start, start);
        assert_eq!(session.duration, duration);
        assert_eq!(session.block_type, BlockType::Focus);
        assert_eq!(session.metadata["backlog_task_id"], "writing");
        assert_eq!(session.metadata["project_id"], project);
        assert_eq!(
            calendar[date].as_array().unwrap().last().unwrap()["task_id"],
            "writing"
        );
    }
    // A client that lost the reply can find both reserved IDs, even if it retries.
    assert_eq!(commit(&router, &proposal, &reviewed).await, 409);
    preview(&router, &proposal, 409).await;
    assert_eq!(store.export(&state.paths).unwrap(), saved);
}

#[tokio::test]
async fn session_attribution_is_bound_to_review_and_recorded_per_selected_day() {
    let (_dir, state, router, mut proposal) = setup();
    proposal["agent"] = json!("bad label");
    preview(&router, &proposal, 400).await;
    proposal["agent"] = json!("weekly-assistant");
    let review = preview(&router, &proposal, 200).await;
    let mut changed = proposal.clone();
    changed["agent"] = json!("another");
    assert_eq!(commit(&router, &changed, &review).await, 409);
    assert!(state.load_plan(A).unwrap().change_log.is_empty());
    assert_eq!(commit(&router, &proposal, &review).await, 200);
    for day in [A, C] {
        let saved = state.load_plan(day).unwrap();
        assert_eq!(saved.revisions.len(), 1);
        assert_eq!(saved.change_log.len(), 1);
        let entry = &saved.change_log[0];
        assert_eq!(entry.block_id, review["block_ids"][day]);
        assert_eq!(entry.details["agent"], "weekly-assistant");
        assert_eq!(entry.details["session_submission_id"], "my-review");
        assert!(!entry.details.contains_key("submission_id"));
    }
    assert!(state.load_plan(B).unwrap().change_log.is_empty());
}

#[tokio::test]
async fn independent_reviews_of_the_same_sessions_have_distinct_ids_and_only_one_wins() {
    let (_dir, state, router, proposal) = setup();
    let mut other = proposal.clone();
    other["submission_id"] = json!("another-review");
    let mine = preview(&router, &proposal, 200).await;
    let theirs = preview(&router, &other, 200).await;
    assert_ne!(mine["block_ids"][A], theirs["block_ids"][A]);
    let replies = tokio::join!(
        commit(&router, &proposal, &mine),
        commit(&router, &other, &theirs)
    );
    let winner = match replies {
        (200, 409) => mine,
        (409, 200) => theirs,
        pair => panic!("unexpected results: {pair:?}"),
    };
    for day in [A, C] {
        let plan = state.load_plan(day).unwrap();
        assert_eq!(plan.revisions.len(), 1);
        assert_eq!(plan.revisions[0].blocks.len(), 1);
        assert_eq!(plan.revisions[0].blocks[0].id, winner["block_ids"][day]);
    }
}

#[tokio::test]
async fn stale_task_selection_settings_or_any_day_in_the_window_require_review() {
    let (_dir, state, router, proposal) = setup();
    let reviewed = preview(&router, &proposal, 200).await;
    let mut changed = proposal.clone();
    changed["sessions"][0]["start"] = json!("12:00");
    assert_eq!(commit(&router, &changed, &reviewed).await, 409);
    changed = proposal.clone();
    changed["sessions"].as_array_mut().unwrap().pop();
    assert_eq!(commit(&router, &changed, &reviewed).await, 409);
    state
        .settings
        .write()
        .await
        .client
        .blocks
        .default_block_type = BlockType::Focus;
    assert_eq!(commit(&router, &proposal, &reviewed).await, 409);
    let store = state.planning_store().unwrap();
    for day in [B, C] {
        let reviewed = preview(&router, &proposal, 200).await;
        seed(&router, day, "17:00", false).await;
        let before = store.export(&state.paths).unwrap();
        assert_eq!(commit(&router, &proposal, &reviewed).await, 409);
        assert_eq!(store.export(&state.paths).unwrap(), before);
    }
    let reviewed = preview(&router, &proposal, 200).await;
    let (status, _) = request(
        &router,
        "PATCH",
        "/backlog/writing",
        Some(json!({
            "status":"inprogress","base":proposal["task"],"details":{"estimate":120}
        })),
    )
    .await;
    assert_eq!(status, 200);
    preview(&router, &proposal, 409).await;
    assert_eq!(commit(&router, &proposal, &reviewed).await, 409);
    assert!(store.load_day(A).unwrap().is_none());
}

#[tokio::test]
async fn task_must_be_estimated_ready_and_still_exist() {
    let (_dir, state, router, mut p) = setup();
    let parent = Backlog {
        id: "research".into(),
        label: "Research".into(),
        status: BacklogStatus::Done,
        ..Default::default()
    };
    p["task"]["details"]["after"] = json!(parent.id);
    let task: Backlog = serde_json::from_value(p["task"].clone()).unwrap();
    state.save_backlog(&[task, parent]).unwrap();
    let reviewed = preview(&router, &p, 200).await;
    request(
        &router,
        "PATCH",
        "/backlog/research",
        Some(json!({"status":"todo"})),
    )
    .await;
    assert_eq!(commit(&router, &p, &reviewed).await, 409);
    state.save_backlog(&[]).unwrap();
    assert_eq!(commit(&router, &p, &reviewed).await, 409);
    for (status, details, expected) in [
        ("todo", json!({}), 400),
        ("done", json!({"estimate":90}), 409),
        ("todo", json!({"estimate":90,"waiting":true}), 409),
    ] {
        p["task"]["status"] = json!(status);
        p["task"]["details"] = details;
        state
            .save_backlog(&[serde_json::from_value(p["task"].clone()).unwrap()])
            .unwrap();
        preview(&router, &p, expected).await;
    }
    assert!(
        state
            .planning_store()
            .unwrap()
            .load_day(A)
            .unwrap()
            .is_none()
    );
}

#[tokio::test]
async fn reject_overlaps_and_invalid_sessions_without_displacing_or_creating_anything() {
    let (_dir, state, router, proposal) = setup();
    seed(&router, C, "14:30", true).await;
    seed(&router, A, "08:45", false).await;
    let store = state.planning_store().unwrap();
    let before = store.export(&state.paths).unwrap();
    for day in [A, C] {
        let mut p = proposal.clone();
        p["sessions"]
            .as_array_mut()
            .unwrap()
            .retain(|s| s["date"] == day);
        preview(&router, &p, 409).await;
    }
    for sessions in [
        json!([]),
        json!([proposal["sessions"][0], proposal["sessions"][0]]),
        json!([{"date":"2099-03-29","start":"09:00","duration":15}]),
        json!([{"date":B,"start":"09:61","duration":15}]),
        json!([{"date":B,"start":"23:30","duration":31}]),
        json!([{"date":B,"start":"10:00","duration":14}]),
        json!([{"date":B,"start":"10:00","duration":481}]),
    ] {
        let mut p = proposal.clone();
        p["sessions"] = sessions;
        preview(&router, &p, 400).await;
    }
    let mut p = proposal.clone();
    p["submission_id"] = json!("");
    preview(&router, &p, 400).await;
    p = proposal.clone();
    p["first"] = json!("2099-01-01");
    preview(&router, &p, 400).await;
    p["first"] = json!("2000-01-01");
    p["last"] = p["first"].clone();
    p["sessions"] = json!([{"date":p["first"],"start":"09:00","duration":30}]);
    preview(&router, &p, 400).await;
    assert_eq!(store.export(&state.paths).unwrap(), before);
}

#[tokio::test]
async fn a_full_month_can_be_reviewed_and_saved_together() {
    let (_dir, state, router, mut proposal) = setup();
    proposal["task"]["details"]["estimate"] = json!(31 * 15);
    let task: Backlog = serde_json::from_value(proposal["task"].clone()).unwrap();
    state.save_backlog(&[task]).unwrap();
    proposal["first"] = json!("2099-03-01");
    proposal["last"] = json!("2099-03-31");
    proposal["sessions"] = (1..=31)
        .map(|d| json!({"date":format!("2099-03-{d:02}"),"start":"23:45","duration":15}))
        .collect();
    let reviewed = preview(&router, &proposal, 200).await;
    assert_eq!(reviewed["block_ids"].as_object().unwrap().len(), 31);
    assert_eq!(commit(&router, &proposal, &reviewed).await, 200);
    let saved = state
        .planning_store()
        .unwrap()
        .export(&state.paths)
        .unwrap();
    assert_eq!(saved.days.len(), 31);
    assert_eq!(saved.intents.len(), 31);
}

#[tokio::test]
async fn failure_during_second_append_rolls_back_first_revision_undo_and_intent() {
    let (_dir, state, router, proposal) = setup();
    // An imported head named B conflicts with the next generated revision.
    let mut target = state.load_plan(C).unwrap();
    target.revisions[0].id = "B".into();
    state.save_plan(&target).unwrap();
    let store = state.planning_store().unwrap();
    let before = store.export(&state.paths).unwrap();
    let reviewed = preview(&router, &proposal, 200).await;
    assert_eq!(commit(&router, &proposal, &reviewed).await, 400);
    assert_eq!(store.export(&state.paths).unwrap(), before);
    assert!(store.calendar(A, C).unwrap().is_empty());
}

#[tokio::test]
async fn recovery_detects_a_new_linked_session_outside_the_window_before_preview_and_commit() {
    let (_dir, state, router, mut proposal) = setup();
    let progress = || request(&router, "GET", "/plan/task-progress?task_id=writing", None);
    proposal["progress_fingerprint"] = progress().await.1["fingerprint"].clone();
    let checked = preview(&router, &proposal, 200).await;
    let (status, _) = request(
        &router,
        "POST",
        "/plan/replan?date=2099-05-01",
        Some(
            json!({"operations":[{"op":"create","label":"Later","start":"09:00","duration":30,
            "metadata":{"backlog_task_id":"writing"}}]}),
        ),
    )
    .await;
    assert_eq!(status, 200);
    let before = state
        .planning_store()
        .unwrap()
        .export(&state.paths)
        .unwrap();
    assert_eq!(commit(&router, &proposal, &checked).await, 409);
    assert_eq!(
        preview(&router, &proposal, 409).await["detail_code"],
        "task_progress_changed"
    );
    assert_eq!(
        state
            .planning_store()
            .unwrap()
            .export(&state.paths)
            .unwrap(),
        before
    );
    proposal["progress_fingerprint"] = progress().await.1["fingerprint"].clone();
    let checked = preview(&router, &proposal, 200).await;
    assert_eq!(commit(&router, &proposal, &checked).await, 200);
}

#[tokio::test]
async fn an_elapsed_start_today_is_refused_with_or_without_a_progress_fingerprint() {
    let (_dir, state, router, mut proposal) = setup();
    let today = deepblock_server::models::today_string();
    let store = state.planning_store().unwrap();
    let fingerprint = store.task_progress("writing").unwrap();
    let fingerprint = serde_json::to_value(fingerprint).unwrap()["fingerprint"].clone();
    let before = store.export(&state.paths).unwrap();
    proposal["first"] = json!(today);
    proposal["last"] = json!(today);
    // Midnight has always passed, whenever the test runs.
    proposal["sessions"] = json!([{"date":today,"start":"00:00","duration":30}]);
    let detail = preview(&router, &proposal, 400).await["detail"].clone();
    assert_eq!(detail, "Choose a future start for each proposed session");
    proposal["progress_fingerprint"] = fingerprint;
    assert_eq!(preview(&router, &proposal, 400).await["detail"], detail);
    assert_eq!(store.export(&state.paths).unwrap(), before);
}
