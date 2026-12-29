use std::{fs, process::Command};

use anyhow::{Result, anyhow};
use deepblock_server::messages::text;
use deepblock_server::{
    config::{DeepBlockPaths, ServerRuntime, load_settings},
    context::ContextCatalog,
    models::{
        AddBlockRequest, ArtifactRequest, Backlog, BacklogStatus, BlockStatus, BlockType,
        ClientConfigResponse, ClientConfigUpdate, CreateBacklogTaskRequest, DayPlan,
        EnsureNoteResponse, GlobalState, HealthResponse, ModeRequest, MoveBlockRequest,
        NoteContentResponse, PlanComparisonResponse, PlanReviewResponse, RepositionBlockRequest,
        ReviseRequest, RevisionCopyMode, SaveNoteRequest, UpdateBacklogTaskRequest,
        UpdateBlockRequest, today_string,
    },
    persist,
    runtime::{DEFAULT_SERVER_URL, discover_server, storage_is_owned},
};
use reqwest::{Client, RequestBuilder};
use serde::de::DeserializeOwned;

use crate::planning::{Calendar, CatalogEdit, SessionProposal, SessionResult};

/// A rejected request with the server's localized detail. `reqwest::Error` cannot
/// carry that detail, so keep the status next to it for callers that need it.
#[derive(Debug)]
pub(crate) struct RejectedRequest {
    pub status: u16,
    pub detail: String,
    pub code: String,
    pub detail_code: Option<String>,
}

impl std::fmt::Display for RejectedRequest {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Error HTTP {}: {}", self.status, self.detail)
    }
}

impl std::error::Error for RejectedRequest {}

/// The HTTP status behind a failed request, in either language.
pub(crate) fn error_status(error: &anyhow::Error) -> Option<u16> {
    if let Some(rejected) = error.downcast_ref::<RejectedRequest>() {
        return Some(rejected.status);
    }
    let status = error.downcast_ref::<reqwest::Error>()?.status()?;
    Some(status.as_u16())
}

#[derive(serde::Deserialize)]
struct StorageInfo {
    generation: String,
    #[serde(default)]
    capabilities: Vec<String>,
}

pub struct DeepBlockClient {
    base_url: String,
    date: Option<String>,
    client: Client,
    storage: tokio::sync::OnceCell<StorageInfo>,
}

impl DeepBlockClient {
    pub(crate) fn generation(&self) -> Option<&str> {
        self.storage.get().map(|info| info.generation.as_str())
    }

    async fn storage(&self) -> Result<&StorageInfo> {
        self.storage
            .get_or_try_init(|| async {
                let response = self
                    .client
                    .get(format!("{}/storage/status", self.base_url))
                    .header("Accept-Language", text("en", "es"))
                    .send()
                    .await?;
                let status: serde_json::Value = Self::accepted(response).await?.json().await?;
                serde_json::from_value(status).map_err(|error| {
                    anyhow!(
                        "{} ({error})",
                        text(
                            "Backend does not expose dataset generation; update the backend",
                            "El servidor no indica la generación de los datos. Actualiza el servidor"
                        )
                    )
                })
            })
            .await
    }

    pub(crate) async fn pin_generation(&self, generation: &str) -> Result<()> {
        if self.storage().await?.generation != generation {
            return Err(deepblock_server::error::AppError::Conflict(
                deepblock_server::messages::dataset_changed(),
            )
            .into());
        }
        Ok(())
    }

    pub(crate) async fn capabilities(&self) -> Result<&[String]> {
        Ok(&self.storage().await?.capabilities)
    }

    pub(crate) async fn require_capability(&self, name: &str) -> Result<()> {
        anyhow::ensure!(
            self.capabilities().await?.iter().any(|c| c == name),
            "{}: {name}",
            text(
                "Update the backend to support",
                "Actualiza el servidor para admitir"
            )
        );
        Ok(())
    }

