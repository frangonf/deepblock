//! JSON automation output lives on stdout. Emit one JSON error on stderr.
use crate::client::{DeepBlockClient, RejectedRequest};
use crate::output::print_json;
use anyhow::{Result, ensure};
use deepblock_server::{
    error::AppError,
    messages::text,
    models::{ReplanRequest, today_string, validate_date_param},
    routes::plans::preview_replan,
};
use serde::Deserialize;
use serde_json::{Value, json};

pub(crate) fn report(error: &anyhow::Error) {
    let details = if let Some(http) = error.downcast_ref::<RejectedRequest>() {
        json!({"code":http.code,"detail_code":http.detail_code,"status":http.status,"detail":http.detail})
    } else if let Some(http) = error.downcast_ref::<reqwest::Error>() {
        // Do not leak URLs, credentials or response bodies in transport diagnostics.
        let code = if http.is_connect() {
            "connection_failed"
        } else if http.is_timeout() {
            "timeout"
        } else if http.is_decode() {
            "invalid_response"
        } else {
            "http_error"
        };
        json!({"code":code,"status":http.status().map(|s|s.as_u16()),"detail":text("Server request failed", "Falló la solicitud al servidor")})
    } else if let Some(app) = error.downcast_ref::<AppError>() {
        match app {
            AppError::BadRequest(m) => {
                json!({"code":"invalid_request","detail_code":m.code,"detail":m.to_string()})
            }
            AppError::Conflict(m) => {
                json!({"code":"conflict","detail_code":m.code,"detail":m.to_string()})
            }
            AppError::NotFound(m) => {
                json!({"code":"not_found","detail_code":m.code,"detail":m.to_string()})
            }
            _ => {
                json!({"code":"local_error","detail":text("Local operation failed", "Falló la operación local")})
            }
        }
    } else if let Some(input) = error.downcast_ref::<serde_json::Error>() {
        json!({"code":"invalid_json","line":input.line(),"column":input.column(),
            "detail":text("Check JSON syntax and field types", "Revisa la sintaxis JSON y los tipos de los campos")})
    } else {
        json!({"code":"command_failed","detail":error.to_string()})
    };
    eprintln!("{}", json!({"error":details}));
}

#[derive(Deserialize)]
struct Reviewed {
    date: String,
    generation: String,
    request: ReplanRequest,
    fingerprint: String,
}

// Catch accidental edits between review and save. This is not an authorization token.
fn fingerprint(date: &str, generation: &str, request: &ReplanRequest) -> Result<String> {
    let mut value = serde_json::to_value((date, generation, request))?;
    value.sort_all_objects();
    Ok(deepblock_server::bundle::digest(&serde_json::to_vec(
        &value,
    )?))
}

pub(crate) async fn receipt(
    client: &DeepBlockClient,
    date: Option<String>,
    apply: bool,
) -> Result<()> {
    // Separate CLI invocations cannot share the client's in-memory dataset pin.
    // Carry it and the exact batch in the output of the read-only preview.
    if apply {
        let reviewed: Reviewed = serde_json::from_reader(std::io::stdin().lock())?;
        let request = &reviewed.request;
        validate_date_param(&reviewed.date)?;
        ensure!(
            date.is_none_or(|d| d == reviewed.date),
            "{}",
            text(
                "Date differs from preview",
                "La fecha difiere de la vista previa"
            )
        );
        ensure!(
            reviewed.date >= today_string(),
            "{}",
            text(
                "Past days are read-only",
                "Los días anteriores son de solo lectura"
            )
        );
        ensure!(
            request.base_revision.is_some() && !request.operations.is_empty(),
            "{}",
            text("Missing reviewed batch", "Falta el lote revisado")
        );
        let id = request
            .submission_id
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| {
                anyhow::anyhow!("{}", text("Missing submission ID", "Falta el ID de envío"))
            })?;
        ensure!(
            reviewed.fingerprint == fingerprint(&reviewed.date, &reviewed.generation, request)?,
            "{}",
            text(
                "Batch changed. Preview again",
                "El lote cambió. Vuelve a previsualizar"
            )
        );
        client.pin_generation(&reviewed.generation).await?;
        client.require_capability("replan_receipts").await?;
        let (plan, replayed) = client.submit_replan(&reviewed.date, request).await?;
        let replayed = replayed.ok_or_else(|| {
            anyhow::anyhow!(
                "{}",
                text(
                    "Missing receipt. Check the saved plan before retrying",
                    "Falta el recibo. Comprueba el plan guardado antes de reintentar"
                )
            )
        })?;
        return print_json(
            &json!({"generation":reviewed.generation,"date":reviewed.date,"submission_id":id,"replayed":replayed,"plan":plan}),
        );
    }

    let date = date.unwrap_or_else(today_string);
    validate_date_param(&date)?;
    let mut request: ReplanRequest = serde_json::from_reader(std::io::stdin().lock())?;
    ensure!(
        !request.operations.is_empty(),
        "{}",
        text("No operations supplied", "Faltan operaciones")
    );
    client.require_capability("replan_receipts").await?;
    if request.agent.is_some() {
        client.require_capability("agent_attribution").await?;
    }
    let plan = client.get_plan(Some(&date)).await?;
    if request.base_revision.is_none() {
        request.base_revision = plan.active_revision().cloned();
    }
    let id = request
        .submission_id
        .get_or_insert_with(|| uuid::Uuid::new_v4().to_string());
    ensure!(
        !id.trim().is_empty() && id.len() <= 64,
        "{}",
        deepblock_server::messages::submission_id()
    );
    let preview = preview_replan(&plan, request.clone())?;
    let generation = client
        .generation()
        .ok_or_else(|| anyhow::anyhow!("{}", deepblock_server::messages::dataset_changed()))?;
    let fingerprint = fingerprint(&date, generation, &request)?;
    print_json(&json!({
        "date": date, "generation": generation, "request": request,
        "preview": preview, "fingerprint": fingerprint,
    }))
}

pub(crate) async fn audit(
    client: &DeepBlockClient,
    date: Option<String>,
    agent: Option<String>,
    submission_id: Option<String>,
    json_output: bool,
) -> Result<()> {
    let date = date.unwrap_or_else(today_string);
    validate_date_param(&date)?;
    let mut entries = client.get_plan(Some(&date)).await?.change_log;
    entries.retain(|entry| {
        let field = |key: &str| entry.details.get(key).and_then(Value::as_str);
        agent.as_deref().is_none_or(|a| field("agent") == Some(a))
            && submission_id.as_deref().is_none_or(|id| {
                field("submission_id") == Some(id) || field("session_submission_id") == Some(id)
            })
    });
    if json_output {
        return print_json(&json!({"date":date,"entries":entries}));
    }
    for entry in entries {
        let who = entry
            .details
            .get("agent")
            .and_then(Value::as_str)
            .unwrap_or("-");
        let id = entry
            .details
            .get("submission_id")
            .or_else(|| entry.details.get("session_submission_id"))
            .and_then(Value::as_str)
            .unwrap_or("-");
        println!(
            "{}  {}  {}  {:?}  {}",
            entry.timestamp, who, id, entry.change_type, entry.block_label
        );
    }
    Ok(())
}
