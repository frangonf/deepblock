use deepblock_server::{app, state::AppState};
use serde_json::{Value, json};
use std::{
    io::Write,
    process::{Command, Stdio},
};

const DATE: &str = "2099-03-15";

async fn backend(state: AppState) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app(state)).await.unwrap() });
    url
}

fn cli(url: &str) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_deepb"));
    command
        .env("DEEPBLOCK_LANGUAGE", "en")
        .env("NO_PROXY", "127.0.0.1")
        .env("no_proxy", "127.0.0.1")
        .args(["--server", url]);
    command
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn real_cli_previews_a_dated_batch_and_applies_once() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let url = backend(state.clone()).await;
    let run = |args: &[&str]| {
        let output = cli(&url).arg("--json").args(args).output().unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        serde_json::from_slice::<Value>(&output.stdout).unwrap()
    };
    let original = run(&[
        "add",
        "First",
        "--date",
        DATE,
        "--type",
        "focus",
        "--start",
        "09:00",
        "--duration",
        "30",
    ]);
    let head = original["revisions"]
        .as_array()
        .unwrap()
        .last()
        .unwrap()
        .clone();
    let batch = json!({"base_revision":head,"operations":[
        {"op":"create","block_id":"draft","label":"Later","start":"09:30","duration":30},
        {"op":"update","block_id":"draft","label":"Edited"},
        {"op":"update","block_id":head["blocks"][0]["id"],"duration":45}
    ]});
    let submit = |apply: bool| {
        let mut command = cli(&url);
        command.args(["--json", "replan", "--date", DATE]);
        if apply {
            command.arg("--apply");
        }
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(batch.to_string().as_bytes())
            .unwrap();
        child.wait_with_output().unwrap()
    };
    let preview = submit(false);
    assert!(
        preview.status.success(),
        "{}",
        String::from_utf8_lossy(&preview.stderr)
    );
    let expected: Value = serde_json::from_slice(&preview.stdout).unwrap();
    assert_eq!(run(&["list", "--date", DATE]), original);
    let response = submit(true);
    assert!(
        response.status.success(),
        "{}",
        String::from_utf8_lossy(&response.stderr)
    );
    let saved: Value = serde_json::from_slice(&response.stdout).unwrap();
    let count = original["revisions"].as_array().unwrap().len();
    assert_eq!(saved["revisions"].as_array().unwrap().len(), count + 1);
    let next = &saved["revisions"][count];
    assert_eq!(next["blocks"][1]["start"], "09:45");
    assert_eq!(next["blocks"][1]["label"], "Edited");
    for i in [0, 1] {
        for field in ["start", "label", "duration", "type"] {
            assert_eq!(
                next["blocks"][i][field],
                expected["revisions"][count]["blocks"][i][field]
            );
        }
    }
    assert!(!submit(true).status.success());
    assert_eq!(run(&["list", "--date", DATE]), saved);
    let source = original["revisions"][count - 1]["id"].as_str().unwrap();
    assert_eq!(
        run(&["compare", "--base", source, "--date", DATE])["compare_revision"],
        next["id"]
    );
    assert_eq!(run(&["review", "--date", DATE])["date"], DATE);
    let partial = run(&[
        "restore-revision",
        source,
        "--date",
        DATE,
        "--block",
        head["blocks"][0]["id"].as_str().unwrap(),
    ]);
    assert_eq!(partial["blocks"][0]["duration"], 30);
    assert_eq!(partial["blocks"][1], next["blocks"][1]);
    let restored = run(&["restore-revision", source, "--date", DATE]);
    assert_eq!(run(&["list", "--date", DATE]), saved);
    let committed = run(&["restore-revision", source, "--date", DATE, "--apply"]);
    assert_eq!(committed["blocks"], restored["blocks"]);
    assert_eq!(
        run(&["list", "--date", DATE])["revisions"]
            .as_array()
            .unwrap()
            .len(),
        count + 2
    );
    assert!(
        !cli(&url)
            .args(["delete", "placeholder", "--date", "2000-01-01"])
            .output()
            .unwrap()
            .status
            .success()
    );
    assert_eq!(
        state.load_today_plan().unwrap().revisions[0].blocks.len(),
        0
    );
}