    async fn accepted(response: reqwest::Response) -> Result<reqwest::Response> {
        if response.status().is_success() {
            return Ok(response);
        }
        let status = response.status().as_u16();
        let body = response
            .json::<serde_json::Value>()
            .await
            .unwrap_or_default();
        Err(RejectedRequest {
            status,
            detail: body["detail"]
                .as_str()
                .unwrap_or(text("Request failed", "Falló la solicitud"))
                .to_owned(),
            code: body["code"].as_str().unwrap_or("http_error").to_owned(),
            detail_code: body["detail_code"].as_str().map(str::to_owned),
        }
        .into())
    }

    async fn send_json<T: DeserializeOwned>(&self, request: RequestBuilder) -> Result<T> {
        Ok(self.send(request).await?.json().await?)
    }

    async fn send(&self, request: RequestBuilder) -> Result<reqwest::Response> {
        let generation = &self.storage().await?.generation;
        let request = if let Some(date) = &self.date {
            request.query(&[("date", date)])
        } else {
            request
        };
        let response = request
            .header("x-deepblock-dataset-generation", generation)
            .header("Accept-Language", text("en", "es"))
            .send()
            .await?;
        let response = Self::accepted(response).await?;
        if response
            .headers()
            .get("x-deepblock-dataset-generation")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|value| value != generation)
        {
            return Err(deepblock_server::error::AppError::Conflict(
                deepblock_server::messages::dataset_changed(),
            )
            .into());
        }
        Ok(response)
    }

    pub(crate) async fn transactions(
        &self,
        command: crate::cli::TransactionCommand,
    ) -> Result<serde_json::Value> {
        use crate::cli::TransactionCommand;
        let base = format!("{}/plan/transactions", self.base_url);
        let request = match command {
            TransactionCommand::List {
                date,
                submission_id,
                before,
                limit,
            } => self.client.get(&base).query(&[
                ("date", date),
                ("submission_id", submission_id),
                ("before", before.map(|v| v.to_string())),
                ("limit", Some(limit.to_string())),
            ]),
            TransactionCommand::Undo { id, apply, .. } => {
                let mut url = reqwest::Url::parse(&base)?;
                url.path_segments_mut()
                    .map_err(|_| anyhow!(text("Invalid server URL", "URL del servidor no válida")))?
                    .extend([id.as_str(), "undo"]);
                let body = if apply {
                    #[derive(serde::Deserialize)]
                    struct Reviewed {
                        original: String,
                        fingerprint: String,
                    }
                    let review: Reviewed = serde_json::from_reader(std::io::stdin().lock())?;
                    anyhow::ensure!(
                        review.original == id,
                        "{}",
                        text(
                            "Preview is for a different transaction",
                            "La vista previa corresponde a otra transacción"
                        )
                    );
                    serde_json::json!({"mode":"commit","fingerprint":review.fingerprint})
                } else {
                    serde_json::json!({"mode":"preview"})
                };
                self.client.post(url).json(&body)
            }
            TransactionCommand::Show { id } => {
                let mut url = reqwest::Url::parse(&base)?;
                url.path_segments_mut()
                    .map_err(|_| anyhow!(text("Invalid server URL", "URL del servidor no válida")))?
                    .push(&id);
                self.client.get(url)
            }
        };
        self.send_json(request).await
    }

    pub async fn outcome(
        &self,
        block_id: &str,
        date: &str,
        request: &deepblock_server::models::BlockOutcomeRequest,
    ) -> Result<DayPlan> {
        self.send_json(
            self.client
                .patch(format!("{}/blocks/{block_id}/outcome", self.base_url))
                .query(&[("date", date)])
                .json(request),
        )
        .await
    }
    pub fn new(base_url: String) -> Self {
        Self {
            base_url,
            date: None,
            client: Client::new(),
            storage: tokio::sync::OnceCell::new(),
        }
    }

    pub fn for_date(mut self, date: Option<String>) -> Result<Self> {
        if let Some(value) = &date {
            deepblock_server::models::validate_date_param(value)?;
        }
        self.date = date;
        Ok(self)
    }

    pub fn for_schedule(self, date: Option<String>) -> Result<Self> {
        let client = self.for_date(date)?;
        if client.date.as_ref().is_some_and(|d| d < &today_string()) {
            return Err(anyhow!(text(
                "Past days are read-only",
                "Los días anteriores son de solo lectura"
            )));
        }
        Ok(client)
    }

    pub async fn restore_revision(
        &self,
        plan: &DayPlan,
        source: &str,
        blocks: &[String],
        apply: bool,
    ) -> Result<deepblock_server::models::Revision> {
        let revision = plan
            .revisions
            .iter()
            .find(|r| r.id == source)
            .ok_or_else(|| anyhow!(text("Unknown revision", "Revisión desconocida")))?;
        let mut payload = serde_json::json!({"source_revision": revision,"base_revision":plan.active_revision(),
            "mode":if apply{"commit"}else{"preview"}});
        if !blocks.is_empty() {
            payload["mode"] = serde_json::json!(if apply {
                "commit_selected"
            } else {
                "preview_selected"
            });
            payload["block_ids"] = serde_json::json!(blocks);
        }
        self.send_json(
            self.client
                .post(format!("{}/plan/restore-revision", self.base_url))
                .query(&[("date", &plan.date)])
                .json(&payload),
        )
        .await
    }

    pub async fn replan(
        &self,
        date: &str,
        request: &deepblock_server::models::ReplanRequest,
    ) -> Result<DayPlan> {
        Ok(self.submit_replan(date, request).await?.0)
    }

    pub(crate) async fn submit_replan(
        &self,
        date: &str,
        request: &deepblock_server::models::ReplanRequest,
    ) -> Result<(DayPlan, Option<bool>)> {
        if request.agent.is_some() {
            self.require_capability("agent_attribution").await?;
        }
        let response = self
            .send(
                self.client
                    .post(format!("{}/plan/replan", self.base_url))
                    .query(&[("date", date)])
                    .json(request),
            )
            .await?;
        let replayed = response
            .headers()
            .get("x-deepblock-replayed")
            .and_then(|value| match value.as_bytes() {
                b"true" => Some(true),
                b"false" => Some(false),
                _ => None,
            });
        Ok((response.json().await?, replayed))
    }

    pub async fn health(&self) -> Result<HealthResponse> {
        Ok(self
            .client
            .get(format!("{}/health", self.base_url))
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?)
    }

    pub async fn get_plan(&self, date: Option<&str>) -> Result<DayPlan> {
        let path = if let Some(date) = date {
            format!("{}/plan/{date}", self.base_url)
        } else {
            format!("{}/plan/today", self.base_url)
        };

        self.send_json(self.client.get(path)).await
    }

    pub async fn add_block(
        &self,
        label: String,
        start: String,
        duration: u16,
        block_type: String,
    ) -> Result<DayPlan> {
        let request = AddBlockRequest {
            label,
            start,
            duration,
            block_type: parse_block_type(&block_type)?,
            ..Default::default()
        };

        self.send_json(
            self.client
                .post(format!("{}/blocks", self.base_url))
                .json(&request),
        )
        .await
    }

    pub async fn delete_block(&self, block_id: &str) -> Result<DayPlan> {
        self.send_json(
            self.client
                .delete(format!("{}/blocks/{block_id}", self.base_url)),
        )
        .await
    }

    pub async fn edit_block(&self, block_id: &str, request: UpdateBlockRequest) -> Result<DayPlan> {
        self.send_json(
            self.client
                .patch(format!("{}/blocks/{block_id}", self.base_url))
                .json(&request),
        )
        .await
    }

    pub async fn move_block(&self, block_id: &str, direction: String) -> Result<DayPlan> {
        let direction = match direction.as_str() {
            "up" => -1,
            "down" => 1,
            _ => {
                return Err(anyhow!(
                    "{}: {direction}",
                    text("invalid direction", "dirección no válida")
                ));
            }
        };

        self.send_json(
            self.client
                .patch(format!("{}/blocks/{block_id}/move", self.base_url))
                .json(&MoveBlockRequest { direction }),
        )
        .await
    }

    pub async fn reposition_block(&self, block_id: &str, start: String) -> Result<DayPlan> {
        self.send_json(
            self.client
                .patch(format!("{}/blocks/{block_id}/reposition", self.base_url))
                .json(&RepositionBlockRequest { start }),
        )
        .await
    }

    pub async fn add_artifact(&self, block_id: &str, artifact: String) -> Result<DayPlan> {
        self.send_json(
            self.client
                .post(format!("{}/blocks/{block_id}/artifacts", self.base_url))
                .json(&ArtifactRequest { artifact }),
        )
        .await
    }

    pub async fn remove_artifact(&self, block_id: &str, artifact: String) -> Result<DayPlan> {
        self.send_json(
            self.client
                .delete(format!("{}/blocks/{block_id}/artifacts", self.base_url))
                .query(&[("artifact", artifact)]),
        )
        .await
    }

    pub async fn revise(
        &self,
        reason: Option<String>,
        copy_mode: Option<String>,
    ) -> Result<DayPlan> {
        let request = ReviseRequest {
            reason,
            copy_future_blocks: None,
            copy_mode: copy_mode.as_deref().map(parse_copy_mode).transpose()?,
        };

        self.send_json(
            self.client
                .post(format!("{}/plan/revise", self.base_url))
                .json(&request),
        )
        .await
    }

    pub async fn compare(
        &self,
        base: Option<String>,
        compare: Option<String>,
    ) -> Result<PlanComparisonResponse> {
        let mut request = self.client.get(format!("{}/plan/compare", self.base_url));
        if let Some(base) = base {
            request = request.query(&[("base", base)]);
        }
        if let Some(compare) = compare {
            request = request.query(&[("compare", compare)]);
        }

        self.send_json(request).await
    }

    pub async fn undo(&self) -> Result<DayPlan> {
        self.send_json(self.client.post(format!("{}/plan/undo", self.base_url)))
            .await
    }

    pub async fn redo(&self) -> Result<DayPlan> {
        self.send_json(self.client.post(format!("{}/plan/redo", self.base_url)))
            .await
    }

    pub async fn get_mode(&self) -> Result<GlobalState> {
        self.send_json(self.client.get(format!("{}/mode", self.base_url)))
            .await
    }

    pub async fn set_mode(&self, mode: String) -> Result<GlobalState> {
        self.send_json(
            self.client
                .post(format!("{}/mode", self.base_url))
                .json(&ModeRequest {
                    mode: parse_mode(&mode)?,
                }),
        )
        .await
    }

    pub async fn audit(&self) -> Result<DayPlan> {
        self.send_json(self.client.post(format!("{}/plan/audit", self.base_url)))
            .await
    }

    pub async fn review(&self) -> Result<PlanReviewResponse> {
        self.send_json(self.client.get(format!("{}/plan/review", self.base_url)))
            .await
    }

    pub async fn ensure_note(&self) -> Result<EnsureNoteResponse> {
        self.send_json(self.client.post(format!("{}/notes/ensure", self.base_url)))
            .await
    }

    pub async fn get_note(&self, date: Option<&str>) -> Result<NoteContentResponse> {
        let date = date.map(ToOwned::to_owned).unwrap_or_else(today_string);

        self.send_json(self.client.get(format!("{}/notes/{date}", self.base_url)))
            .await
    }

    pub async fn save_note(
        &self,
        date: Option<&str>,
        content: String,
        base_version: Option<String>,
    ) -> Result<NoteContentResponse> {
        let date = date.map(ToOwned::to_owned).unwrap_or_else(today_string);

        self.send_json(
            self.client
                .put(format!("{}/notes/{date}", self.base_url))
                .json(&SaveNoteRequest {
                    content,
                    base_version,
                }),
        )
        .await
    }

    pub(crate) async fn catalog(&self) -> Result<ContextCatalog> {
        self.send_json(self.client.get(format!("{}/context", self.base_url)))
            .await
    }

    pub(crate) async fn save_catalog(&self, edit: &CatalogEdit) -> Result<ContextCatalog> {
        self.send_json(
            self.client
                .put(format!("{}/context", self.base_url))
                .json(edit),
        )
        .await
    }

    pub(crate) async fn calendar(&self, start: &str, end: &str) -> Result<Calendar> {
        self.send_json(
            self.client
                .get(format!("{}/plan/calendar", self.base_url))
                .query(&[("start", start), ("end", end)]),
        )
        .await
    }

    pub(crate) async fn submit_proposal(
        &self,
        proposal: &SessionProposal,
    ) -> Result<serde_json::Value> {
        self.send_json(
            self.client
                .post(format!("{}/plan/proposals", self.base_url))
                .json(proposal),
        )
        .await
    }

    pub(crate) async fn proposals(&self, id: Option<uuid::Uuid>) -> Result<serde_json::Value> {
        let path = match id {
            Some(id) => format!("{}/plan/proposals/{id}", self.base_url),
            None => format!("{}/plan/proposals", self.base_url),
        };
        self.send_json(self.client.get(path)).await
    }

    pub(crate) async fn sessions(
        &self,
        proposal: &SessionProposal,
        fingerprint: Option<&str>,
    ) -> Result<SessionResult> {
        if proposal.agent.is_some() {
            self.require_capability("agent_attribution").await?;
        }
        let body = match fingerprint {
            None => serde_json::json!({"mode":"preview","proposal":proposal}),
            Some(id) => serde_json::json!({"mode":"commit","proposal":proposal,"fingerprint":id}),
        };
        self.send_json(
            self.client
                .post(format!("{}/plan/sessions", self.base_url))
                .json(&body),
        )
        .await
    }

    pub async fn get_backlog(&self) -> Result<Vec<Backlog>> {
        self.send_json(self.client.get(format!("{}/backlog", self.base_url)))
            .await
    }

    pub async fn add_backlog_task(&self, label: String) -> Result<Vec<Backlog>> {
        self.send_json(
            self.client
                .post(format!("{}/backlog", self.base_url))
                .json(&CreateBacklogTaskRequest { label }),
        )
        .await
    }

    pub async fn update_backlog_task(&self, task_id: &str, status: String) -> Result<Vec<Backlog>> {
        self.patch_task(
            task_id,
            &UpdateBacklogTaskRequest {
                status: parse_backlog_status(&status)?,
                base: None,
                details: None,
            },
        )
        .await
    }

    pub(crate) async fn patch_task(
        &self,
        task_id: &str,
        patch: &UpdateBacklogTaskRequest,
    ) -> Result<Vec<Backlog>> {
        let mut url = reqwest::Url::parse(&format!("{}/backlog", self.base_url))?;
        url.path_segments_mut()
            .map_err(|_| anyhow!(text("Invalid server URL", "URL del servidor no válida")))?
            .push(task_id);
        self.send_json(self.client.patch(url).json(patch)).await
    }

    pub async fn delete_backlog_task(&self, task_id: &str) -> Result<Vec<Backlog>> {
        self.send_json(
            self.client
                .delete(format!("{}/backlog/{task_id}", self.base_url)),
        )
        .await
    }

    pub async fn get_config(&self) -> Result<ClientConfigResponse> {
        self.send_json(self.client.get(format!("{}/config", self.base_url)))
            .await
    }

    pub async fn patch_config(&self, request: ClientConfigUpdate) -> Result<ClientConfigResponse> {
        self.send_json(
            self.client
                .patch(format!("{}/config", self.base_url))
                .json(&request),
        )
        .await
    }

    pub fn ui_url(&self) -> String {
        std::env::var("DEEPBLOCK_WEB_URL")
            .unwrap_or_else(|_| "http://127.0.0.1:5173/planner".to_string())
    }

    pub fn open_ui(&self) -> Result<()> {
        let url = self.ui_url();
        #[cfg(target_os = "macos")]
        {
            Command::new("open").arg(&url).status()?;
            return Ok(());
        }
        #[cfg(target_os = "linux")]
        {
            Command::new("xdg-open").arg(&url).status()?;
            return Ok(());
        }
        #[cfg(target_os = "windows")]
        {
            Command::new("cmd")
                .args(["/C", "start", "", &url])
                .status()?;
            return Ok(());
        }
        #[allow(unreachable_code)]
        Err(anyhow!(text(
            "opening the UI is not supported on this platform yet",
            "No se puede abrir la interfaz en esta plataforma"
        )))
    }
}

