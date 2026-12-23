//! Dormant until local desktop consent. No HTTP endpoint or planning connection.
use chrono::Utc;
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{Manager, State};
use uuid::Uuid;

const ERROR: &str = "recordingFailed";
const INTERVAL: Duration = Duration::from_secs(15);
// Keep in step with the sources in scripts/work-context.ts.
const SOURCES: [&str; 9] = [
    "git", "tmux", "ssh", "nvim", "vscode", "browser", "github", "gitlab", "agent",
];
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Clone, Default)]
pub struct Recorder(Arc<Mutex<Inner>>);

#[derive(Default)]
struct Inner {
    session: Option<Session>,
    fault: bool,
}

struct Session {
    id: String,
    generation: String,
    excluded: Vec<String>,
    days: u8,
    contextual: String,
    started: Instant,
    sequence: i64,
    paused: bool,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum Control {
    Start {
        excluded: Vec<String>,
        days: u8,
        #[serde(default)]
        contextual: String,
    },
    Forget {
        first: i64,
        last: i64,
    },
    Pause,
    Resume,
    Stop,
    Erase,
    Map {
        sample: i64,
        project: Option<String>,
    },
}

#[derive(Serialize)]
pub struct Status {
    supported: bool,
    state: &'static str,
}

#[derive(Serialize)]
pub struct Sample {
    id: i64,
    session: String,
    sequence: i64,
    elapsed: i64,
    at: i64,
    app: Option<String>,
    workspace: Option<u32>,
    project: Option<String>,
    mapped_at: Option<i64>,
}

#[derive(Debug, PartialEq)]
struct Foreground {
    app: String,
    workspace: Option<u32>,
}

#[cfg(test)]
impl From<&str> for Foreground {
    fn from(app: &str) -> Self {
        Self {
            app: app.into(),
            workspace: Some(0),
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Hint {
    at: i64,
    app: String,
    source: String,
    alias: String,
    surface: String,
}

impl Hint {
    fn resolve(self, app: &str, now: i64, elapsed: Duration) -> Option<String> {
        let age = now.checked_sub(self.at)?;
        if self.app != app
            || !(0..=10000).contains(&age)
            || age as u128 > elapsed.as_millis()
            || !SOURCES.contains(&self.source.as_str())
            || [&self.alias, &self.surface].iter().any(|v| {
                v.is_empty()
                    || v.len() > 48
                    || !v
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
            })
        {
            return None;
        }
        Some(format!(
            "{app} · {} · {} · {}",
            self.source, self.surface, self.alias
        ))
    }
}

/// Each source owns one file. The newest valid hint for the foreground app wins.
fn current_hint(
    directory: &std::path::Path,
    app: &str,
    now: i64,
    elapsed: Duration,
) -> Option<String> {
    SOURCES
        .iter()
        .filter_map(|source| {
            let file = directory.join(format!("context-{source}.json"));
            let info = file.symlink_metadata().ok()?;
            if !info.is_file() || info.len() > 2048 {
                return None;
            }
            let hint: Hint = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
            if hint.source != *source {
                return None;
            }
            Some((hint.at, hint.resolve(app, now, elapsed)?))
        })
        .max_by_key(|(at, _)| *at)
        .map(|(_, name)| name)
}

fn supported() -> bool {
    cfg!(target_os = "macos")
        || (cfg!(target_os = "linux")
            && std::env::var_os("DISPLAY").is_some()
            && std::env::var_os("WAYLAND_DISPLAY").is_none()
            && std::path::Path::new("/usr/bin/xprop").is_file())
}

fn database(path: &std::path::Path) -> Result<Connection> {
    std::fs::create_dir_all(path).map_err(|_| ERROR)?;
    let file = path.join("observations.sqlite3");
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        std::fs::OpenOptions::new()
            .append(true)
            .create(true)
            .mode(0o600)
            .open(&file)
            .map_err(|_| ERROR)?;
    }
    let db = Connection::open(file).map_err(|_| ERROR)?;
    db.busy_timeout(Duration::from_millis(250))
        .map_err(|_| ERROR)?;
    db.execute_batch(
        "PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS samples(
          id INTEGER PRIMARY KEY AUTOINCREMENT, generation TEXT NOT NULL, session TEXT NOT NULL,
          sequence INTEGER NOT NULL, elapsed INTEGER NOT NULL, at INTEGER NOT NULL, app TEXT,
          UNIQUE(session,sequence));
        CREATE INDEX IF NOT EXISTS samples_time ON samples(at);
        CREATE TABLE IF NOT EXISTS mappings (
          generation TEXT NOT NULL, app TEXT NOT NULL, workspace INTEGER NOT NULL,
          project TEXT NOT NULL, mapped_at INTEGER NOT NULL, PRIMARY KEY(generation,app,workspace));",
    )
    .map_err(|_| ERROR)?;
    if db
        .pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))
        .map_err(|_| ERROR)?
        == 0
    {
        db.execute_batch(
            "BEGIN IMMEDIATE; ALTER TABLE samples ADD COLUMN workspace INTEGER;
            PRAGMA user_version=1; COMMIT;",
        )
        .map_err(|_| ERROR)?;
    }
    if db
        .pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))
        .map_err(|_| ERROR)?
        == 1
    {
        db.execute_batch("BEGIN IMMEDIATE; ALTER TABLE samples ADD COLUMN days INTEGER NOT NULL DEFAULT 7; PRAGMA user_version=2; COMMIT;").map_err(|_|ERROR)?;
    }
    db.execute(
        "DELETE FROM samples WHERE at + days * 86400000 <= ?1",
        [Utc::now().timestamp_millis()],
    )
    .map_err(|_| ERROR)?;
    Ok(db)
}

