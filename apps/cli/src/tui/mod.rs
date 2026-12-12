//! Terminal session. Keep the same generation-bound client from load to save.
mod planner;
mod recovery;
mod view;

use crate::client::DeepBlockClient;
use anyhow::{Result, anyhow, ensure};
use deepblock_server::{
    messages::text,
    models::{DayPlan, validate_date_param},
};
use planner::{Action, Planner};
use ratatui::{
    DefaultTerminal,
    crossterm::event::{self, Event, KeyEventKind},
};
use std::{
    future::Future,
    io::{self, IsTerminal},
    time::Duration,
};

struct Restore;
impl Drop for Restore {
    fn drop(&mut self) {
        ratatui::restore();
    }
}

pub async fn run(url: String, date: String) -> Result<()> {
    validate_date_param(&date)?;
    ensure!(
        io::stdin().is_terminal() && io::stdout().is_terminal(),
        "{}",
        text(
            "Use an interactive terminal for deepb tui",
            "Abre deepb tui en un terminal interactivo"
        )
    );
    let _guard = Restore;
    let mut terminal = ratatui::try_init()?;
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let mut term = signal(SignalKind::terminate())?;
        let mut hangup = signal(SignalKind::hangup())?;
        let mut interrupt = signal(SignalKind::interrupt())?;
        tokio::select! {
            result=session(&mut terminal,&url,date)=>result,
            _=term.recv()=>Ok(()),
            _=hangup.recv()=>Ok(()),
            _=interrupt.recv()=>Ok(()),
        }
    }
    #[cfg(not(unix))]
    session(&mut terminal, &url, date).await
}

async fn load(url: &str, date: &str) -> Result<(DeepBlockClient, Planner)> {
    validate_date_param(date)?;
    let client = DeepBlockClient::new(url.to_owned());
    let plan = client.get_plan(Some(date)).await?;
    ensure!(
        plan.date == date,
        "{}",
        text("Wrong day returned", "El servidor devolvió otro día")
    );
    Ok((client, Planner::new(plan)?))
}

// A submitted batch stays frozen until its acknowledgement. Never queue
// keystrokes to be applied to a different day after a slow request.
async fn wait<T>(
    terminal: &mut DefaultTerminal,
    p: &Planner,
    message: &str,
    work: impl Future<Output = Result<T>>,
) -> Result<T> {
    let pending = tokio::time::timeout(Duration::from_secs(12), work);
    tokio::pin!(pending);
    terminal.draw(|frame| view::draw(frame, p, Some(message)))?;
    loop {
        tokio::select! {
            result = &mut pending => return result.map_err(|_| anyhow!(text(
                "Timed out. Check saved plan before retrying",
                "Tiempo agotado. Comprueba el plan guardado antes de reintentar"
            )))?,
            _ = tokio::time::sleep(Duration::from_millis(40)) => {
                let mut resized = false;
                while event::poll(Duration::ZERO)? {
                    resized |= matches!(event::read()?, Event::Resize(..));
                }
                if resized {
                    terminal.draw(|frame| view::draw(frame, p, Some(message)))?;
                }
            }
        }
    }
}

async fn session(terminal: &mut DefaultTerminal, url: &str, date: String) -> Result<()> {
    let loading = text("Loading…", "Cargando…");
    let empty = Planner::new(DayPlan::new(&date))?;
    let (mut client, mut planner) = wait(terminal, &empty, loading, load(url, &date)).await?;
    let mut journal = recovery::Journal::open(client.generation(), &mut planner).ok();
    let mut redraw = true;
    loop {
        if redraw {
            terminal.draw(|frame| view::draw(frame, &planner, None))?;
            redraw = false;
        }
        if !event::poll(Duration::ZERO)? {
            tokio::time::sleep(Duration::from_millis(24)).await;
            continue;
        }
        let key = match event::read()? {
            Event::Resize(..) => {
                redraw = true;
                continue;
            }
            Event::Key(k) if k.kind == KeyEventKind::Press => k,
            _ => continue,
        };
        redraw = true;
        let before = planner.operations.len();
        match planner.handle(key) {
            Err(e) => planner.message = e.to_string(),
            Ok(Action::Stay) => {
                if before != planner.operations.len()
                    && !journal
                        .as_ref()
                        .is_some_and(|j| j.persist(&planner).is_ok())
                {
                    planner.message = recovery::warning().to_owned();
                }
            }
            Ok(Action::Quit) => {
                if planner.dirty()
                    && let Some(j) = journal
                {
                    j.clear()?;
                }
                return Ok(());
            }
            Ok(Action::Load(next)) => {
                match wait(terminal, &planner, loading, load(url, &next)).await {
                    Ok(loaded) => {
                        if planner.dirty()
                            && let Some(j) = &journal
                            && j.clear().is_err()
                        {
                            planner.message = recovery::warning().to_owned();
                            continue;
                        }
                        drop(journal.take());
                        (client, planner) = loaded;
                        journal = recovery::Journal::open(client.generation(), &mut planner).ok();
                    }
                    Err(e) => planner.message = e.to_string(),
                }
            }
            Ok(Action::Save) => {
                let request = planner.request();
                let result = wait(
                    terminal,
                    &planner,
                    text("Saving…", "Guardando…"),
                    client.replan(&planner.plan.date, &request),
                )
                .await;
                match result.and_then(Planner::new) {
                    Ok(mut saved) => {
                        saved.selected = planner
                            .selected
                            .min(saved.revision().blocks.len().saturating_sub(1));
                        saved.message = text("Revision saved", "Revisión guardada").to_owned();
                        if let Some(j) = &journal
                            && j.clear().is_err()
                        {
                            saved.message = text(
                                "Saved. Could not clear recovery file.",
                                "Guardado. No se pudo borrar el archivo de recuperación.",
                            )
                            .into();
                        }
                        planner = saved;
                    }
                    Err(e) => {
                        let stale = e
                            .downcast_ref::<reqwest::Error>()
                            .and_then(|e| e.status())
                            .is_some_and(|s| s.as_u16() == 409);
                        planner.message = if stale {
                            text(
                                "Plan changed. Draft kept. Press r to review reload options.",
                                "El plan cambió. Borrador conservado. Pulsa r para recargar.",
                            )
                            .to_owned()
                        } else {
                            format!("{} {e}", text("Draft kept.", "Borrador conservado."))
                        };
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests;
