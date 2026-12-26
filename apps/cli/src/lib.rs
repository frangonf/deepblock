mod activitywatch;
mod automation;
mod cli;
mod client;
mod output;
mod planning;
mod tui;

use anyhow::{Result, anyhow};
use deepblock_server::messages::{in_language, spanish, text};

use crate::{
    cli::{ArtifactCommand, AwCommand, BacklogCommand, Cli, Command, ConfigCommand, NoteCommand},
    client::{
        DeepBlockClient, parse_block_status, parse_block_type, read_pid, resolve_base_url,
        stop_server_process,
    },
    output::{print_backlog, print_json, print_plan, print_review, print_status},
};

pub async fn run() -> std::process::ExitCode {
    let language = std::env::var("DEEPBLOCK_LANGUAGE").unwrap_or_default();
    in_language(&language, async {
        let cli = Cli::parse_localized();
        let json = cli.json;
        let result = execute(cli).await;
        if json && let Err(error) = &result {
            automation::report(error);
            return std::process::ExitCode::FAILURE;
        }
        // Render while the per-command language is still in scope.
        let result = if spanish() {
            result.map_err(|error| {
                let Some(http) = error.downcast_ref::<reqwest::Error>() else {
                    return anyhow!("{error:#}");
                };
                let message = if http.is_timeout() {
                    "Se agotó el tiempo de espera del servidor"
                } else if http.is_connect() {
                    "No se pudo conectar con el servidor"
                } else if http.is_decode() {
                    "No se pudo interpretar la respuesta del servidor"
                } else {
                    "Falló la solicitud al servidor"
                };
                if let Some(status) = http.status() {
                    anyhow!("{message} (HTTP {})", status.as_u16())
                } else if let Some(url) = http.url() {
                    anyhow!("{message} ({})", url.origin().ascii_serialization())
                } else {
                    anyhow!(message)
                }
            })
        } else {
            result
        };
        match result {
            Ok(()) => std::process::ExitCode::SUCCESS,
            Err(error) => {
                eprintln!("Error: {error:#}");
                std::process::ExitCode::FAILURE
            }
        }
    })
    .await
}

