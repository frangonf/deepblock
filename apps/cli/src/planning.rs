//! Planning commands use the same versioned catalog, task snapshots and reviewed
//! session batches as the desktop. No schedules are inferred from task labels.
use std::collections::BTreeMap;

use anyhow::{Result, anyhow, ensure};
use chrono::{NaiveTime, Timelike};
use deepblock_server::{
    context::ContextCatalog,
    messages::text,
    models::{Backlog, TaskDetails, UpdateBacklogTaskRequest, today_string},
    range_review::validate_range,
};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Map, Value};

use crate::{client::DeepBlockClient, output::print_json};

fn input<T: DeserializeOwned>() -> Result<T> {
    Ok(serde_json::from_reader(std::io::stdin().lock())?)
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct CatalogEdit {
    base: ContextCatalog,
    catalog: ContextCatalog,
}

pub(crate) async fn catalog(client: &DeepBlockClient, apply: bool) -> Result<()> {
    let catalog = if apply {
        client.save_catalog(&input()?).await?
    } else {
        client.catalog().await?
    };
    print_json(&catalog)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct TaskEdit {
    base: Backlog,
    details: Map<String, Value>,
}

pub(crate) async fn details(client: &DeepBlockClient) -> Result<Vec<Backlog>> {
    let TaskEdit { base, details } = input()?;
    ensure!(
        !details.is_empty(),
        "{}",
        text(
            "Supply at least one task field",
            "Indica al menos un campo de la tarea"
        )
    );
    // The server replaces details as a unit. Merge into the supplied snapshot
    // so omitted keys survive, null clears an optional field, and a stale base
    // cannot silently pick up another client's changes.
    let mut merged = serde_json::to_value(base.details.clone().unwrap_or_default())?;
    for (key, value) in details {
        merged[key] = value;
    }
    let details: TaskDetails = serde_json::from_value(merged)?;
    if let Some(id) = &details.project_id {
        ensure!(
            client
                .catalog()
                .await?
                .projects
                .iter()
                .any(|project| &project.id == id),
            "{}",
            text("Unknown project", "Proyecto desconocido")
        );
    }
    let id = base.id.clone();
    client
        .patch_task(
            &id,
            &UpdateBacklogTaskRequest {
                status: base.status,
                base: Some(base),
                details: Some(details),
            },
        )
        .await
}

#[derive(Deserialize)]
pub(crate) struct Occupied {
    start: String,
    duration: u16,
    task_id: Option<String>,
}

pub(crate) type Calendar = BTreeMap<String, Vec<Occupied>>;

#[derive(Serialize)]
struct Gap {
    start: String,
    duration: u16,
}

#[derive(Serialize)]
struct Day {
    date: String,
    minutes: u16,
    gaps: Vec<Gap>,
}

#[derive(Serialize)]
struct Capacity {
    days: Vec<Day>,
    scheduled_by_task: BTreeMap<String, u64>,
}

fn minutes(value: &str) -> Result<u16> {
    let time = NaiveTime::parse_from_str(value, "%H:%M")
        .ok()
        .filter(|t| t.format("%H:%M").to_string() == value)
        .ok_or_else(|| anyhow!(text("Use HH:MM", "Usa HH:MM")))?;
    Ok((time.num_seconds_from_midnight() / 60) as u16)
}

fn gaps(blocks: &[Occupied], from: u16, until: u16) -> Result<Vec<Gap>> {
    let mut cursor = from;
    let mut gaps = Vec::new();
    let mut add_gap = |start, stop| {
        if start < stop {
            gaps.push(Gap {
                start: format!("{:02}:{:02}", start / 60, start % 60),
                duration: stop - start,
            });
        }
    };
    for block in blocks {
        let start = minutes(&block.start)?;
        if start >= until {
            break;
        }
        add_gap(cursor, start);
        cursor = cursor.max(start.saturating_add(block.duration));
    }
    add_gap(cursor, until);
    Ok(gaps)
}

pub(crate) async fn capacity(
    client: &DeepBlockClient,
    date: Option<String>,
    through: Option<String>,
    from: &str,
    until: &str,
) -> Result<()> {
    let start = date.unwrap_or_else(today_string);
    let end = through.as_deref().unwrap_or(&start);
    let (first, last) = validate_range(&start, end)?;
    let from = minutes(from)?;
    let until = if until == "24:00" {
        1440
    } else {
        minutes(until)?
    };
    ensure!(
        from < until,
        "{}",
        text(
            "End must follow start",
            "La hora final debe ser posterior al inicio"
        )
    );

    let mut calendar = client.calendar(&start, end).await?;
    let mut days = Vec::new();
    let mut scheduled_by_task = BTreeMap::new();
    for date in first.iter_days().take_while(|day| *day <= last) {
        let date = date.to_string();
        let mut blocks = calendar.remove(&date).unwrap_or_default();
        blocks.sort_by(|a, b| a.start.cmp(&b.start));
        let gaps = gaps(&blocks, from, until)?;
        let minutes = gaps.iter().map(|gap| gap.duration).sum();
        days.push(Day {
            date,
            minutes,
            gaps,
        });
        // Like Week, total linked work across the full dates, even outside
        // the proposed hours. Cancelled blocks are absent from this endpoint.
        for block in blocks {
            if let Some(id) = block.task_id {
                *scheduled_by_task.entry(id).or_default() += u64::from(block.duration);
            }
        }
    }
    print_json(&Capacity {
        days,
        scheduled_by_task,
    })
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct SessionProposal {
    submission_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) agent: Option<String>,
    first: String,
    last: String,
    task: Backlog,
    sessions: Vec<Session>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Session {
    date: String,
    start: String,
    duration: u16,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct SessionResult {
    fingerprint: String,
    block_ids: BTreeMap<String, String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Review {
    generation: String,
    proposal: SessionProposal,
    fingerprint: String,
    block_ids: BTreeMap<String, String>,
}

pub(crate) async fn proposals(
    client: &DeepBlockClient,
    command: crate::cli::ProposalCommand,
) -> Result<()> {
    use crate::cli::ProposalCommand;
    client.require_capability("session_proposals").await?;
    let result = match command {
        ProposalCommand::Submit => client.submit_proposal(&input()?).await?,
        ProposalCommand::List => client.proposals(None).await?,
        ProposalCommand::Show { id } => client.proposals(Some(uuid::Uuid::parse_str(&id)?)).await?,
    };
    print_json(&result)
}

pub(crate) async fn sessions(client: &DeepBlockClient, apply: bool) -> Result<()> {
    if apply {
        let review: Review = input()?;
        client.pin_generation(&review.generation).await?;
        // Never get a fresh preview here. The original fingerprint binds the
        // task, dates, selection, settings and saved plans the user reviewed.
        let result = client
            .sessions(&review.proposal, Some(&review.fingerprint))
            .await?;
        print_json(&result)
    } else {
        let proposal = input()?;
        let result = client.sessions(&proposal, None).await?;
        let generation = client.generation().ok_or_else(|| {
            anyhow!(text(
                "Missing dataset generation",
                "Falta la generación de datos"
            ))
        })?;
        print_json(&Review {
            generation: generation.to_owned(),
            proposal,
            fingerprint: result.fingerprint,
            block_ids: result.block_ids,
        })
    }
}