pub async fn resolve_base_url(explicit: Option<String>) -> Result<String> {
    if let Some(url) = explicit {
        return Ok(normalize_base_url(url));
    }

    let paths = DeepBlockPaths::resolve()?;

    if let Some(url) = discover_server(&paths, None).await? {
        return Ok(url);
    }
    Ok(if paths.config_file().exists() {
        load_settings(&paths)?
            .server
            .with_env_overrides()
            .base_url()
    } else {
        DEFAULT_SERVER_URL.to_string()
    })
}

fn normalize_base_url(url: String) -> String {
    url.trim_end_matches('/').to_string()
}

pub fn parse_block_type(value: &str) -> Result<BlockType> {
    match value {
        "focus" => Ok(BlockType::Focus),
        "shallow" => Ok(BlockType::Shallow),
        "urgent" => Ok(BlockType::Urgent),
        "break" => Ok(BlockType::Break),
        _ => Err(anyhow!(
            "{}: {value}",
            text("invalid block type", "tipo de bloque no válido")
        )),
    }
}

fn parse_copy_mode(value: &str) -> Result<RevisionCopyMode> {
    match value {
        "all" => Ok(RevisionCopyMode::All),
        "from_now" => Ok(RevisionCopyMode::FromNow),
        "empty" => Ok(RevisionCopyMode::Empty),
        _ => Err(anyhow!(
            "{}: {value}",
            text("invalid copy mode", "modo de copia no válido")
        )),
    }
}