fn read(db: &Connection, generation: &str, from: i64, until: i64) -> Result<Vec<Sample>> {
    if !(1..=26 * 3600000).contains(&until.saturating_sub(from)) {
        return Err(ERROR);
    }
    let mut statement = db
        .prepare(
            "SELECT s.id,s.session,s.sequence,s.elapsed,s.at,s.app,s.workspace,m.project,m.mapped_at
        FROM samples s LEFT JOIN mappings m ON m.generation=s.generation AND m.app=s.app
          AND m.workspace=coalesce(s.workspace,-1)
        WHERE s.generation=?1 AND at>=?2 AND at<?3 ORDER BY at,id LIMIT 6500",
        )
        .map_err(|_| ERROR)?;
    statement
        .query_map(params![generation, from, until], |row| {
            Ok(Sample {
                id: row.get(0)?,
                session: row.get(1)?,
                sequence: row.get(2)?,
                elapsed: row.get(3)?,
                at: row.get(4)?,
                app: row.get(5)?,
                workspace: row.get(6)?,
                project: row.get(7)?,
                mapped_at: row.get(8)?,
            })
        })
        .map_err(|_| ERROR)?
        .collect::<rusqlite::Result<_>>()
        .map_err(|_| ERROR)
}

impl Inner {
    fn status(&self) -> Status {
        let state = match &self.session {
            _ if self.fault => "unavailable",
            None => "off",
            Some(session) if session.paused => "paused",
            Some(session) if session.sequence == 0 => "starting",
            Some(_) => "recording",
        };
        Status {
            supported: supported(),
            state,
        }
    }