#[cfg(unix)]
mod terminal {
    use super::*;
    use nix::{
        pty::{Winsize, openpty},
        sys::termios::tcgetattr,
    };
    use std::{
        fs::File,
        io::Read,
        process::Child,
        sync::mpsc,
        time::{Duration, Instant},
    };

    struct Session(Child);
    impl Drop for Session {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn save_then_preserve_a_stale_draft_and_restore_terminal_modes() {
        let dir = tempfile::tempdir().unwrap();
        let state = AppState::for_test(dir.path());
        let url = backend(state.clone()).await;
        let size = Winsize {
            ws_row: 24,
            ws_col: 80,
            ws_xpixel: 0,
            ws_ypixel: 0,
        };
        let pty = openpty(Some(&size), None).unwrap();
        let mut keys = File::from(pty.master);
        let slave = File::from(pty.slave);
        let original = tcgetattr(&slave).unwrap().local_flags;
        let mut session = Session(
            cli(&url)
                .args(["tui", "--date", DATE])
                .env("XDG_STATE_HOME", dir.path().join("cli-state"))
                .env("TERM", "xterm-256color")
                .stdin(slave.try_clone().unwrap())
                .stdout(slave.try_clone().unwrap())
                .stderr(slave.try_clone().unwrap())
                .spawn()
                .unwrap(),
        );
        let (send, recv) = mpsc::channel();
        let mut output = keys.try_clone().unwrap();
        std::thread::spawn(move || {
            let mut buf = [0; 4096];
            while let Ok(n) = output.read(&mut buf) {
                if n == 0 || send.send(buf[..n].to_vec()).is_err() {
                    break;
                }
            }
        });
        let until = |word: &str| {
            let mut bytes = Vec::new();
            let deadline = Instant::now() + Duration::from_secs(12);
            while !String::from_utf8_lossy(&bytes).contains(word) {
                let chunk = recv
                    .recv_timeout(deadline.saturating_duration_since(Instant::now()))
                    .unwrap_or_else(|_| {
                        panic!("missing {word:?} in {:?}", String::from_utf8_lossy(&bytes))
                    });
                bytes.extend(chunk);
            }
        };
        until("select");
        keys.write_all(b"aWrite\r").unwrap();
        until("UNSAVED");
        keys.write_all(b"s").unwrap();
        // Ratatui sends only changed cells. The middle of "Revision" overlaps "Saving".
        until("saved");
        let mut saved = state.load_plan(DATE).unwrap();
        assert_eq!(saved.revisions.len(), 1);
        assert_eq!(saved.revisions[0].blocks[0].label, "Write");
        keys.write_all(b"J").unwrap();
        until("UNSAVED");
        saved.revisions[0].blocks[0].label = "Updated elsewhere".into();
        state.save_plan(&saved).unwrap();
        keys.write_all(b"s").unwrap();
        until("kept");
        assert_eq!(state.load_plan(DATE).unwrap(), saved);
        keys.write_all(b"q").unwrap();
        until("Discard");
        keys.write_all(b"y").unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            if let Some(status) = session.0.try_wait().unwrap() {
                assert!(status.success());
                break;
            }
            assert!(Instant::now() < deadline, "terminal did not exit");
            std::thread::sleep(Duration::from_millis(20));
        }
        assert_eq!(tcgetattr(&slave).unwrap().local_flags, original);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn identical_replan_input_retries_once_with_an_implicit_or_explicit_base() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let url = backend(state.clone()).await;
    for (date, explicit) in [("2099-03-16", false), ("2099-03-17", true)] {
        let mut data = json!({"submission_id":"attempt","operations":[
            {"op":"create","label":"Lunch","start":"12:00","duration":30}
        ]});
        if explicit {
            data["base_revision"] = json!(state.load_plan(date).unwrap().active_revision());
        }
        let apply = || {
            let mut child = cli(&url)
                .args(["--json", "replan", "--apply", "--date", date])
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
                .unwrap();
            child
                .stdin
                .take()
                .unwrap()
                .write_all(data.to_string().as_bytes())
                .unwrap();
            let output = child.wait_with_output().unwrap();
            assert!(
                output.status.success(),
                "{}",
                String::from_utf8_lossy(&output.stderr)
            );
            serde_json::from_slice::<Value>(&output.stdout).unwrap()
        };
        let saved = apply();
        assert_eq!(apply(), saved);
        assert_eq!(state.load_history(date).unwrap().undo.len(), 1);
    }
}