fn parse_mode(value: &str) -> Result<deepblock_server::models::InteractionMode> {
    match value {
        "focus" => Ok(deepblock_server::models::InteractionMode::Focus),
        "reflect" => Ok(deepblock_server::models::InteractionMode::Reflect),
        _ => Err(anyhow!(
            "{}: {value}",
            text("invalid mode", "modo no válido")
        )),
    }
}

pub fn parse_block_status(value: &str) -> Result<BlockStatus> {
    match value {
        "proposed" => Ok(BlockStatus::Proposed),
        "confirmed" => Ok(BlockStatus::Confirmed),
        "cancelled" => Ok(BlockStatus::Cancelled),
        "done" => Ok(BlockStatus::Done),
        _ => Err(anyhow!(
            "{}: {value}",
            text("invalid block status", "estado de bloque no válido")
        )),
    }
}

fn parse_backlog_status(value: &str) -> Result<BacklogStatus> {
    match value {
        "todo" => Ok(BacklogStatus::Todo),
        "inprogress" => Ok(BacklogStatus::InProgress),
        "done" => Ok(BacklogStatus::Done),
        _ => Err(anyhow!(
            "{}: {value}",
            text("invalid backlog status", "estado de tarea no válido")
        )),
    }
}

pub fn read_pid() -> Result<u32> {
    let paths = DeepBlockPaths::resolve()?;
    if !storage_is_owned(&paths)? {
        return Err(anyhow!(text(
            "No running storage owner is recorded; refusing to use a stale PID file.",
            "No hay ningún proceso activo registrado para los datos. No se usará un archivo PID obsoleto."
        )));
    }
    let runtime = persist::read_json_file::<ServerRuntime>(&paths.server_runtime_file())?;
    let pid: u32 = fs::read_to_string(paths.pid_file())?.trim().parse()?;
    if pid == 0 || pid != runtime.pid {
        return Err(anyhow!(text(
            "Runtime ownership records do not agree; refusing to signal a process.",
            "Los registros del proceso no coinciden. No se enviará ninguna señal."
        )));
    }
    Ok(pid)
}

