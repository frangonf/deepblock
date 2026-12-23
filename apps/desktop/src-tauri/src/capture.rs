//! One opt-in, session-scoped shortcut. Never expose a general key registry to JS.
use tauri::{Emitter, Manager, WebviewWindow, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcut, ShortcutState};

const ACCELERATOR: &str = "CommandOrControl+Shift+Space";

pub fn install(app: &tauri::AppHandle) {
    #[cfg(target_os = "linux")]
    if std::env::var("XDG_SESSION_TYPE")
        .is_ok_and(|session| session.eq_ignore_ascii_case("wayland"))
    {
        return;
    }
    if let Err(error) = app.plugin(tauri_plugin_global_shortcut::Builder::new().build()) {
        tracing::warn!("Desktop shortcut unavailable: {error}");
    }
}

#[tauri::command]
pub async fn capture_shortcut(window: WebviewWindow, enabled: Option<bool>) -> Result<bool, ()> {
    if window.label() != "main" {
        return Err(());
    }
    let registry = window.try_state::<GlobalShortcut<Wry>>().ok_or(())?;
    let registered = registry.is_registered(ACCELERATOR);
    match enabled {
        Some(true) if !registered => registry
            .on_shortcut(ACCELERATOR, |app, _, event| {
                if event.state == ShortcutState::Pressed {
                    super::show_main_window(app);
                    if let Some(window) = app.get_webview_window("main") {
                        let _ = window.emit("deepblock-quick-capture", ());
                    }
                }
            })
            .map_err(|_| ())?,
        Some(false) if registered => registry.unregister(ACCELERATOR).map_err(|_| ())?,
        _ => {}
    }
    Ok(registry.is_registered(ACCELERATOR))
}
