mod common;

use axum::http::StatusCode;
use common::request;
use deepblock_server::{app, state::AppState};
use proptest::prelude::*;
use serde_json::{Value, json};
use tempfile::tempdir;

const DATE: &str = "2061-05-01";
const SAVE: &str = "/plan/replan?date=2061-05-01";
const RESTORE: &str = "/plan/restore-revision?date=2061-05-01";

// The model keeps only immutable JSON snapshots and an independent list of
// intended start times. The application must preserve every earlier snapshot.
async fn exercise(commands: Vec<u8>) {
    let dir = tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let api = app(state.clone());
    let (status, initial) = request(
        &api,
        "POST",
        SAVE,
        Some(json!({"operations":[
          {"op":"create","label":"Read","start":"08:00","duration":30}
        ]})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let mut saved = vec![initial["revisions"][0].clone()];
    let mut starts = vec!["08:00".to_string()];
    let id = saved[0]["blocks"][0]["id"].clone();
    for (i, step) in commands.into_iter().enumerate() {
        let head = saved.last().unwrap();
        let before = state.load_plan(DATE).unwrap();
        let history = state.load_history(DATE).unwrap();
        let next_time = format!("{:02}:00", 9 + i);
        let operation = json!({"op":"update","block_id":id,"start":next_time});
        let (version, expected) = match step {
            0 => {
                let mut stale = head.clone();
                stale["blocks"][0]["label"] = json!("Outdated");
                let (status, _) = request(
                    &api,
                    "POST",
                    SAVE,
                    Some(json!({"base_revision":stale,"operations":[operation]})),
                )
                .await;
                assert_eq!(status, StatusCode::CONFLICT);
                assert_eq!(state.load_plan(DATE).unwrap(), before);
                assert_eq!(state.load_history(DATE).unwrap(), history);
                continue;
            }
            1 if saved.len() > 1 => {
                let source = (0..saved.len() - 1)
                    .rev()
                    .find(|&index| starts[index] != *starts.last().unwrap())
                    .unwrap();
                let mut body =
                    json!({"mode":"preview","source_revision":saved[source],"base_revision":head});
                let (status, preview) = request(&api, "POST", RESTORE, Some(body.clone())).await;
                assert_eq!(status, StatusCode::OK);
                assert_eq!(state.load_plan(DATE).unwrap(), before);
                assert_eq!(state.load_history(DATE).unwrap(), history);
                body["mode"] = json!("commit");
                let (status, restored) = request(&api, "POST", RESTORE, Some(body)).await;
                assert_eq!(status, StatusCode::OK);
                assert_eq!(preview["blocks"], restored["blocks"]);
                (restored, starts[source].clone())
            }
            _ => {
                let (status, plan) = request(
                    &api,
                    "POST",
                    SAVE,
                    Some(json!({"base_revision":head,"operations":[operation]})),
                )
                .await;
                assert_eq!(status, StatusCode::OK);
                (plan["revisions"][saved.len()].clone(), next_time)
            }
        };
        assert_eq!(
            version["id"],
            char::from(b'A' + saved.len() as u8).to_string()
        );
        assert_eq!(version["blocks"][0]["id"], id);
        assert_eq!(version["blocks"][0]["start"], expected);
        starts.push(expected);
        saved.push(version);
        let persisted = serde_json::to_value(state.load_plan(DATE).unwrap()).unwrap();
        assert_eq!(persisted["revisions"], Value::Array(saved.clone()));
    }
}

proptest! {
 #![proptest_config(ProptestConfig { cases:16, max_shrink_iters:128, ..ProptestConfig::default() })]
 #[test]
 fn property_saved_history_survives_replanning_restore_and_stale_clients(commands in prop::collection::vec(0u8..4,4..12)){
   tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(exercise(commands));
 }
}