pub fn stop_server_process() -> Result<()> {
    let pid = read_pid()?;

    #[cfg(unix)]
    {
        use nix::{
            sys::signal::{Signal, kill},
            unistd::Pid,
        };
        let pid = i32::try_from(pid).map_err(|_| {
            anyhow!(text(
                "Invalid process identifier",
                "Identificador de proceso no válido"
            ))
        })?;
        kill(Pid::from_raw(pid), Signal::SIGTERM)?;
        return Ok(());
    }

    #[allow(unreachable_code)]
    Err(anyhow!(text(
        "deepb stop is only implemented on unix-like platforms in this scaffold",
        "deepb stop solo está disponible en plataformas Unix"
    )))
}

#[cfg(test)]
mod tests {
    use super::normalize_base_url;

    #[tokio::test]
    async fn health_preserves_json_and_http_errors() {
        use tokio::{
            io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
            net::TcpListener,
        };
        for (status, body, succeeds) in [
            (
                "200 OK",
                r#"{"service":"deepblock","status":"ok","version":"test"}"#,
                true,
            ),
            (
                "503 Service Unavailable",
                r#"{"status":"ok","version":"test"}"#,
                false,
            ),
            ("200 OK", "not JSON", false),
        ] {
            let listener = TcpListener::bind("127.0.0.1:0").await.expect("listener");
            let address = listener.local_addr().expect("address");
            let server = tokio::spawn(async move {
                let (socket, _) = listener.accept().await.expect("connection");
                let mut socket = BufReader::new(socket);
                let mut request = String::new();
                socket.read_line(&mut request).await.expect("request");
                assert_eq!(request, "GET /health HTTP/1.1\r\n");
                socket.get_mut().write_all(format!(
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                ).as_bytes()).await.expect("response");
            });
            let result = super::DeepBlockClient::new(format!("http://{address}"))
                .health()
                .await;
            assert_eq!(result.is_ok(), succeeds, "{status}: {body}");
            if let Ok(health) = result {
                assert_eq!(health.version, "test");
            }
            server.await.expect("server");
        }
    }

