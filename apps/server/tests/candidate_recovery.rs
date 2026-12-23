//! Run against temporary roots only. Optionally supply two trusted binaries to
//! rehearse an upgrade without installing either one on the host.
use deepblock_server::{config::ServerRuntime, routes::storage::GENERATION_HEADER};
use reqwest::Client;
use serde_json::{Value, json};
use std::{
    path::Path,
    process::Stdio,
    time::{Duration, Instant},
};
use tokio::process::{Child, Command};

struct Fixture {
    server: Child,
    client: Client,
    url: String,
    generation: String,
}

impl Fixture {
    async fn start(root: &Path, variable: &str) -> Self {
        let binary = std::env::var_os(variable)
            .unwrap_or_else(|| env!("CARGO_BIN_EXE_deepblock-server").into());
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);
        let mut server = Command::new(binary)
            .kill_on_drop(true)
            .stdout(Stdio::null())
            .env("XDG_DATA_HOME", root.join("data"))
            .env("XDG_CONFIG_HOME", root.join("config"))
            .env("XDG_STATE_HOME", root.join("state"))
            .env("DEEPBLOCK_SERVER_HOST", "127.0.0.1")
            .env("DEEPBLOCK_SERVER_PORT", port.to_string())
            .spawn()
            .unwrap();
        let client = Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(8))
            .build()
            .unwrap();
        let url = format!("http://127.0.0.1:{port}");
        let start = Instant::now();
        loop {
            assert!(server.try_wait().unwrap().is_none(), "server quit early");
            assert!(
                start.elapsed() < Duration::from_secs(15),
                "isolated server startup timed out"
            );
            if let Ok(bytes) = std::fs::read(root.join("state/deepblock/server-runtime.json"))
                && let Ok(runtime) = serde_json::from_slice::<ServerRuntime>(&bytes)
                && Some(runtime.pid) == server.id()
                && runtime.port == port
                && let Ok(response) = client.get(format!("{url}/storage/status")).send().await
                && response.status().is_success()
            {
                let status = response.json::<Value>().await.unwrap();
                let generation = status["generation"].as_str().unwrap().to_owned();
                return Self {
                    server,
                    client,
                    url,
                    generation,
                };
            }
            tokio::time::sleep(Duration::from_millis(30)).await;
        }
    }

    async fn json(&self, path: &str) -> Value {
        self.client
            .get(format!("{}{path}", self.url))
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap()
            .json()
            .await
            .unwrap()
    }
    async fn post_plan(&self, path: &str, body: &Value) -> reqwest::Response {
        self.client
            .post(format!("{}{path}", self.url))
            .header(GENERATION_HEADER, &self.generation)
            .json(body)
            .send()
            .await
            .unwrap()
    }

    async fn save_note(&self, text: &str) {
        self.client
            .put(format!("{}/notes/2098-01-03", self.url))
            .header(GENERATION_HEADER, &self.generation)
            .json(&json!({"content":text}))
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap();
    }
    async fn restore(&mut self, archive: Option<Vec<u8>>) {
        let request = if let Some(bytes) = archive {
            self.client
                .post(format!("{}/storage/import/preview", self.url))
                .header("content-type", "application/octet-stream")
                .body(bytes)
        } else {
            self.client
                .post(format!("{}/storage/recovery/preview", self.url))
        };
        let preview = request
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap()
            .json::<Value>()
            .await
            .unwrap();
        self.client
            .post(format!("{}/storage/import/commit", self.url))
            .header(GENERATION_HEADER, &self.generation)
            .json(&json!({"preview_id":preview["preview_id"]}))
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap();
        let status = self.json("/storage/status").await;
        assert_ne!(status["generation"], self.generation);
        self.generation = status["generation"].as_str().unwrap().to_owned();
    }
}