async fn execute(cli: Cli) -> Result<()> {
    // Resolve only for HTTP commands. Local recovery (`stop`) must work
    // even when the storage owner's health endpoint is unresponsive.
    let client_base_url = || resolve_base_url(cli.server.clone());

    match cli.command.unwrap_or(Command::List { date: None }) {
        Command::Catalog { apply } => {
            let client = DeepBlockClient::new(client_base_url().await?);
            planning::catalog(&client, apply).await?;
        }
        Command::Capacity {
            date,
            through,
            from,
            until,
        } => {
            let client = DeepBlockClient::new(client_base_url().await?);
            planning::capacity(&client, date, through, &from, &until).await?;
        }
        Command::Proposals { command } => {
            let client = DeepBlockClient::new(client_base_url().await?);
            planning::proposals(&client, command).await?;
        }
        Command::Sessions { apply } => {
            let client = DeepBlockClient::new(client_base_url().await?);
            planning::sessions(&client, apply).await?;
        }
        Command::Outcome {
            block_id,
            date,
            actual_duration,
            focus_rating,
            completed,
            interruption_minutes,
            clear_interruption_minutes,
            clear_actual_duration,
            clear_focus_rating,
            clear_completed,
        } => {
            let request = deepblock_server::models::BlockOutcomeRequest {
                actual_duration: if clear_actual_duration {
                    Some(None)
                } else {
                    actual_duration.map(Some)
                },
                interruption_minutes: if clear_interruption_minutes {
                    Some(None)
                } else {
                    interruption_minutes.map(Some)
                },
                focus_rating: if clear_focus_rating {
                    Some(None)
                } else {
                    focus_rating.map(Some)
                },
                completed: if clear_completed {
                    Some(None)
                } else {
                    completed.map(Some)
                },
            };
            if request.actual_duration.is_none()
                && request.interruption_minutes.is_none()
                && request.focus_rating.is_none()
                && request.completed.is_none()
            {
                return Err(anyhow!(text(
                    "Provide feedback or an explicit --clear-* flag",
                    "Indica un resultado o usa una opción --clear-*"
                )));
            }
            let date = date.unwrap_or_else(deepblock_server::models::today_string);
            let client = DeepBlockClient::new(client_base_url().await?);
            let plan = client.outcome(&block_id, &date, &request).await?;
            if cli.json {
                print_json(&plan)?;
            } else {
                print_plan(&plan);
            }
        }
        Command::Storage { command } => {
            use cli::StorageCommand;
            use deepblock_server::{config::DeepBlockPaths, storage};
            let paths = DeepBlockPaths::resolve()?;
            tokio::task::spawn_blocking(move || match command {
                StorageCommand::ExportText { destination } => {
                    storage::export_text_offline(&paths, &destination)
                }
                StorageCommand::Export { destination } => {
                    storage::export_offline(&paths, &destination)
                }
                StorageCommand::Backup { destination } => {
                    storage::backup_offline(&paths, &destination)
                }
                StorageCommand::Import {
                    source,
                    destination,
                } => storage::import_new(&source, &destination),
                StorageCommand::Restore {
                    source,
                    destination,
                } => storage::restore_backup(&source, &destination),
            })
            .await??;
            println!(
                "{}",
                text(
                    "Storage operation completed.",
                    "Operación de almacenamiento completada."
                )
            );
        }
        Command::Tui { date } => {
            if cli.json {
                anyhow::bail!(text(
                    "Use list or replan for JSON output",
                    "Usa list o replan para obtener JSON"
                ));
            }
            tui::run(
                client_base_url().await?,
                date.unwrap_or_else(deepblock_server::models::today_string),
            )
            .await?;
        }
        Command::Transactions { command } => {
            let client = DeepBlockClient::new(client_base_url().await?);
            print_json(&client.transactions(command).await?)?;
        }
        Command::Audit {
            date,
            agent,
            submission_id,
        } => {
            let client = DeepBlockClient::new(client_base_url().await?);
            automation::audit(&client, date, agent, submission_id, cli.json).await?;
        }
        Command::Replan {
            date,
            apply,
            receipt: true,
        } => {
            anyhow::ensure!(
                cli.json,
                "{}",
                text("--receipt requires --json", "--receipt requiere --json")
            );
            let client = DeepBlockClient::new(client_base_url().await?);
            automation::receipt(&client, date, apply).await?;
        }
        Command::Replan {
            date,
            apply,
            receipt: false,
        } => {
            use deepblock_server::models::{ReplanRequest, today_string, validate_date_param};
            let date = date.unwrap_or_else(today_string);
            validate_date_param(&date)?;
            let mut request: ReplanRequest = serde_json::from_reader(std::io::stdin().lock())?;
            if request.operations.is_empty() {
                anyhow::bail!(text("No operations supplied", "Faltan operaciones"));
            }
            let client = DeepBlockClient::new(client_base_url().await?);
            let plan = client.get_plan(Some(&date)).await?;
            if request.base_revision.is_none() {
                request.base_revision = plan.active_revision().cloned();
            }
            let result = if apply {
                if date < today_string() {
                    anyhow::bail!(text(
                        "Past days are read-only",
                        "Los días anteriores son de solo lectura"
                    ));
                }
                // Only the server can recognize an accepted retry before checking
                // a stale base or resolving a block the original batch deleted.
                client.replan(&date, &request).await?
            } else {
                deepblock_server::routes::plans::preview_replan(&plan, request)?
            };
            if cli.json {
                print_json(&result)?;
            } else {
                print_plan(&result);
            }
        }
        Command::List { date } => {
            let client = DeepBlockClient::new(client_base_url().await?);
            let plan = client.get_plan(date.as_deref()).await?;
            if cli.json {
                print_json(&plan)?;
            } else {
                print_plan(&plan);
            }
        }
        Command::Add {
            date,
            label,
            start,
            duration,
            block_type,
        } => {
            let client = DeepBlockClient::new(client_base_url().await?).for_schedule(date)?;
            let plan = client.add_block(label, start, duration, block_type).await?;
            if cli.json {
                print_json(&plan)?;
            } else {
                print_plan(&plan);
            }
        }
        Command::Edit {
            date,
            block_id,
            label,
            start,
            duration,
            block_type,
            status,
            focus_rating,
            actual_duration,
            next_action,
            content_path,
        } => {
            let client = DeepBlockClient::new(client_base_url().await?).for_schedule(date)?;
            let request = deepblock_server::models::UpdateBlockRequest {
                project_id: None,
                goal_id: None,
                label,
                start,
                duration,
                block_type: block_type.as_deref().map(parse_block_type).transpose()?,
                metadata: None,
                focus_rating: focus_rating.map(Some),
                actual_duration: actual_duration.map(Some),
                next_action: next_action.map(Some),
                content_path: content_path.map(Some),
                status: status.as_deref().map(parse_block_status).transpose()?,
                artifacts: None,
                force_revision: false,
            };
            let plan = client.edit_block(&block_id, request).await?;
            if cli.json {
                print_json(&plan)?;
            } else {
                print_plan(&plan);
            }
        }
        Command::Delete { date, block_id } => {
            let client = DeepBlockClient::new(client_base_url().await?).for_schedule(date)?;
            let plan = client.delete_block(&block_id).await?;
            if cli.json {
                print_json(&plan)?;
            } else {
                print_plan(&plan);
            }
        }
        Command::Move {
            date,
            block_id,
            direction,
        } => {
            let client = DeepBlockClient::new(client_base_url().await?).for_schedule(date)?;
            let plan = client.move_block(&block_id, direction).await?;
            if cli.json {
                print_json(&plan)?;
            } else {
                print_plan(&plan);
            }
        }
        Command::Reposition {
            date,
            block_id,
            start,
        } => {
            let client = DeepBlockClient::new(client_base_url().await?).for_schedule(date)?;
            let plan = client.reposition_block(&block_id, start).await?;
            if cli.json {
                print_json(&plan)?;
            } else {
                print_plan(&plan);
            }
        }
        Command::Artifact { date, command } => {
            let client = DeepBlockClient::new(client_base_url().await?).for_schedule(date)?;
            let plan = match command {
                ArtifactCommand::Add { block_id, artifact } => {
                    client.add_artifact(&block_id, artifact).await?
                }
                ArtifactCommand::Remove { block_id, artifact } => {
                    client.remove_artifact(&block_id, artifact).await?
                }
            };
            if cli.json {
                print_json(&plan)?;
            } else {
                print_plan(&plan);
            }
        }
        Command::Revise { reason, copy_mode } => {
            let client = DeepBlockClient::new(client_base_url().await?);
            let plan = client.revise(reason, copy_mode).await?;
            if cli.json {
                print_json(&plan)?;
            } else {
                print_plan(&plan);
            }
        }
        Command::Compare {
            date,
            base,
            compare,
        } => {
            let client = DeepBlockClient::new(client_base_url().await?).for_date(date)?;
            let comparison = client.compare(base, compare).await?;
            if cli.json {
                print_json(&comparison)?;
            } else {
                if spanish() {
                    println!(
                        "Añadidos: {}, eliminados: {}, modificados: {}",
                        comparison.added.len(),
                        comparison.removed.len(),
                        comparison.modified.len()
                    );
                } else {
                    println!("{}", comparison.summary);
                }
            }
        }
        Command::Undo => {
            let client = DeepBlockClient::new(client_base_url().await?);
            let plan = client.undo().await?;
            if cli.json {
                print_json(&plan)?;
            } else {
                print_plan(&plan);
            }
        }
        Command::Redo => {
            let client = DeepBlockClient::new(client_base_url().await?);
            let plan = client.redo().await?;
            if cli.json {
                print_json(&plan)?;
            } else {
                print_plan(&plan);
            }
        }
        Command::Note { command } => {
            let client = DeepBlockClient::new(client_base_url().await?);
            match command {
                NoteCommand::Ensure => {
                    let response = client.ensure_note().await?;
                    if cli.json {
                        print_json(&response)?;
                    } else {
                        println!("{}", response.path);
                    }
                }
                NoteCommand::Show { date } => {
                    let response = client.get_note(date.as_deref()).await?;
                    if cli.json {
                        print_json(&response)?;
                    } else {
                        println!("{}", response.content);
                    }
                }
                NoteCommand::Save {
                    date,
                    content,
                    base_version,
                } => {
                    let response = client
                        .save_note(date.as_deref(), content, base_version)
                        .await?;
                    if cli.json {
                        print_json(&response)?;
                    } else {
                        println!("{}", response.content);
                    }
                }
            }
        }
        Command::Backlog { command } => {
            let client = DeepBlockClient::new(client_base_url().await?);
            let backlog = match command {
                BacklogCommand::List => client.get_backlog().await?,
                BacklogCommand::Details => planning::details(&client).await?,
                BacklogCommand::Add { label } => client.add_backlog_task(label).await?,
                BacklogCommand::Update { task_id, status } => {
                    client.update_backlog_task(&task_id, status).await?
                }
                BacklogCommand::Delete { task_id } => client.delete_backlog_task(&task_id).await?,
            };
            if cli.json {
                print_json(&backlog)?;
            } else {
                print_backlog(&backlog);
            }
        }
        Command::Config { command } => {
            let client = DeepBlockClient::new(client_base_url().await?);
            match command {
                ConfigCommand::Get => {
                    let config = client.get_config().await?;
                    print_json(&config)?;
                }
                ConfigCommand::Set {
                    notifications_enabled,
                    notify_minutes_before,
                    notify_on_block_start,
                    notify_on_block_end,
                } => {
                    if notifications_enabled.is_none()
                        && notify_minutes_before.is_none()
                        && notify_on_block_start.is_none()
                        && notify_on_block_end.is_none()
                    {
                        return Err(anyhow!(text(
                            "config set requires at least one notification flag",
                            "config set requiere al menos una opción de notificación"
                        )));
                    }

                    let config = client
                        .patch_config(deepblock_server::models::ClientConfigUpdate {
                            notifications_enabled,
                            notify_minutes_before,
                            notify_on_block_start,
                            notify_on_block_end,
                            ..Default::default()
                        })
                        .await?;
                    print_json(&config)?;
                }
            }
        }
        Command::Mode { mode } => {
            let client = DeepBlockClient::new(client_base_url().await?);
            let response = if let Some(mode) = mode {
                client.set_mode(mode).await?
            } else {
                client.get_mode().await?
            };
            if cli.json {
                print_json(&response)?;
            } else {
                use deepblock_server::models::InteractionMode;
                let mode = match response.mode {
                    InteractionMode::Focus => text("Focus", "concentración"),
                    InteractionMode::Reflect => text("Reflect", "reflexión"),
                };
                println!("{}: {mode}", text("mode", "modo"));
            }
        }
        Command::Aw { command } => match command {
            AwCommand::Status => activitywatch::print_status(cli.json).await?,
            AwCommand::Doctor => activitywatch::print_doctor(cli.json).await?,
        },
        Command::Serve { host, port } => {
            deepblock_server::serve(host, port).await?;
        }
        Command::Status => {
            let client = DeepBlockClient::new(client_base_url().await?);
            let health = client.health().await?;
            let pid = if cli.server.is_none() {
                read_pid().ok()
            } else {
                None
            };
            if cli.json {
                print_json(&serde_json::json!({
                    "status": health.status,
                    "version": health.version,
                    "capabilities": client.capabilities().await?,
                    "pid": pid,
                }))?;
            } else {
                print_status(&health.status, &health.version, pid);
            }
        }
        Command::Stop => {
            stop_server_process()?;
            if cli.json {
                print_json(&serde_json::json!({ "status": "stopped" }))?;
            } else {
                println!(
                    "{}",
                    text(
                        "server stop signal sent",
                        "Se ha enviado la señal de parada al servidor"
                    )
                );
            }
        }
        Command::RestoreRevision {
            source,
            blocks,
            date,
            apply,
        } => {
            let date = date.unwrap_or_else(deepblock_server::models::today_string);
            deepblock_server::models::validate_date_param(&date)?;
            let client = DeepBlockClient::new(client_base_url().await?);
            let mut plan = client.get_plan(Some(&date)).await?;
            let result = client
                .restore_revision(&plan, &source, &blocks, apply)
                .await?;
            if cli.json {
                print_json(&result)?;
            } else {
                if !apply {
                    println!("{}", text("Preview only", "Solo vista previa"));
                }
                plan.revisions = vec![result];
                print_plan(&plan);
            }
        }
        Command::Review { date } => {
            let client = DeepBlockClient::new(client_base_url().await?).for_date(date)?;
            let review = client.review().await?;
            if cli.json {
                print_json(&review)?;
            } else {
                print_review(&review);
            }
        }
        Command::Check => {
            let client = DeepBlockClient::new(client_base_url().await?);
            let plan = client.audit().await?;
            if cli.json {
                print_json(&plan)?;
            } else {
                print_plan(&plan);
            }
        }
        Command::Open => {
            let client = DeepBlockClient::new(client_base_url().await?);
            if client.health().await.is_err() {
                return Err(anyhow!(text(
                    "server is not reachable; run `deepb serve` or `mise run dev:server` first",
                    "No se puede conectar al servidor. Ejecuta primero `deepb serve` o `mise run dev:server`"
                )));
            }
            client.open_ui()?;
            if cli.json {
                print_json(&serde_json::json!({ "status": "opened", "url": client.ui_url() }))?;
            } else {
                println!("{} {}", text("opened", "Se abrió"), client.ui_url());
            }
        }
    }

    Ok(())
}