    #[test]
    fn normalizes_base_url_trailing_slash() {
        assert_eq!(
            normalize_base_url("http://127.0.0.1:5605/".to_string()),
            "http://127.0.0.1:5605"
        );
    }

    #[test]
    fn cli_parsers_map_every_keyword_and_reject_others() {
        use super::{
            parse_backlog_status, parse_block_status, parse_block_type, parse_copy_mode, parse_mode,
        };
        use deepblock_server::models::{
            BacklogStatus, BlockStatus, BlockType, InteractionMode, RevisionCopyMode,
        };

        for (keyword, expected) in [
            ("focus", BlockType::Focus),
            ("shallow", BlockType::Shallow),
            ("urgent", BlockType::Urgent),
            ("break", BlockType::Break),
        ] {
            assert_eq!(parse_block_type(keyword).expect(keyword), expected);
        }
        assert!(parse_block_type("nonsense").is_err());

        for (keyword, expected) in [
            ("proposed", BlockStatus::Proposed),
            ("confirmed", BlockStatus::Confirmed),
            ("cancelled", BlockStatus::Cancelled),
            ("done", BlockStatus::Done),
        ] {
            assert_eq!(parse_block_status(keyword).expect(keyword), expected);
        }
        assert!(parse_block_status("nonsense").is_err());

        for (keyword, expected) in [
            ("all", RevisionCopyMode::All),
            ("from_now", RevisionCopyMode::FromNow),
            ("empty", RevisionCopyMode::Empty),
        ] {
            assert_eq!(parse_copy_mode(keyword).expect(keyword), expected);
        }
        assert!(parse_copy_mode("nonsense").is_err());

        for (keyword, expected) in [
            ("focus", InteractionMode::Focus),
            ("reflect", InteractionMode::Reflect),
        ] {
            assert_eq!(parse_mode(keyword).expect(keyword), expected);
        }
        assert!(parse_mode("nonsense").is_err());

        for (keyword, expected) in [
            ("todo", BacklogStatus::Todo),
            ("inprogress", BacklogStatus::InProgress),
            ("done", BacklogStatus::Done),
        ] {
            assert_eq!(parse_backlog_status(keyword).expect(keyword), expected);
        }
        assert!(parse_backlog_status("nonsense").is_err());
    }

    #[test]
    fn ui_url_defaults_to_the_local_planner() {
        let client = super::DeepBlockClient::new("http://127.0.0.1:1".to_string());
        assert_eq!(client.ui_url(), "http://127.0.0.1:5173/planner");
    }

    #[tokio::test]
    async fn move_block_rejects_unknown_directions_before_any_request() {
        let client = super::DeepBlockClient::new("http://127.0.0.1:9".to_string());
        let error = client
            .move_block("block-0001", "sideways".to_string())
            .await
            .expect_err("unknown directions are rejected");
        assert!(error.to_string().contains("invalid direction"));
    }
}