#[tokio::test]
async fn upgrade_export_recovery_and_restart() {
    let dir = tempfile::tempdir().unwrap();
    let mut previous = Fixture::start(dir.path(), "DEEPBLOCK_PREVIOUS_SERVER").await;
    previous
        .client
        .post(format!("{}/plan/replan?date=2098-01-03", previous.url))
        .header(GENERATION_HEADER, &previous.generation)
        .json(&json!({"operations":[
            {"op":"create","label":"Revisión","start":"09:00","duration":30}
        ]}))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap();
    previous.save_note("Before upgrade").await;
    let plan = previous.json("/plan/2098-01-03").await;
    previous.server.kill().await.unwrap();
    let mut candidate = Fixture::start(dir.path(), "DEEPBLOCK_CANDIDATE_SERVER").await;
    assert_eq!(candidate.json("/plan/2098-01-03").await, plan);
    assert_eq!(
        candidate.json("/notes/2098-01-03").await["content"],
        "Before upgrade"
    );
    let archive = candidate
        .client
        .get(format!("{}/storage/export", candidate.url))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap()
        .bytes()
        .await
        .unwrap();
    candidate.save_note("After export").await;
    candidate.restore(Some(archive.to_vec())).await;
    assert_eq!(
        candidate.json("/notes/2098-01-03").await["content"],
        "Before upgrade"
    );
    candidate.restore(None).await;
    candidate.server.kill().await.unwrap();
    let mut restarted = Fixture::start(dir.path(), "DEEPBLOCK_CANDIDATE_SERVER").await;
    assert_eq!(restarted.json("/plan/2098-01-03").await, plan);
    assert_eq!(
        restarted.json("/notes/2098-01-03").await["content"],
        "After export"
    );
    let mut times = Vec::new();
    for _ in 0..100 {
        let start = Instant::now();
        let response = restarted.json("/plan/2098-01-03").await;
        times.push(start.elapsed().as_micros());
        assert_eq!(response, plan);
    }
    times.sort_unstable();
    eprintln!(
        "100 loopback plan reads, microseconds, p50={} p95={}",
        times[49], times[94]
    );
    restarted.server.kill().await.unwrap();
}

// The writer has acknowledged a restore but the client may lose that response.
// A retry after abrupt process termination must not append the same plan twice.
#[tokio::test]
async fn restored_history_survives_abrupt_exit_and_retry() {
    let dir = tempfile::tempdir().unwrap();
    let mut server = Fixture::start(dir.path(), "DEEPBLOCK_CANDIDATE_SERVER").await;
    let save = "/plan/replan?date=2098-01-03";
    let restore = "/plan/restore-revision?date=2098-01-03";
    let first = server
        .post_plan(
            save,
            &json!({"operations":[{"op":"create","label":"A","start":"09:00","duration":30}]}),
        )
        .await
        .error_for_status()
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    let a = &first["revisions"][0];
    let change = json!({
        "base_revision": a,
        "operations": [{"op":"update", "block_id":a["blocks"][0]["id"], "start":"11:00"}]
    });
    let revised = server
        .post_plan(save, &change)
        .await
        .error_for_status()
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    let b = &revised["revisions"][1];
    let restore_body = json!({"mode":"commit","base_revision":b,"source_revision":a});
    server.save_note("Independent note").await;
    server
        .post_plan(restore, &restore_body)
        .await
        .error_for_status()
        .unwrap();
    server.server.kill().await.unwrap();
    let mut restarted = Fixture::start(dir.path(), "DEEPBLOCK_CANDIDATE_SERVER").await;
    let saved = restarted.json("/plan/2098-01-03").await;
    let versions = saved["revisions"].as_array().unwrap();
    assert_eq!(versions.len(), 3);
    assert_eq!(&versions[0], a);
    assert_eq!(&versions[1], b);
    assert_eq!(versions[2]["blocks"], a["blocks"]);
    assert_eq!(
        restarted.post_plan(restore, &restore_body).await.status(),
        reqwest::StatusCode::CONFLICT
    );
    assert_eq!(restarted.json("/plan/2098-01-03").await, saved);
    assert_eq!(
        restarted.json("/notes/2098-01-03").await["content"],
        "Independent note"
    );
    restarted.server.kill().await.unwrap();
}
