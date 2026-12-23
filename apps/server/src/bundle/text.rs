//! Text is an interchange format. Only validated domain objects cross into storage.
use super::{
    AppError, AppResult, BTreeMap, BTreeSet, Entry, MAX_BUNDLE, MAX_JSON, MAX_MANIFEST, Manifest,
    Path, PortablePlanning, Read, digest, fs, invalid, safe_name, sync_dir,
};
use crate::messages;

pub(super) const HISTORY_PAGE: usize = 8;

pub(super) fn history_path(name: &str) -> Option<(bool, &str, usize)> {
    let (kind, rest) = name.split_once('/')?;
    let redo = match kind {
        "redo" => true,
        "undo" => false,
        _ => return None,
    };
    let (date, offset) = rest.strip_suffix(".json")?.rsplit_once('-')?;
    if offset.len() != 8 || !offset.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    crate::models::validate_date_param(date).ok()?;
    Some((redo, date, offset.parse().ok()?))
}

// Keep the per-file safety limit even when individual snapshots vary greatly in size.
// Each record is serialized once. A single oversized record fails before publication.
fn pages<T: serde::Serialize>(
    rows: &[T],
    max: usize,
    mut emit: impl FnMut(usize, usize, &[u8]) -> AppResult<()>,
) -> AppResult<()> {
    let mut buffer = vec![b'['];
    let mut first = 0;
    let mut page = 0;
    for (index, row) in rows.iter().enumerate() {
        let bytes = serde_json::to_vec(row)?;
        if bytes.len() + 2 > MAX_JSON as usize {
            return Err(AppError::BadRequest(messages::planning_size()));
        }
        if index - first == max
            || (index > first && buffer.len() + bytes.len() + 2 > MAX_JSON as usize)
        {
            buffer.push(b']');
            emit(page, first, &buffer)?;
            page += 1;
            first = index;
            buffer.truncate(1);
        }
        if index != first {
            buffer.push(b',');
        }
        buffer.extend_from_slice(&bytes);
    }
    if first < rows.len() {
        buffer.push(b']');
        emit(page, first, &buffer)?;
    }
    Ok(())
}

pub(super) fn emit(
    data: &PortablePlanning,
    mut send: impl FnMut(&str, &[u8]) -> AppResult<()>,
) -> AppResult<()> {
    data.validate()?;
    let mut total = 0u64;
    let mut files = BTreeMap::new();
    let mut part = |name: &str, bytes: &[u8]| -> AppResult<()> {
        let size = bytes.len() as u64;
        if name.ends_with(".json") && size > MAX_JSON {
            return Err(AppError::BadRequest(messages::planning_size()));
        }
        total += size;
        if total > MAX_BUNDLE {
            return Err(AppError::BadRequest(messages::export_expanded()));
        }
        send(name, bytes)?;
        files.insert(
            name.to_owned(),
            Entry {
                size,
                sha256: digest(bytes),
            },
        );
        Ok(())
    };
    let header = PortablePlanning {
        format_version: data.format_version,
        resources: data.resources.clone(),
        managed_note_root: data.managed_note_root.clone(),
        notes: BTreeMap::new(),
        configuration: None,
        intents: vec![],
        days: BTreeMap::new(),
    };
    part("planning.json", &serde_json::to_vec_pretty(&header)?)?;
    for (date, day) in &data.days {
        // An empty history marker distinguishes an absent stack from a saved empty one.
        let head = crate::storage::StoredDayPlan {
            plan: day.plan.clone(),
            history: day.history.as_ref().map(|_| Default::default()),
        };
        part(
            &format!("plans/{date}.json"),
            &serde_json::to_vec_pretty(&head)?,
        )?;
        if let Some(history) = &day.history {
            for (name, stack) in [("undo", &history.undo), ("redo", &history.redo)] {
                let records = stack.iter().collect::<Vec<_>>();
                pages(&records, HISTORY_PAGE, |_, offset, bytes| {
                    part(&format!("{name}/{date}-{offset:08}.json"), bytes)
                })?;
            }
        }
    }
    // Preserve insertion order across dates, including equal timestamps.
    pages(&data.intents, 128, |i, _, bytes| {
        part(&format!("intents/{i:08}.json"), bytes)
    })?;
    for (date, body) in &data.notes {
        part(&format!("notes/{date}.md"), body.as_bytes())?;
    }
    if let Some(config) = &data.configuration {
        part("configuration/config.toml", config.as_bytes())?;
    }
    let manifest = serde_json::to_vec_pretty(&Manifest {
        bundle_version: 2,
        files,
    })?;
    if manifest.len() as u64 > MAX_MANIFEST || total + manifest.len() as u64 > MAX_BUNDLE {
        return Err(AppError::BadRequest(messages::manifest_size()));
    }
    send("manifest.json", &manifest)
}

pub fn write_directory(destination: &Path, data: &PortablePlanning) -> AppResult<()> {
    let parent = destination
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    fs::create_dir_all(parent)?;
    if destination.try_exists()? {
        return Err(AppError::Conflict(messages::export_destination()));
    }
    let stage = tempfile::tempdir_in(parent)?;
    emit(data, |name, body| {
        let path = stage.path().join(name);
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        fs::write(path, body)?;
        Ok(())
    })?;
    crate::storage::sync_staged_tree(stage.path())?;
    fs::rename(stage.path(), destination)?;
    sync_dir(parent)
}

pub fn read_directory(root: &Path) -> AppResult<PortablePlanning> {
    let mut names = BTreeSet::new();
    let mut size = 0u64;
    let mut pending = vec![String::new()];
    while let Some(prefix) = pending.pop() {
        let dir = root.join(&prefix);
        if !fs::symlink_metadata(&dir)?.is_dir() {
            return Err(AppError::BadRequest(messages::unsafe_entry()));
        }
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let name = format!(
                "{prefix}{}",
                entry
                    .file_name()
                    .to_str()
                    .ok_or_else(|| AppError::BadRequest(messages::unsafe_entry()))?
            );
            if entry.file_type()?.is_dir()
                && matches!(
                    name.as_str(),
                    "plans" | "intents" | "notes" | "configuration" | "undo" | "redo"
                )
            {
                pending.push(format!("{name}/"));
                continue;
            }
            if !entry.file_type()?.is_file() || !safe_name(&name) || !names.insert(name) {
                return Err(AppError::BadRequest(messages::unsafe_entry()));
            }
            size = size.saturating_add(entry.metadata()?.len());
            if size > MAX_BUNDLE {
                return Err(AppError::BadRequest(messages::expanded_size()));
            }
        }
    }
    let file = |name: &str, limit: u64| -> AppResult<Vec<u8>> {
        let mut bytes = Vec::new();
        fs::File::open(root.join(name))?
            .take(limit + 1)
            .read_to_end(&mut bytes)?;
        if bytes.len() as u64 > limit {
            return Err(AppError::BadRequest(messages::archive_entry_size()));
        }
        Ok(bytes)
    };
    let manifest = file("manifest.json", MAX_MANIFEST)?;
    super::decode(&manifest, names, file).map_err(invalid)
}
