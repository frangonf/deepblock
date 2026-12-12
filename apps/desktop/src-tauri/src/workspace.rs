//! Explicit workspace focus. Never move or close windows.
use deepblock_server::models::Block;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

const ERROR: &str = "workspaceFailed";
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Default)]
pub struct Switches(Mutex<Option<Switch>>);
struct Switch {
    previous: u8,
    target: u8,
    generation: String,
    at: Instant,
}

fn number(name: &str) -> Result<u8> {
    let value = name.parse::<u8>().map_err(|_| ERROR)?;
    if value == 0 || value > 99 || value.to_string() != name {
        return Err(ERROR);
    }
    Ok(value)
}

fn allowed_undo(last: &Switch, actual: u8, generation: &str) -> bool {
    last.target == actual
        && generation == last.generation
        && last.at.elapsed() < Duration::from_secs(900)
}

async fn adapter(params: &[&str]) -> Result<String> {
    let program = if cfg!(target_os = "macos") {
        "/opt/homebrew/bin/aerospace"
    } else if cfg!(target_os = "linux") && std::env::var_os("SWAYSOCK").is_some() {
        "/usr/bin/swaymsg"
    } else {
        return Err(ERROR);
    };
    let output = tokio::time::timeout(
        Duration::from_secs(2),
        tokio::process::Command::new(program)
            .args(params)
            .kill_on_drop(true)
            .output(),
    )
    .await
    .map_err(|_| ERROR)?
    .map_err(|_| ERROR)?;
    if !output.status.success() || output.stdout.len() > 65536 {
        return Err(ERROR);
    }
    String::from_utf8(output.stdout).map_err(|_| ERROR)
}

fn sway_current(text: &str) -> Result<u8> {
    let data: Vec<serde_json::Value> = serde_json::from_str(text).map_err(|_| ERROR)?;
    let mut active = data.iter().filter(|v| v["focused"] == true);
    let name = active
        .next()
        .and_then(|v| v["name"].as_str())
        .ok_or(ERROR)?;
    if active.next().is_some() {
        return Err(ERROR);
    }
    number(name)
}

async fn focused() -> Result<u8> {
    if cfg!(target_os = "macos") {
        number(adapter(&["list-workspaces", "--focused"]).await?.trim())
    } else {
        sway_current(&adapter(&["-r", "-t", "get_workspaces"]).await?)
    }
}

async fn switch(target: u8) -> Result<()> {
    let name = target.to_string();
    number(&name)?;
    if cfg!(target_os = "macos") {
        adapter(&["workspace", &name]).await?;
    } else {
        adapter(&["--", "workspace", "--no-auto-back-and-forth", &name]).await?;
    }
    if focused().await? != target {
        return Err(ERROR);
    }
    Ok(())
}

#[tauri::command]
pub async fn workspace_focus(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, Switches>,
    generation: String,
    block: Option<Block>,
    target: Option<u8>,
) -> Result<u8> {
    if window.label() != "main" || generation.is_empty() {
        return Err(ERROR);
    }
    let mut last = state.0.try_lock().map_err(|_| ERROR)?;
    match (target, block) {
        (Some(target), Some(block)) => {
            if last
                .as_ref()
                .is_some_and(|s| s.at.elapsed() < Duration::from_secs(30))
            {
                return Err(ERROR);
            }
            let previous = focused().await?;
            if previous == target
                || crate::assistance::current(&app, &generation, &block)
                    .await
                    .is_none()
                || focused().await? != previous
            {
                return Err(ERROR);
            }
            switch(target).await?;
            *last = Some(Switch {
                previous,
                target,
                generation,
                at: Instant::now(),
            });
            Ok(previous)
        }
        (None, None) => {
            let action = last.as_ref().ok_or(ERROR)?;
            if !allowed_undo(action, focused().await?, &generation) {
                *last = None;
                return Err(ERROR);
            }
            let previous = action.previous;
            switch(previous).await?;
            *last = None;
            Ok(previous)
        }
        _ => Err(ERROR),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_ambiguous_names_and_respect_override() {
        assert_eq!(sway_current(r#"[{"name":"2","focused":true}]"#).unwrap(), 2);
        assert!(
            sway_current(r#"[{"name":"2","focused":true},{"name":"3","focused":true}]"#).is_err()
        );
        for name in ["", "foo", "02", "3: docs", "0", "100", "3, exit"] {
            assert!(number(name).is_err());
        }
        let mut action = Switch {
            previous: 1,
            target: 2,
            generation: "a".into(),
            at: Instant::now(),
        };
        assert!(allowed_undo(&action, 2, "a"));
        assert!(!allowed_undo(&action, 3, "a"));
        assert!(!allowed_undo(&action, 2, "b"));
        action.at -= Duration::from_secs(901);
        assert!(!allowed_undo(&action, 2, "a"));
    }
}
