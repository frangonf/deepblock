use deepblock_server::{app, state::AppState};
use serde_json::{Value, json};
use std::io::Write;
use std::process::{Command, Stdio};

const DATE: &str = "2099-01-19";

async fn serve(router: axum::Router) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    url
}

fn cli(url: &str, args: &[&str], input: &str, success: bool) -> Value {
    let mut child = Command::new(env!("CARGO_BIN_EXE_deepb"))
        .env("NO_PROXY", "127.0.0.1")
        .args(["--server", url, "--json"])
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(input.as_bytes())
        .unwrap();
    let output = child.wait_with_output().unwrap();
    assert_eq!(output.status.success(), success, "{output:?}");
    let (json, empty) = if success {
        (output.stdout, output.stderr)
    } else {
        (output.stderr, output.stdout)
    };
    assert!(empty.is_empty());
    serde_json::from_slice(&json).unwrap_or_else(|_| panic!("{}", String::from_utf8_lossy(&json)))
}

const PREVIEW: &[&str] = &["replan", "--receipt", "--date", DATE];
const APPLY: &[&str] = &["replan", "--receipt", "--apply"];
const BATCH: &str = r#"{"agent":"assistant.demo","operations":[{"op":"create","label":"Read","start":"10:00","duration":30}]}"#;

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn review_submit_and_replay_one_attributed_batch() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let url = serve(app(state.clone())).await;
    let status = cli(&url, &["status"], "", true);
    assert!(
        status["capabilities"]
            .as_array()
            .unwrap()
            .contains(&json!("replan_receipts"))
    );
    let before = state.load_plan(DATE).unwrap();
    let reviewed = cli(&url, PREVIEW, BATCH, true);
    assert_eq!(
        reviewed["request"]["base_revision"],
        json!(before.active_revision())
    );
    assert_eq!(
        reviewed["preview"]["revisions"][0]["blocks"][0]["label"],
        "Read"
    );
    assert_eq!(before, state.load_plan(DATE).unwrap());
    let mut edited = reviewed.clone();
    edited["request"]["operations"][0]["label"] = json!("Changed");
    cli(&url, APPLY, &edited.to_string(), false);
    assert_eq!(before, state.load_plan(DATE).unwrap());
    let payload = reviewed.to_string();
    let first = cli(&url, APPLY, &payload, true);
    assert_eq!(first["replayed"], false);
    let id = reviewed["request"]["submission_id"].as_str().unwrap();
    assert_eq!(first["submission_id"], id);
    let next = cli(&url, APPLY, &payload, true);
    assert_eq!(next["replayed"], true);
    assert_eq!(next["plan"], first["plan"]);
    assert_eq!(state.load_history(DATE).unwrap().undo.len(), 1);
    let audit = cli(
        &url,
        &[
            "audit",
            "--date",
            DATE,
            "--agent",
            "assistant.demo",
            "--submission-id",
            id,
        ],
        "",
        true,
    );
    assert_eq!(audit["entries"].as_array().unwrap().len(), 1);
    assert_eq!(audit["entries"][0]["details"]["agent"], "assistant.demo");
    let other = cli(
        &url,
        &["audit", "--date", DATE, "--agent", "other"],
        "",
        true,
    );
    assert_eq!(other["entries"], json!([]));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn refuses_a_different_dataset_and_reports_an_intervening_edit() {
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    let url = serve(app(AppState::for_test(a.path()))).await;
    let other = serve(app(AppState::for_test(b.path()))).await;
    let payload = cli(&url, PREVIEW, BATCH, true).to_string();
    let error = cli(&other, APPLY, &payload, false);
    assert_eq!(error["error"]["detail_code"], "dataset_changed");
    cli(
        &url,
        &[
            "add",
            "Peer",
            "--start",
            "11:00",
            "--duration",
            "30",
            "--date",
            DATE,
        ],
        "",
        true,
    );
    let error = cli(&url, APPLY, &payload, false);
    assert_eq!(error["error"]["status"], 409);
    assert_eq!(error["error"]["code"], "conflict");
    assert_eq!(error["error"]["detail_code"], "draft_conflict");
    let plan = cli(&url, &["list", "--date", DATE], "", true);
    assert_eq!(plan["revisions"].as_array().unwrap().len(), 1);
    assert_eq!(plan["revisions"][0]["blocks"][0]["label"], "Peer");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn diagnoses_bad_arguments_json_and_an_old_backend() {
    let legacy = axum::Router::new().route(
        "/storage/status",
        axum::routing::get(|| async { axum::Json(json!({"generation":"legacy"})) }),
    );
    let url = serve(legacy).await;
    assert_eq!(
        cli(&url, &["replan", "--typo"], "", false)["error"]["code"],
        "invalid_arguments"
    );
    assert_eq!(
        cli(&url, PREVIEW, "{", false)["error"]["code"],
        "invalid_json"
    );
    let err = cli(&url, PREVIEW, BATCH, false);
    assert!(
        err["error"]["detail"]
            .as_str()
            .unwrap()
            .contains("replan_receipts")
    );
    for (status, cause) in [
        (json!({"status":"ok"}), "missing field `generation`"),
        (
            json!({"generation":5}),
            "invalid type: integer `5`, expected a string",
        ),
    ] {
        let unusable = axum::Router::new().route(
            "/storage/status",
            axum::routing::get(|| async { axum::Json(status) }),
        );
        let err = cli(&serve(unusable).await, &["list"], "", false);
        assert_eq!(err["error"]["code"], "command_failed");
        assert_eq!(
            err["error"]["detail"],
            format!("Backend does not expose dataset generation; update the backend ({cause})")
        );
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn cli_can_find_a_session_commit_after_losing_the_reply() {
    let dir = tempfile::tempdir().unwrap();
    let url = serve(app(AppState::for_test(dir.path()))).await;
    let tasks = cli(&url, &["backlog", "add", "Write"], "", true);
    let edit = json!({"base":tasks[0],"details":{"estimate":60}});
    let tasks = cli(&url, &["backlog", "details"], &edit.to_string(), true);
    let proposal = json!({"submission_id":"review","agent":"writer","first":DATE,"last":DATE,
        "task":tasks[0],"sessions":[{"date":DATE,"start":"09:00","duration":60}]});
    let review = cli(&url, &["sessions"], &proposal.to_string(), true);
    cli(&url, &["sessions", "--apply"], &review.to_string(), true);
    let list = cli(
        &url,
        &["transactions", "list", "--submission-id", "review"],
        "",
        true,
    );
    let id = review["fingerprint"].as_str().unwrap();
    assert_eq!(list[0]["id"], id);
    assert_eq!(list[0]["agent"], "writer");
    let receipt = cli(&url, &["transactions", "show", id], "", true);
    assert_eq!(
        receipt["changes"][0]["added"][0]["id"],
        review["block_ids"][DATE]
    );
    assert_eq!(
        cli(
            &url,
            &["transactions", "list", "--submission-id", "other"],
            "",
            true
        ),
        json!([])
    );
    let preview = cli(&url, &["transactions", "undo", id, "--preview"], "", true);
    assert_eq!(preview["changes"][0]["removed"][0]["label"], "Write");
    let undo = cli(
        &url,
        &["transactions", "undo", id, "--apply"],
        &preview.to_string(),
        true,
    );
    assert_eq!(undo["fingerprint"], preview["fingerprint"]);
    assert_eq!(
        cli(&url, &["transactions", "show", id], "", true)["reversed_by"],
        preview["fingerprint"]
    );
}
