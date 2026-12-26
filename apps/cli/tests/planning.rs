use std::{
    io::Write,
    process::{Command, Output, Stdio},
};

use deepblock_server::{app, state::AppState};
use serde_json::{Value, json};

const A: &str = "2099-03-26";
const B: &str = "2099-03-27";
const C: &str = "2099-03-28";

struct Cli {
    endpoint: String,
    _dir: tempfile::TempDir,
}

impl Cli {
    async fn start() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let state = AppState::for_test(dir.path());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app(state)).await.unwrap() });
        Self {
            endpoint,
            _dir: dir,
        }
    }

    fn run(&self, args: &[&str], body: &Value) -> Output {
        let mut child = Command::new(env!("CARGO_BIN_EXE_deepb"))
            .args(["--server", &self.endpoint, "--json"])
            .args(args)
            .env("DEEPBLOCK_LANGUAGE", "en")
            .env("NO_PROXY", "127.0.0.1")
            .env("no_proxy", "127.0.0.1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        if !body.is_null() {
            child
                .stdin
                .take()
                .unwrap()
                .write_all(body.to_string().as_bytes())
                .unwrap();
        }
        child.wait_with_output().unwrap()
    }

    fn json(&self, args: &[&str], body: &Value) -> Value {
        let output = self.run(args, body);
        assert!(
            output.status.success(),
            "{args:?} {}",
            String::from_utf8_lossy(&output.stderr)
        );
        serde_json::from_slice(&output.stdout).unwrap()
    }

    fn get(&self, args: &[&str]) -> Value {
        self.json(args, &Value::Null)
    }

    fn reject(&self, args: &[&str], body: &Value) {
        let output = self.run(args, body);
        assert!(!output.status.success(), "unexpected success for {args:?}");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn catalog_and_task_edits_preserve_unrelated_fields_and_reject_stale_bases() {
    let c = Cli::start().await;
    let base = c.get(&["catalog"]);
    let project = "efd93c68-4f6e-4961-8c4c-b25380f3a156";
    let catalog = json!({"schema_version":1,
        "projects":[{"id":project,"name":"Research","ownership":"personal"}],
        "goals":[{"id":"088bab7e-626f-432b-879b-e274b66f2611","label":"Publish"}]});
    let edit = json!({"base":base,"catalog":catalog});
    let save = &["catalog", "--apply"];
    assert_eq!(c.json(save, &edit), catalog);
    c.reject(save, &edit);
    c.reject(save, &json!({"base":catalog,"catalog":base}));
    assert_eq!(c.get(&["catalog"]), catalog);

    c.get(&["backlog", "add", "Read"]);
    let tasks = c.get(&["backlog", "add", "Write"]);
    let patch = &["backlog", "details"];
    let details = json!({"base":tasks[1],"details":{
        "estimate":90,"project_id":project,"after":tasks[0]["id"],
        "steps":[{"label":"Draft","done":true}]
    }});
    let edited = c.json(patch, &details);
    c.reject(patch, &details);
    c.reject(
        patch,
        &json!({"base":tasks[0],"details":{"after":tasks[1]["id"]}}),
    );
    c.reject(patch, &json!({"base":edited[1],"details":{"estiamte":30}}));
    c.reject(
        patch,
        &json!({"base":edited[1],"details":{"project_id":"unknown"}}),
    );
    assert_eq!(c.get(&["backlog", "list"]), edited);
    let next = c.json(
        patch,
        &json!({"base":edited[1],"details":{"after":null,"priority":3}}),
    );
    let mut expected = edited;
    expected[1]["details"]["after"] = Value::Null;
    expected[1]["details"]["priority"] = json!(3);
    assert_eq!(next, expected);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn capacity_clips_overlaps_and_includes_empty_days() {
    let c = Cli::start().await;
    c.json(
        &["replan", "--date", A, "--apply"],
        &json!({"operations":[
            {"op":"create","label":"First","start":"08:45","duration":30},
            {"op":"create","label":"Overlap","start":"09:10","duration":20},
            {"op":"create","label":"Cancelled","start":"09:45","duration":30,"status":"cancelled"},
            {"op":"create","label":"Meeting","start":"10:30","duration":45},
            {"op":"create","label":"Later","start":"15:30","duration":45}
        ]}),
    );
    let result = c.get(&["capacity", "--date", A, "--through", B, "--until", "11:00"]);
    assert_eq!(
        result["days"],
        json!([
            {"date":A, "minutes":60, "gaps":[{"start":"09:30","duration":60}]},
            {"date":B, "minutes":120,"gaps":[{"start":"09:00","duration":120}]}
        ])
    );
    assert_eq!(
        c.get(&[
            "capacity", "--date", B, "--from", "23:00", "--until", "24:00"
        ])["days"][0]["minutes"],
        60
    );
    for args in [
        ["capacity", "--date", A, "--through", "2099-04-26"],
        ["capacity", "--date", A, "--from", "17:00"],
        ["capacity", "--date", A, "--until", "24:01"],
    ] {
        c.reject(&args, &Value::Null);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn sessions_commit_only_the_reviewed_dates_and_generation() {
    let c = Cli::start().await;
    let tasks = c.get(&["backlog", "add", "Write"]);
    let tasks = c.json(
        &["backlog", "details"],
        &json!({"base":tasks[0],"details":{"estimate":90}}),
    );
    let proposal = json!({
        "first":A,"last":C,"task":tasks[0],"submission_id":"my-review","agent":"team.cli",
        "sessions":[{"date":A,"start":"09:00","duration":30},{"date":C,"start":"14:00","duration":60}]
    });
    let apply = &["sessions", "--apply"];
    let preview = c.json(&["sessions"], &proposal);
    assert_eq!(preview["proposal"], proposal);
    c.reject(apply, &proposal);
    let mut changed = preview.clone();
    changed["generation"] = json!("another-dataset");
    c.reject(apply, &changed);
    changed = preview.clone();
    changed["proposal"]["sessions"][1]["start"] = json!("13:00");
    c.reject(apply, &changed);
    // An unselected day still contributes to the task's remaining estimate.
    c.get(&[
        "add",
        "Meeting",
        "--date",
        B,
        "--start",
        "10:00",
        "--duration",
        "30",
    ]);
    c.reject(apply, &preview);
    for day in [A, C] {
        assert_eq!(
            c.get(&["list", "--date", day])["revisions"][0]["blocks"],
            json!([])
        );
    }
    let fresh = c.json(&["sessions"], &proposal);
    let result = c.json(apply, &fresh);
    assert_eq!(result["block_ids"], fresh["block_ids"]);
    c.reject(apply, &fresh);
    for day in [A, C] {
        let saved = c.get(&["list", "--date", day]);
        assert_eq!(saved["revisions"].as_array().unwrap().len(), 1);
        let block = &saved["revisions"][0]["blocks"][0];
        assert_eq!(block["id"], result["block_ids"][day]);
        assert_eq!(block["metadata"]["backlog_task_id"], tasks[0]["id"]);
        let audit = c.get(&[
            "audit",
            "--date",
            day,
            "--agent",
            "team.cli",
            "--submission-id",
            "my-review",
        ]);
        assert_eq!(audit["entries"][0]["block_id"], block["id"]);
    }
    let available = c.get(&["capacity", "--date", A, "--through", C, "--from", "10:00"]);
    assert_eq!(
        available["scheduled_by_task"][tasks[0]["id"].as_str().unwrap()],
        90
    );
}

#[test]
fn spanish_help_explains_json_planning_commands() {
    for (command, phrase) in [
        ("catalog", "Consulta proyectos"),
        ("sessions", "Previsualiza sesiones"),
        ("capacity", "Consulta el tiempo libre"),
        ("backlog", "Actualiza detalles"),
    ] {
        let out = Command::new(env!("CARGO_BIN_EXE_deepb"))
            .env("DEEPBLOCK_LANGUAGE", "es")
            .args([command, "--help"])
            .output()
            .unwrap();
        assert!(out.status.success());
        let help = String::from_utf8(out.stdout).unwrap();
        assert!(help.contains(phrase), "{help}");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn proposals_deliver_to_an_inbox_without_editing_a_plan() {
    let c = Cli::start().await;
    let task = c.get(&["backlog", "add", "Read"]);
    let tasks = c.json(
        &["backlog", "details"],
        &json!({"base":task[0],"details":{"estimate":90}}),
    );
    let before = c.get(&["list", "--date", A]);
    let proposal = json!({"first":A,"last":B,"task":tasks[0],"agent":"cli-test",
        "submission_id":"agent-1","sessions":[{"date":A,"start":"14:00","duration":45}]});
    let sent = c.json(&["proposals", "submit"], &proposal);
    assert_eq!(sent["status"], "pending");
    assert_eq!(sent["proposal"], proposal);
    assert_eq!(c.json(&["proposals", "submit"], &proposal), sent);
    assert_eq!(c.get(&["proposals", "list"]), json!([sent]));
    assert_eq!(
        c.get(&["proposals", "show", sent["id"].as_str().unwrap()]),
        sent
    );
    assert_eq!(c.get(&["list", "--date", A]), before);
    c.reject(&["proposals", "submit", "--apply"], &proposal);
}
