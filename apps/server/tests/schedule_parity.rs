mod common;
use axum::http::StatusCode;
use common::request;
use deepblock_server::{app, state::AppState};
use serde::Deserialize;
use serde_json::{Value, json};
use tempfile::tempdir;

#[derive(Debug, Deserialize, PartialEq)]
struct Row {
    label: String,
    start: String,
    duration: u16,
    status: String,
}
#[derive(Deserialize)]
struct Change {
    label: String,
    start: String,
    duration: u16,
}
#[derive(Deserialize)]
struct Scenario {
    name: String,
    initial: Vec<Row>,
    changes: Vec<Change>,
    expected: Option<Vec<Row>>,
}

#[tokio::test]
async fn stored_schedules_match_the_shared_preview_cases() {
    let scenarios: Vec<Scenario> = serde_json::from_str(include_str!(
        "../../desktop/ui/src/components/planner/schedule-cases.json"
    ))
    .unwrap();
    assert!(!scenarios.is_empty());
    for scenario in scenarios {
        let dir = tempdir().unwrap();
        let state = AppState::for_test(dir.path());
        let api = app(state.clone());
        let creates:Vec<_>=scenario.initial.iter().map(|b|json!({"op":"create","label":b.label,"start":b.start,"duration":b.duration,"status":b.status,"type":"focus"})).collect();
        let save = "/plan/replan?date=2060-01-01";
        let (status, initial) =
            request(&api, "POST", save, Some(json!({"operations":creates}))).await;
        assert_eq!(status, StatusCode::OK, "{}", scenario.name);
        let base = &initial["revisions"][0];
        let history = state.load_history("2060-01-01").unwrap();
        let updates:Vec<_>=scenario.changes.iter().map(|edit|{
      let target=base["blocks"].as_array().unwrap().iter().find(|row|row["label"]==edit.label).unwrap();
      json!({"op":"update","block_id":target["id"],"start":edit.start,"duration":edit.duration})
   }).collect();
        let (status, result) = request(
            &api,
            "POST",
            save,
            Some(json!({"base_revision":base,"operations":updates})),
        )
        .await;
        let persisted: Value =
            serde_json::to_value(state.load_plan("2060-01-01").unwrap()).unwrap();
        if let Some(expected) = scenario.expected {
            assert_eq!(status, StatusCode::OK, "{}", scenario.name);
            assert_eq!(result, persisted);
            assert_eq!(&persisted["revisions"][0], base);
            assert_eq!(persisted["revisions"].as_array().unwrap().len(), 2);
            let rows: Vec<Row> =
                serde_json::from_value(persisted["revisions"][1]["blocks"].clone()).unwrap();
            assert_eq!(rows, expected, "{}", scenario.name);
        } else {
            assert_eq!(status, StatusCode::BAD_REQUEST, "{}", scenario.name);
            assert_eq!(initial, persisted);
            assert_eq!(state.load_history("2060-01-01").unwrap(), history);
        }
    }
}
