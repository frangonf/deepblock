//! Updates on request. Nothing contacts GitHub until the person asks for a check.
use crate::{DesktopRuntimeState, portability::save_bundle};
use deepblock_server::config::DeepBlockPaths;
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

/// The update offered by the last check, and its verified download.
#[derive(Default)]
pub struct Pending(Mutex<Option<(Update, Option<Vec<u8>>)>>);

#[derive(Serialize)]
pub struct AvailableUpdate {
    version: String,
    notes: Option<String>,
}

fn failed(code: &'static str) -> impl Fn(Error) -> String {
    move |error| {
        tracing::warn!("{code}: {error}");
        code.into()
    }
}

/// Another server would keep running its old version beside the new app.
fn updatable(runtime: &DesktopRuntimeState) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Err("updateUnsupported".into());
    }
    if runtime.embedded_server.is_none() {
        return Err("updateExternalServer".into());
    }
    Ok(())
}

/// Backups stay outside the data directory, so replacing it cannot remove them.
fn backup_path(data_root: &Path, version: &str, now: chrono::DateTime<chrono::Utc>) -> PathBuf {
    data_root.with_file_name("deepblock-backups").join(format!(
        "before-{version}-{}.zip",
        now.format("%Y%m%dT%H%M%SZ")
    ))
}

async fn back_up(base: &str, data_root: &Path, version: &str) -> Result<PathBuf, String> {
    let path = backup_path(data_root, version, chrono::Utc::now());
    let parent = path.parent().ok_or("destination")?;
    std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    save_bundle(base, "export", &path, false).await?;
    Ok(path)
}

#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    runtime: State<'_, DesktopRuntimeState>,
    pending: State<'_, Pending>,
) -> Result<Option<AvailableUpdate>, String> {
    updatable(&runtime)?;
    let update = match app
        .updater()
        .map_err(failed("updateCheckFailed"))?
        .check()
        .await
    {
        // GitHub answers 404 until the first release is published.
        Err(Error::ReleaseNotFound) => None,
        result => result.map_err(failed("updateCheckFailed"))?,
    };
    let available = update.as_ref().map(|update| AvailableUpdate {
        version: update.version.clone(),
        notes: update.body.clone(),
    });
    *pending.0.lock().map_err(|_| "updateCheckFailed")? = update.map(|update| (update, None));
    Ok(available)
}

/// Downloads the offered update and verifies its signature. Changes nothing on disk.
#[tauri::command]
pub async fn update_download(pending: State<'_, Pending>) -> Result<(), String> {
    let update = match &*pending.0.lock().map_err(|_| "updateDownloadFailed")? {
        Some((update, _)) => update.clone(),
        None => return Err("updateNone".into()),
    };
    let package = update
        .download(|_, _| {}, || {})
        .await
        .map_err(failed("updateDownloadFailed"))?;
    *pending.0.lock().map_err(|_| "updateDownloadFailed")? = Some((update, Some(package)));
    Ok(())
}

/// Saves a backup, replaces the app and restarts it. Stops at the first failure.
#[tauri::command]
pub async fn update_install(
    app: AppHandle,
    runtime: State<'_, DesktopRuntimeState>,
    pending: State<'_, Pending>,
) -> Result<(), String> {
    updatable(&runtime)?;
    let (update, package) = match &*pending.0.lock().map_err(|_| "updateInstallFailed")? {
        Some((update, Some(package))) => (update.clone(), package.clone()),
        _ => return Err("updateNone".into()),
    };
    let backup_failed = |error: String| {
        tracing::warn!("updateBackupFailed: {error}");
        "updateBackupFailed".to_string()
    };
    let paths = DeepBlockPaths::resolve().map_err(|error| backup_failed(error.to_string()))?;
    let backup = back_up(&runtime.api_base_url, &paths.data_root, &update.version)
        .await
        .map_err(backup_failed)?;
    tracing::info!("saved {} before updating", backup.display());
    tokio::task::spawn_blocking(move || update.install(package))
        .await
        .map_err(|error| error.to_string())?
        .map_err(failed("updateInstallFailed"))?;
    app.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::EmbeddedServerTarget;

    #[test]
    fn backups_sit_beside_the_data_directory() {
        let now = "2026-12-23T09:30:00Z".parse().expect("time");
        assert_eq!(
            backup_path(Path::new("/home/me/.local/share/deepblock"), "1.0.0", now),
            Path::new("/home/me/.local/share/deepblock-backups/before-1.0.0-20261223T093000Z.zip")
        );
    }

    #[test]
    fn updates_need_a_mac_and_the_built_in_server() {
        let runtime = |embedded_server| DesktopRuntimeState {
            api_base_url: "http://127.0.0.1:5605".into(),
            embedded_server,
        };
        let embedded = runtime(Some(EmbeddedServerTarget {
            host: "127.0.0.1".into(),
            port: 5605,
        }));
        if cfg!(target_os = "macos") {
            assert_eq!(updatable(&embedded), Ok(()));
            assert_eq!(
                updatable(&runtime(None)),
                Err("updateExternalServer".into())
            );
        } else {
            assert_eq!(updatable(&embedded), Err("updateUnsupported".into()));
        }
    }

    #[test]
    fn a_backup_is_complete_or_reported() {
        use std::io::{Read, Write};
        let serve = |reply: &'static str| {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("listener");
            let base = format!("http://{}", listener.local_addr().expect("address"));
            let server = std::thread::spawn(move || {
                let (mut stream, _) = listener.accept().expect("request");
                let mut request = [0; 2048];
                let count = stream.read(&mut request).expect("read");
                stream.write_all(reply.as_bytes()).expect("reply");
                String::from_utf8_lossy(&request[..count]).into_owned()
            });
            (base, server)
        };
        let home = tempfile::tempdir().expect("home");
        let data = home.path().join("deepblock");

        let (base, server) = serve("HTTP/1.1 200 OK\r\ncontent-length: 4\r\n\r\nplan");
        let path = tauri::async_runtime::block_on(back_up(&base, &data, "1.0.0")).expect("backup");
        assert!(
            server
                .join()
                .expect("server")
                .starts_with("GET /storage/export ")
        );
        assert_eq!(std::fs::read(&path).expect("file"), b"plan");
        assert_eq!(
            path.parent(),
            Some(home.path().join("deepblock-backups").as_path())
        );

        let folder = home.path().join("deepblock-backups");
        for reply in [
            "HTTP/1.1 500 Error\r\ncontent-length: 2\r\n\r\nno",
            "HTTP/1.1 200 OK\r\ncontent-length: 9\r\n\r\ncut",
        ] {
            let (base, server) = serve(reply);
            assert!(tauri::async_runtime::block_on(back_up(&base, &data, "2.0.0")).is_err());
            server.join().expect("server");
            assert_eq!(std::fs::read_dir(&folder).expect("folder").count(), 1);
        }
    }

    /// The key and rules shipped in the app accept only a package signed for the announced version.
    #[test]
    fn the_shipped_configuration_requires_signed_versions_over_https() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("configuration");
        let updater = &config["plugins"]["updater"];
        assert_eq!(updater["requireSignedVersion"], true);
        assert!(updater["allowDowngrades"].is_null());
        assert!(
            updater["pubkey"]
                .as_str()
                .is_some_and(|key| !key.is_empty())
        );
        assert_eq!(
            updater["endpoints"],
            serde_json::json!([
                "https://github.com/frangonf/deepblock/releases/latest/download/latest.json"
            ])
        );
    }
}