    fn apply(
        &mut self,
        control: Control,
        generation: String,
        path: &std::path::Path,
    ) -> Result<()> {
        if !matches!(control, Control::Map { .. }) {
            self.fault = false;
        }
        match control {
            Control::Map { sample, project } => {
                let db = database(path)?;
                let (app,workspace):(String,i64)=db.query_row("SELECT app,coalesce(workspace,-1) FROM samples WHERE id=?1 AND generation=?2 AND app IS NOT NULL",params![sample,generation],|row|Ok((row.get(0)?,row.get(1)?))).map_err(|_|ERROR)?;
                if let Some(project) = project {
                    if project.is_empty() || project.len() > 256 {
                        return Err(ERROR);
                    }
                    db.execute("INSERT OR REPLACE INTO mappings(generation,app,workspace,project,mapped_at)
                    VALUES (?1,?2,?3,?4,?5)",params![generation,app,workspace,project,Utc::now().timestamp_millis()]).map_err(|_|ERROR)?;
                } else {
                    db.execute(
                        "DELETE FROM mappings WHERE generation=?1 AND app=?2 AND workspace=?3",
                        params![generation, app, workspace],
                    )
                    .map_err(|_| ERROR)?;
                }
            }
            Control::Forget { first, last } => {
                if first > last {
                    return Err(ERROR);
                }
                database(path)?
                    .execute(
                        "DELETE FROM samples WHERE generation=?1 AND at BETWEEN ?2 AND ?3",
                        params![generation, first, last],
                    )
                    .map_err(|_| ERROR)?;
            }
            Control::Start {
                excluded,
                days,
                contextual,
            } => {
                if contextual.len() > 256 {
                    return Err(ERROR);
                }
                if !(1..=7).contains(&days) {
                    return Err(ERROR);
                }
                if generation.is_empty()
                    || self.session.is_some()
                    || excluded.len() > 100
                    || excluded.iter().any(|name| name.len() > 256)
                {
                    return Err(ERROR);
                }
                database(path)?;
                self.session = Some(Session {
                    id: Uuid::new_v4().to_string(),
                    generation,
                    days,
                    contextual,
                    started: Instant::now(),
                    sequence: 0,
                    paused: false,
                    excluded: excluded
                        .into_iter()
                        .map(|name| name.trim().to_lowercase())
                        .collect(),
                });
            }
            Control::Pause | Control::Resume => {
                let session = self
                    .session
                    .as_mut()
                    .filter(|s| s.generation == generation)
                    .ok_or(ERROR)?;
                session.paused = matches!(control, Control::Pause);
                // Changing the epoch invalidates any in-flight observation.
                session.id = Uuid::new_v4().to_string();
                session.started = Instant::now();
                session.sequence = 0;
            }
            Control::Stop => self.session = None,
            Control::Erase => {
                self.session = None;
                database(path)?
                    .execute_batch(
                        "BEGIN IMMEDIATE; DELETE FROM samples; DELETE FROM mappings; COMMIT;",
                    )
                    .map_err(|_| ERROR)?;
            }
        }
        Ok(())
    }

    fn append(
        &mut self,
        path: &std::path::Path,
        epoch: &str,
        app: Option<Foreground>,
    ) -> Result<()> {
        let Some(session) = self.session.as_mut().filter(|s| !s.paused && s.id == epoch) else {
            return Ok(());
        };
        session.sequence += 1;
        self.fault = app.is_none();
        let observation = app.filter(|item| !session.excluded.contains(&item.app.to_lowercase()));
        let observation = observation.and_then(|mut source| {
            if !session.contextual.is_empty()
                && session.contextual.eq_ignore_ascii_case(&source.app)
            {
                let now = Utc::now().timestamp_millis();
                source.app = current_hint(path, &source.app, now, session.started.elapsed())?;
            }
            Some(source)
        });
        let name = observation.as_ref().map(|item| &item.app);
        let workspace = observation.as_ref().and_then(|item| item.workspace);
        database(path)?
            .execute(
                "INSERT INTO samples(generation,session,sequence,elapsed,at,app,workspace,days)
          VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
                params![
                    session.generation,
                    session.id,
                    session.sequence,
                    session.started.elapsed().as_millis() as i64,
                    Utc::now().timestamp_millis(),
                    name,
                    workspace,
                    session.days
                ],
            )
            .map_err(|_| ERROR)?;
        Ok(())
    }
}

#[tauri::command]
pub fn recording_status(recorder: State<'_, Recorder>) -> Result<Status> {
    Ok(recorder.0.lock().map_err(|_| ERROR)?.status())
}

#[tauri::command]
pub async fn recording_samples(
    app: tauri::AppHandle,
    generation: String,
    from: i64,
    until: i64,
) -> Result<Vec<Sample>> {
    let path = app.path().app_local_data_dir().map_err(|_| ERROR)?;
    tokio::task::spawn_blocking(move || read(&database(&path)?, &generation, from, until))
        .await
        .map_err(|_| ERROR)?
}

#[tauri::command]
pub async fn recording_control(
    app: tauri::AppHandle,
    recorder: State<'_, Recorder>,
    control: Control,
    generation: String,
) -> Result<Status> {
    let path = app.path().app_local_data_dir().map_err(|_| ERROR)?;
    let recorder = recorder.inner().clone();
    let start = matches!(control, Control::Start { .. } | Control::Resume);
    if start && !supported() {
        return Err(ERROR);
    }
    tokio::task::spawn_blocking(move || {
        let mut inner = recorder.0.lock().map_err(|_| ERROR)?;
        inner.apply(control, generation, &path)?;
        if let Some(session) = inner.session.as_ref().filter(|_| start) {
            tauri::async_runtime::spawn(sample_loop(recorder.clone(), path, session.id.clone()));
        }
        Ok(inner.status())
    })
    .await
    .map_err(|_| ERROR)?
}

async fn sample_loop(recorder: Recorder, path: PathBuf, epoch: String) {
    loop {
        let active = recorder.0.lock().is_ok_and(|inner| {
            inner
                .session
                .as_ref()
                .is_some_and(|s| !s.paused && s.id == epoch)
        });
        if !active {
            return;
        }
        let name = tokio::time::timeout(Duration::from_secs(3), foreground())
            .await
            .ok()
            .flatten();
        let shared = recorder.clone();
        let key = epoch.clone();
        let root = path.clone();
        let result = tokio::task::spawn_blocking(move || {
            if let Ok(mut inner) = shared.0.lock()
                && inner.append(&root, &key, name).is_err()
            {
                inner.fault = true;
                inner.session = None;
                return false;
            }
            true
        })
        .await;
        if !matches!(result, Ok(true)) {
            return;
        }
        tokio::time::sleep(INTERVAL).await;
    }
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
async fn output(program: &str, args: &[&str]) -> Option<String> {
    let result = tokio::process::Command::new(program)
        .args(args)
        .kill_on_drop(true)
        .output()
        .await
        .ok()?;
    if !result.status.success() || result.stdout.len() > 4096 {
        return None;
    }
    Some(String::from_utf8(result.stdout).ok()?.trim().to_owned())
}

#[cfg(target_os = "linux")]
async fn foreground() -> Option<Foreground> {
    // Only affirmative hints suppress the observation. Missing logind is common on X11.
    if let Some(hints) = output(
        "/usr/bin/loginctl",
        &[
            "show-session",
            "self",
            "--property=LockedHint",
            "--property=IdleHint",
        ],
    )
    .await
        && hints
            .lines()
            .any(|line| matches!(line, "LockedHint=yes" | "IdleHint=yes"))
    {
        return None;
    }
    let root = output(
        "/usr/bin/xprop",
        &[
            "-root",
            "-f",
            "_NET_ACTIVE_WINDOW",
            "32x",
            "_NET_ACTIVE_WINDOW",
        ],
    )
    .await?;
    let id = root.split_whitespace().last()?;
    u32::from_str_radix(id.strip_prefix("0x")?, 16)
        .ok()
        .filter(|value| *value != 0)?;
    let value = output(
        "/usr/bin/xprop",
        &["-id", id, "WM_CLASS", "_NET_WM_DESKTOP"],
    )
    .await?;
    let mut lines = value.lines();
    let class = lines.next()?.rsplit_once(", \"")?.1.strip_suffix('"')?;
    let workspace = lines
        .next()
        .and_then(|line| line.split_once(" = "))
        .and_then(|(_, value)| value.parse::<u32>().ok())
        .filter(|id| *id < 4096);
    (!class.is_empty() && class.len() <= 256).then(|| Foreground {
        app: class.to_string(),
        workspace,
    })
}

#[cfg(target_os = "macos")]
async fn foreground() -> Option<Foreground> {
    let name=output("/usr/bin/osascript",&["-l","JavaScript","-e",
        "ObjC.import('AppKit'); $.NSWorkspace.sharedWorkspace.frontmostApplication.bundleIdentifier.js"]).await?;
    (!name.is_empty() && name.len() <= 256 && name != "undefined").then_some(Foreground {
        app: name,
        workspace: None,
    })
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
async fn foreground() -> Option<Foreground> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(target_os = "linux")]
    #[tokio::test]
    #[ignore = "requires an isolated Xvfb display with the DeepBlock test window"]
    async fn synthetic_x11_foreground() {
        assert_eq!(
            foreground().await,
            Some(Foreground {
                app: "Xmessage".into(),
                workspace: Some(2)
            })
        );
    }

    #[test]
    fn hints_only_refine_a_fresh_visible_surface() {
        let resolve = |app: &str, source: &str, surface: &str, alias: &str, at: i64| {
            Hint {
                at,
                app: app.into(),
                source: source.into(),
                surface: surface.into(),
                alias: alias.into(),
            }
            .resolve("kitty", 20000, Duration::from_secs(8))
        };
        assert_ne!(
            resolve("kitty", "ssh", "tmux1", "home", 19000).unwrap(),
            resolve("kitty", "ssh", "tmux2", "work", 19000).unwrap()
        );
        for at in [0, 11000, 21000] {
            assert!(resolve("kitty", "ssh", "pane", "work", at).is_none());
        }
        assert!(resolve("browser", "github", "tab", "review", 19000).is_none());
        assert!(resolve("kitty", "git", "shell", "/private/path", 19000).is_none());
    }

    #[test]
    fn each_source_keeps_its_own_hint() {
        let dir = tempfile::tempdir().unwrap();
        let write = |file: &str, source: &str, app: &str, at: i64| {
            let hint = serde_json::json!({
                "at": at, "app": app, "source": source, "alias": "work", "surface": "main",
            });
            std::fs::write(
                dir.path().join(format!("context-{file}.json")),
                hint.to_string(),
            )
            .unwrap();
        };
        let resolve = |app: &str| current_hint(dir.path(), app, 20000, Duration::from_secs(8));
        assert_eq!(resolve("kitty"), None);
        write("browser", "browser", "Chromium", 18000);
        write("tmux", "tmux", "kitty", 19000);
        assert_eq!(
            resolve("Chromium").unwrap(),
            "Chromium · browser · main · work"
        );
        assert_eq!(resolve("kitty").unwrap(), "kitty · tmux · main · work");
        // The newest valid hint wins. Stale, damaged and mislabeled files are skipped.
        write("nvim", "nvim", "kitty", 19500);
        assert_eq!(resolve("kitty").unwrap(), "kitty · nvim · main · work");
        write("nvim", "nvim", "kitty", 1000);
        write("git", "agent", "kitty", 19900);
        std::fs::write(dir.path().join("context-ssh.json"), "{").unwrap();
        assert_eq!(resolve("kitty").unwrap(), "kitty · tmux · main · work");
    }

    #[test]
    fn consent_exclusion_epoch_and_deletion() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_path_buf();
        let mut state = Inner::default();
        assert_eq!(state.status().state, "off");
        state
            .apply(
                Control::Start {
                    excluded: vec!["Private".into()],
                    days: 1,
                    contextual: String::new(),
                },
                "one".into(),
                &path,
            )
            .unwrap();
        let old = state.session.as_ref().unwrap().id.clone();
        state.append(&path, &old, Some("private".into())).unwrap();
        state.apply(Control::Pause, "one".into(), &path).unwrap();
        state.append(&path, &old, Some("hidden".into())).unwrap();
        state.apply(Control::Resume, "one".into(), &path).unwrap();
        state.append(&path, &old, Some("late".into())).unwrap();
        let new = state.session.as_ref().unwrap().id.clone();
        state.append(&path, &new, Some("Editor".into())).unwrap();
        let now = Utc::now().timestamp_millis();
        let samples = |generation| {
            read(
                &database(&path).unwrap(),
                generation,
                now - 10000,
                now + 10000,
            )
            .unwrap()
        };
        let rows = samples("one");
        assert_eq!(rows.len(), 2);
        assert!(rows[0].app.is_none());
        assert_eq!(rows[1].app.as_deref(), Some("Editor"));
        assert!(samples("two").is_empty());
        let map = || Control::Map {
            sample: rows[1].id,
            project: Some("work".into()),
        };
        assert!(state.apply(map(), "two".into(), &path).is_err());
        state.apply(map(), "one".into(), &path).unwrap();
        state
            .append(
                &path,
                &new,
                Some(Foreground {
                    app: "Editor".into(),
                    workspace: Some(1),
                }),
            )
            .unwrap();
        let mapped = samples("one");
        assert!(mapped[0].workspace.is_none());
        assert_eq!(mapped[1].project.as_deref(), Some("work"));
        assert!(mapped[2].project.is_none());
        state
            .apply(
                Control::Forget {
                    first: mapped[1].at,
                    last: mapped[2].at,
                },
                "two".into(),
                &path,
            )
            .unwrap();
        assert_eq!(samples("one").len(), 3);
        state
            .apply(
                Control::Forget {
                    first: mapped[2].at,
                    last: mapped[2].at,
                },
                "one".into(),
                &path,
            )
            .unwrap();
        assert!(samples("one").len() < 3);
        let db = database(&path).unwrap();
        state.append(&path, &new, Some("Editor".into())).unwrap();
        db.execute("UPDATE samples SET at=at-90000000", []).unwrap();
        assert_eq!(
            database(&path)
                .unwrap()
                .query_row("SELECT COUNT(*) FROM samples", [], |row| row
                    .get::<_, i64>(0))
                .unwrap(),
            0
        );
        state.apply(Control::Erase, "one".into(), &path).unwrap();
        state.append(&path, &new, Some("late".into())).unwrap();
        assert!(samples("one").is_empty());
    }
}
