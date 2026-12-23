//! One private journal per local dataset and day. Hold a separate lock across
//! atomic replacements so a second terminal cannot erase the first draft.
use super::planner::Planner;
use anyhow::{Result, ensure};
use deepblock_server::{
    config::DeepBlockPaths,
    messages::text,
    models::{ReplanOperation, Revision},
    persist,
};
use serde::Deserialize;
use std::{
    fs::{self, File},
    path::{Path, PathBuf},
};

#[derive(Deserialize)]
struct Draft {
    base: Revision,
    groups: Vec<Vec<ReplanOperation>>,
}

pub(super) struct Journal {
    path: PathBuf,
    _lock: File,
}

impl Journal {
    pub fn open(generation: Option<&str>, planner: &mut Planner) -> Result<Self> {
        let root = DeepBlockPaths::resolve()?
            .state_root
            .join("terminal-drafts");
        Self::at(&root, generation.unwrap_or_default(), planner)
    }

    pub(super) fn at(root: &Path, generation: &str, planner: &mut Planner) -> Result<Self> {
        ensure!(
            !generation.is_empty()
                && generation.len() <= 64
                && generation
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'-'),
            "Invalid dataset ID"
        );
        deepblock_server::models::validate_date_param(&planner.plan.date)?;
        let dir = root.join(generation);
        fs::create_dir_all(&dir)?;
        let path = dir.join(format!("{}.json", planner.plan.date));
        let lock = File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .open(path.with_extension("lock"))?;
        lock.try_lock()?;
        if path.try_exists()? {
            let draft: Draft = persist::read_json_file(&path)?;
            planner.resume(draft.base, draft.groups)?;
        }
        Ok(Self { path, _lock: lock })
    }

    pub fn persist(&self, planner: &Planner) -> Result<()> {
        if !planner.dirty() {
            return self.clear();
        }
        // Avoid retaining tracker evidence outside the database. A redacted
        // base differs from an audited head and is recovered read-only.
        let mut base = planner.plan.active_revision().cloned();
        if let Some(revision) = &mut base {
            for block in &mut revision.blocks {
                block.reality = None;
            }
        }
        let draft = serde_json::json!({
            "base": base,
            "groups": planner.operations,
        });
        persist::write_json_pretty(&self.path, &draft)?;
        Ok(())
    }

    pub fn clear(&self) -> Result<()> {
        if self.path.try_exists()? {
            fs::remove_file(&self.path)?;
            #[cfg(unix)]
            if let Some(dir) = self.path.parent() {
                File::open(dir)?.sync_all()?;
            }
        }
        Ok(())
    }
}

pub(super) fn warning() -> &'static str {
    text(
        "Recovery unavailable. Check disk space and other terminals.",
        "Recuperación no disponible. Revisa el disco y otros terminales.",
    )
}
