//! Canonical structured planning storage. Never shared with observation workers.
pub(crate) mod groups;
mod projections;
pub(crate) mod proposals;
mod task_progress;
pub use projections::Calendar;
pub use task_progress::TaskProgress;
pub(crate) use task_progress::{DeadlineProgress, check_task_progress};
mod revisions;
#[cfg(test)]
mod snapshot_tests;
mod snapshots;
#[cfg(test)]
mod wal_tests;
use crate::{
    config::DeepBlockPaths,
    context::{ContextCatalog, IntentSnapshot},
    error::{AppError, AppResult},
    history::PlanHistory,
    models::{Backlog, DayPlan, GlobalState, validate_date_param},
    persist,
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};

pub const STORAGE_VERSION: u32 = 1;
pub const DATABASE_VERSION: u32 = 8;

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct StoredDayPlan {
    #[serde(flatten)]
    pub plan: DayPlan,
    #[serde(default, rename = "_history")]
    pub history: Option<PlanHistory>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PortablePlanning {
    pub format_version: u32,
    #[serde(deserialize_with = "unique_map")]
    pub days: BTreeMap<String, StoredDayPlan>,
    #[serde(deserialize_with = "unique_map")]
    pub resources: BTreeMap<String, Value>,
    pub intents: Vec<IntentSnapshot>,
    #[serde(deserialize_with = "unique_map")]
    pub notes: BTreeMap<String, String>,
    pub managed_note_root: String,
    pub configuration: Option<String>,
}

impl PortablePlanning {
    pub fn validate(&self) -> AppResult<()> {
        if self.format_version != STORAGE_VERSION {
            return Err(AppError::BadRequest(crate::messages::portable_version()));
        }
        let catalog: ContextCatalog = serde_json::from_value(
            self.resources
                .get("context")
                .cloned()
                .unwrap_or(serde_json::to_value(ContextCatalog::default())?),
        )?;
        catalog.validate()?;
        for (key, value) in &self.resources {
            match key.as_str() {
                "context" => {}
                "backlog" => {
                    let tasks: Vec<Backlog> = serde_json::from_value(value.clone())?;
                    crate::models::validate_tasks(&tasks)?;
                }
                "global" => {
                    let _: GlobalState = serde_json::from_value(value.clone())?;
                }
                _ => return Err(AppError::BadRequest(crate::messages::portable_resource())),
            }
        }
        for (date, day) in &self.days {
            validate_date_param(date)?;
            validate_plan(date, &day.plan)?;
            if let Some(history) = &day.history {
                for plan in history.undo.iter().chain(&history.redo) {
                    validate_plan(date, plan)?;
                }
            }
            for block in day
                .plan
                .active_revision()
                .into_iter()
                .flat_map(|r| &r.blocks)
            {
                validate_associations(&block.metadata, &catalog)?;
            }
        }
        let mut versions = BTreeSet::new();
        for intent in &self.intents {
            if intent.schema_version != 1
                || uuid::Uuid::parse_str(&intent.version).is_err()
                || !versions.insert(&intent.version)
                || !self.days.contains_key(&intent.date)
                || chrono::DateTime::parse_from_rfc3339(&intent.recorded_at).is_err()
            {
                return Err(AppError::BadRequest(crate::messages::portable_intent()));
            }
        }
        for date in self.notes.keys() {
            validate_date_param(date)?;
        }
        if let Some(configuration) = &self.configuration {
            let _: crate::config::Settings = toml::from_str(configuration)?;
        }
        Ok(())
    }
}

fn validate_plan(date: &str, plan: &DayPlan) -> AppResult<()> {
    if plan.date != date || plan.schema_version != 1 || plan.revisions.is_empty() {
        return Err(AppError::BadRequest(crate::messages::plan_schema()));
    }
    let mut revisions = BTreeSet::new();
    for revision in &plan.revisions {
        if revision.id.is_empty() || !revisions.insert(&revision.id) {
            return Err(AppError::BadRequest(crate::messages::revision_id()));
        }
        let mut blocks = BTreeSet::new();
        for block in &revision.blocks {
            if block.id.is_empty() || !blocks.insert(&block.id) {
                return Err(AppError::BadRequest(crate::messages::block_id()));
            }
        }
    }
    Ok(())
}

pub fn validate_associations(
    metadata: &BTreeMap<String, Value>,
    catalog: &ContextCatalog,
) -> AppResult<()> {
    for (key, ids) in [
        (
            "project_id",
            catalog
                .projects
                .iter()
                .map(|p| p.id.as_str())
                .collect::<Vec<_>>(),
        ),
        (
            "goal_id",
            catalog.goals.iter().map(|g| g.id.as_str()).collect(),
        ),
    ] {
        if let Some(value) = metadata.get(key) {
            if value.is_null() {
                continue;
            }
            if !value.as_str().is_some_and(|id| ids.contains(&id)) {
                return Err(AppError::BadRequest(crate::messages::unresolved(&key)));
            }
        }
    }
    Ok(())
}

pub struct PlanningStore {
    connection: Mutex<Connection>,
}

fn read_active(db: &Connection, date: &str) -> AppResult<(DayPlan, usize)> {
    let document: Option<String> = db
        .query_row("SELECT document FROM days WHERE date=?1", [date], |r| {
            r.get(0)
        })
        .optional()?;
    let Some(document) = document else {
        return Ok((DayPlan::bootstrap(date), 0));
    };
    let (plan, offset) = revisions::read_view(db, &document, 0, true)?;
    validate_plan(date, &plan)?;
    Ok((plan, offset))
}

impl PlanningStore {
    pub fn path(paths: &DeepBlockPaths) -> PathBuf {
        paths.data_root.join("planning.sqlite3")
    }

    pub fn open(paths: &DeepBlockPaths) -> AppResult<Self> {
        let target = Self::path(paths);
        if !target.try_exists()? {
            // Never activate an unrelated database over recovery files.
            for suffix in ["-wal", "-shm", "-journal"] {
                if paths
                    .data_root
                    .join(format!("planning.sqlite3{suffix}"))
                    .try_exists()?
                {
                    return Err(AppError::BadRequest(crate::messages::orphan_journal()));
                }
            }
            let legacy = read_legacy(paths)?;
            Self::activate(paths, &legacy)?;
        }
        let mut connection =
            Connection::open_with_flags(&target, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        connection.busy_timeout(Duration::from_secs(2))?;
        connection.execute_batch("PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;")?;
        let version: u32 = connection.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if !(1..=DATABASE_VERSION).contains(&version) {
            return Err(AppError::BadRequest(crate::messages::database_version()));
        }
        let check: String = connection.query_row("PRAGMA quick_check", [], |r| r.get(0))?;
        if check != "ok" {
            return Err(AppError::BadRequest(crate::messages::database_integrity()));
        }
        if version < DATABASE_VERSION {
            let tx =
                connection.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            if version == 1 {
                tx.execute_batch("CREATE TABLE dataset (singleton INTEGER PRIMARY KEY CHECK(singleton=1), generation TEXT NOT NULL);")?;
                tx.execute(
                    "INSERT INTO dataset VALUES (1,?1)",
                    [uuid::Uuid::new_v4().to_string()],
                )?;
            }
            if version < 4 {
                snapshots::install(&tx, version)?;
            }
            if version < 5 {
                projections::install(&tx)?;
            }
            if version < 6 {
                tx.execute_batch(include_str!("storage/receipts.sql"))?;
            }
            if version < 7 {
                tx.execute_batch(include_str!("storage/groups.sql"))?;
            }
            tx.execute_batch(include_str!("storage/proposals.sql"))?;
            tx.commit()?;
        }
        // Change journal mode only after validating the published database.
        // SQLite replays committed frames on open. The WAL is never detached
        // from the live database, even during whole-dataset replacement.
        let mode: String = connection.query_row("PRAGMA journal_mode=WAL", [], |r| r.get(0))?;
        if !mode.eq_ignore_ascii_case("wal") {
            return Err(AppError::BadRequest(crate::messages::wal_unavailable()));
        }
        connection.execute_batch("PRAGMA synchronous=FULL; PRAGMA wal_autocheckpoint=1000;")?;
        let store = Self {
            connection: Mutex::new(connection),
        };
        crate::replacement::recover(paths, &store)?;
        Ok(store)
    }

    fn lock(&self) -> AppResult<std::sync::MutexGuard<'_, Connection>> {
        self.connection
            .lock()
            .map_err(|_| std::io::Error::other("Planning storage lock poisoned").into())
    }

    fn activate(paths: &DeepBlockPaths, portable: &PortablePlanning) -> AppResult<()> {
        portable.validate()?;
        fs::create_dir_all(&paths.data_root)?;
        let staged = tempfile::NamedTempFile::new_in(&paths.data_root)?;
        {
            let mut connection = Connection::open(staged.path())?;
            connection.execute_batch("PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;")?;
            let transaction = connection.transaction()?;
            transaction.execute_batch(include_str!("planning-schema.sql"))?;
            snapshots::install(&transaction, 2)?;
            transaction.execute(
                "INSERT INTO dataset VALUES (1,?1)",
                [uuid::Uuid::new_v4().to_string()],
            )?;
            for day in portable.days.values() {
                snapshots::replace(&transaction, day)?;
            }
            projections::install(&transaction)?;
            transaction.execute_batch(include_str!("storage/receipts.sql"))?;
            transaction.execute_batch(include_str!("storage/groups.sql"))?;
            transaction.execute_batch(include_str!("storage/proposals.sql"))?;
            for (key, document) in &portable.resources {
                transaction.execute(
                    "INSERT INTO resources VALUES (?1, ?2)",
                    params![key, document.to_string()],
                )?;
            }
            for intent in &portable.intents {
                insert_intent(&transaction, intent)?;
            }
            transaction.commit()?;
            // Verify what SQLite actually retained before publishing it.
            let retained = read_structured(&connection)?;
            if retained.0 != portable.days
                || retained.1 != portable.resources
                || retained.2 != portable.intents
            {
                return Err(AppError::BadRequest(
                    crate::messages::migration_verification(),
                ));
            }
            let result: String =
                connection.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
            if result != "ok" {
                return Err(AppError::BadRequest(crate::messages::migration_integrity()));
            }
        }
        staged.as_file().sync_all()?;
        staged
            .persist_noclobber(Self::path(paths))
            .map_err(|e| e.error)?;
        #[cfg(unix)]
        fs::File::open(&paths.data_root)?.sync_all()?;
        Ok(())
    }

    pub fn load_day(&self, date: &str) -> AppResult<Option<StoredDayPlan>> {
        validate_date_param(date)?;
        snapshots::load(&*self.lock()?, date)
    }

    pub(crate) fn load_plan(&self, date: &str) -> AppResult<Option<DayPlan>> {
        validate_date_param(date)?;
        let connection = self.lock()?;
        let document: Option<String> = connection
            .query_row("SELECT document FROM days WHERE date=?1", [date], |r| {
                r.get(0)
            })
            .optional()?;
        document
            .map(|s| revisions::read(&connection, &s, 0))
            .transpose()
    }

    pub(crate) fn load_active(&self, date: &str) -> AppResult<(DayPlan, usize)> {
        validate_date_param(date)?;
        read_active(&*self.lock()?, date)
    }

    pub(crate) fn replan_fingerprint(&self, date: &str, id: &str) -> AppResult<Option<String>> {
        Ok(self
            .lock()?
            .query_row(
                "SELECT fingerprint FROM replan_receipts WHERE date=?1 AND submission_id=?2",
                params![date, id],
                |row| row.get(0),
            )
            .optional()?)
    }

    /// The day lock spans lookup and commit. The unique receipt, undo point,
    /// intent and any new blocks must also survive (or roll back) together.
    pub(crate) fn commit_replan(
        &self,
        plan: DayPlan,
        position: Option<usize>,
        receipt: Option<(String, String)>,
    ) -> AppResult<DayPlan> {
        validate_date_param(&plan.date)?;
        validate_plan(&plan.date, &plan)?;
        self.transact_plan(|tx| {
            if let Some(position) = position {
                snapshots::append_head(tx, &plan, position)?;
            } else {
                snapshots::edit(tx, &plan)?;
            }
            if let Some((id, fingerprint)) = receipt {
                tx.execute(
                    "INSERT INTO replan_receipts(date,submission_id,fingerprint) VALUES (?1,?2,?3)",
                    params![plan.date, id, fingerprint],
                )?;
            }
            Ok(plan)
        })
    }

    pub fn generation(&self) -> AppResult<String> {
        Ok(self.lock()?.query_row(
            "SELECT generation FROM dataset WHERE singleton=1",
            [],
            |row| row.get(0),
        )?)
    }

    /// Called under exclusive maintenance ownership. Does not append intent.
    pub(crate) fn replace(&self, portable: &PortablePlanning, generation: &str) -> AppResult<()> {
        portable.validate()?;
        let mut connection = self.lock()?;
        let transaction = connection.transaction()?;
        transaction
            .execute_batch("DELETE FROM session_proposals; DELETE FROM schedule_groups; DELETE FROM intents; DELETE FROM days; DELETE FROM resources;")?;
        for day in portable.days.values() {
            snapshots::replace(&transaction, day)?;
            projections::refresh(&transaction, &day.plan)?;
        }
        for (key, document) in &portable.resources {
            transaction.execute(
                "INSERT INTO resources VALUES (?1,?2)",
                params![key, document.to_string()],
            )?;
        }
        for intent in &portable.intents {
            insert_intent(&transaction, intent)?;
        }
        transaction.execute(
            "UPDATE dataset SET generation=?1 WHERE singleton=1",
            [generation],
        )?;
        let retained = read_structured(&transaction)?;
        if retained
            != (
                portable.days.clone(),
                portable.resources.clone(),
                portable.intents.clone(),
            )
        {
            return Err(AppError::BadRequest(
                crate::messages::replacement_verification(),
            ));
        }
        transaction.commit()?;
        Ok(())
    }

    pub fn commit_day(&self, day: &StoredDayPlan) -> AppResult<()> {
        validate_plan(&day.plan.date, &day.plan)?;
        self.transact_plan(|tx| {
            snapshots::replace(tx, day)?;
            Ok(&day.plan)
        })?;
        Ok(())
    }

    pub(crate) fn save_plan(&self, plan: &DayPlan) -> AppResult<()> {
        validate_date_param(&plan.date)?;
        validate_plan(&plan.date, plan)?;
        self.transact_plan(|tx| {
            snapshots::write(tx, plan, true)?;
            Ok(plan)
        })?;
        Ok(())
    }

    pub(crate) fn commit_edit(&self, plan: DayPlan) -> AppResult<DayPlan> {
        validate_date_param(&plan.date)?;
        validate_plan(&plan.date, &plan)?;
        self.transact_plan(|tx| {
            snapshots::edit(tx, &plan)?;
            Ok(plan)
        })
    }

    pub(crate) fn step_history(&self, date: &str, redo: bool) -> AppResult<DayPlan> {
        validate_date_param(date)?;
        self.transact_plan(|tx| snapshots::step(tx, date, redo))
    }

    fn transact_plan<T: std::borrow::Borrow<DayPlan>>(
        &self,
        change: impl FnOnce(&rusqlite::Transaction<'_>) -> AppResult<T>,
    ) -> AppResult<T> {
        let mut connection = self.lock()?;
        let tx = connection.transaction()?;
        let result = change(&tx)?;
        let plan = result.borrow();
        Self::finish_edit(&tx, plan)?;
        tx.commit()?;
        Ok(result)
    }

    // Multi-day writes share the undo, projection and intent paths with a
    // normal save. No observer sees a partially committed series or move.
    pub(crate) fn append_heads(
        &self,
        changes: &[(DayPlan, usize)],
        id: &str,
        operation: groups::Operation<'_>,
        guard: impl FnOnce(&rusqlite::Transaction<'_>) -> AppResult<()>,
    ) -> AppResult<()> {
        let mut connection = self.lock()?;
        let tx = connection.transaction()?;
        guard(&tx)?;
        groups::record(&tx, id, operation, changes)?;
        for (plan, position) in changes {
            validate_date_param(&plan.date)?;
            validate_plan(&plan.date, plan)?;
            snapshots::append_head(&tx, plan, *position)?;
            Self::finish_edit(&tx, plan)?;
        }
        tx.commit()?;
        Ok(())
    }

    fn finish_edit(tx: &rusqlite::Transaction<'_>, plan: &DayPlan) -> AppResult<()> {
        let catalog: ContextCatalog = read_resource(tx, "context")?.unwrap_or_default();
        for block in plan.active_revision().into_iter().flat_map(|r| &r.blocks) {
            validate_associations(&block.metadata, &catalog)?;
        }
        revisions::collect(tx, &plan.date)?;
        projections::refresh(tx, plan)?;
        append_changed_intent(tx, plan, &catalog)?;
        Ok(())
    }

    pub fn load_resource<T: serde::de::DeserializeOwned>(&self, key: &str) -> AppResult<Option<T>> {
        read_resource(&*self.lock()?, key)
    }

    pub fn save_resource<T: Serialize + ?Sized>(&self, key: &str, value: &T) -> AppResult<()> {
        self.lock()?.execute("INSERT INTO resources(key,document) VALUES (?1,?2) ON CONFLICT(key) DO UPDATE SET document=excluded.document", params![key, serde_json::to_string(value)?])?;
        Ok(())
    }

    pub fn days_between(&self, start: &str, end: &str) -> AppResult<Vec<DayPlan>> {
        crate::range_review::validate_range(start, end)?;
        let connection = self.lock()?;
        let mut statement = connection
            .prepare("SELECT document FROM days WHERE date >= ?1 AND date <= ?2 ORDER BY date")?;
        let mut days = Vec::new();
        for row in statement.query_map(params![start, end], |r| r.get::<_, String>(0))? {
            days.push(revisions::read(&connection, &row?, 0)?);
        }
        Ok(days)
    }

    pub fn export(&self, paths: &DeepBlockPaths) -> AppResult<PortablePlanning> {
        let mut connection = self.lock()?;
        let transaction = connection.transaction()?;
        let (days, resources, intents) = read_structured(&transaction)?;
        let mut portable = PortablePlanning {
            format_version: 1,
            days,
            resources,
            intents,
            notes: read_notes(paths)?,
            managed_note_root: paths.notes_dir().to_string_lossy().into_owned(),
            configuration: paths
                .config_file()
                .exists()
                .then(|| fs::read_to_string(paths.config_file()))
                .transpose()?,
        };
        portable.validate()?;
        // Paths in exports remain source references until restore retargets managed notes.
        transaction.commit()?;
        portable.intents.shrink_to_fit();
        Ok(portable)
    }

    pub fn update_catalog(
        &self,
        expected: &ContextCatalog,
        catalog: &ContextCatalog,
    ) -> AppResult<()> {
        catalog.validate()?;
        let mut connection = self.lock()?;
        let transaction = connection.transaction()?;
        let current: ContextCatalog = read_resource(&transaction, "context")?.unwrap_or_default();
        if &current != expected {
            return Err(AppError::Conflict(crate::messages::context_changed()));
        }
        if current
            .projects
            .iter()
            .any(|p| !catalog.projects.iter().any(|n| n.id == p.id))
            || current
                .goals
                .iter()
                .any(|g| !catalog.goals.iter().any(|n| n.id == g.id))
        {
            return Err(AppError::BadRequest(crate::messages::context_ids()));
        }
        transaction.execute("INSERT INTO resources(key,document) VALUES ('context',?1) ON CONFLICT(key) DO UPDATE SET document=excluded.document", [serde_json::to_string(catalog)?])?;
        {
            let mut days = transaction.prepare("SELECT document FROM days ORDER BY date")?;
            for row in days.query_map([], |r| r.get::<_, String>(0))? {
                let plan = revisions::read(&transaction, &row?, 0)?;
                append_changed_intent(&transaction, &plan, catalog)?;
            }
        }
        transaction.commit()?;
        Ok(())
    }

    pub fn intents(&self, date: &str) -> AppResult<Vec<IntentSnapshot>> {
        validate_date_param(date)?;
        let connection = self.lock()?;
        let mut statement =
            connection.prepare("SELECT document FROM intents WHERE date=?1 ORDER BY sequence")?;
        let mut snapshots = Vec::new();
        for row in statement.query_map([date], |r| r.get::<_, String>(0))? {
            snapshots.push(serde_json::from_str(&row?)?);
        }
        Ok(snapshots)
    }

    pub fn effective_intent(&self, date: &str, at: &str) -> AppResult<Option<IntentSnapshot>> {
        validate_date_param(date)?;
        let document: Option<String> = self.lock()?.query_row("SELECT document FROM intents WHERE date=?1 AND recorded_at<=?2 ORDER BY recorded_at DESC, sequence DESC LIMIT 1", params![date, at], |r| r.get(0)).optional()?;
        document
            .map(|s| serde_json::from_str(&s).map_err(Into::into))
            .transpose()
    }

    pub fn backup_database(&self, destination: &Path) -> AppResult<()> {
        self.lock()?.backup(
            "main",
            destination,
            Some(|_: rusqlite::backup::Progress| {}),
        )?;
        // SQLite backup includes committed WAL frames. Publish a portable
        // rollback-mode copy so read-only restores never require sidecars.
        let copy =
            Connection::open_with_flags(destination, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        let mode: String = copy.query_row("PRAGMA journal_mode=DELETE", [], |r| r.get(0))?;
        if !mode.eq_ignore_ascii_case("delete") {
            return Err(AppError::BadRequest(crate::messages::backup_manifest()));
        }
        copy.close().map_err(|(_, e)| e)?;
        Ok(())
    }
}

fn read_resource<T: serde::de::DeserializeOwned>(
    connection: &Connection,
    key: &str,
) -> AppResult<Option<T>> {
    let document: Option<String> = connection
        .query_row("SELECT document FROM resources WHERE key=?1", [key], |r| {
            r.get(0)
        })
        .optional()?;
    document
        .map(|s| serde_json::from_str(&s).map_err(Into::into))
        .transpose()
}

fn insert_intent(connection: &Connection, intent: &IntentSnapshot) -> AppResult<()> {
    let timestamp = chrono::DateTime::parse_from_rfc3339(&intent.recorded_at)
        .map_err(|_| AppError::BadRequest(crate::messages::intent_timestamp()))?
        .with_timezone(&chrono::Utc)
        .to_rfc3339_opts(chrono::SecondsFormat::Nanos, true);
    connection.execute(
        "INSERT INTO intents(version,date,recorded_at,document) VALUES (?1,?2,?3,?4)",
        params![
            intent.version,
            intent.date,
            timestamp,
            serde_json::to_string(intent)?
        ],
    )?;
    Ok(())
}

fn append_changed_intent(
    connection: &Connection,
    plan: &DayPlan,
    catalog: &ContextCatalog,
) -> AppResult<()> {
    let next = IntentSnapshot::capture(plan, catalog);
    let previous: Option<String> = connection
        .query_row(
            "SELECT document FROM intents WHERE date=?1 ORDER BY sequence DESC LIMIT 1",
            [&plan.date],
            |r| r.get(0),
        )
        .optional()?;
    if previous
        .map(|s| serde_json::from_str::<IntentSnapshot>(&s))
        .transpose()?
        .is_none_or(|p| !p.same_intent(&next))
    {
        insert_intent(connection, &next)?;
    }
    Ok(())
}

type StructuredData = (
    BTreeMap<String, StoredDayPlan>,
    BTreeMap<String, Value>,
    Vec<IntentSnapshot>,
);
fn read_structured(connection: &Connection) -> AppResult<StructuredData> {
    let mut days = BTreeMap::new();
    let version: u32 = connection.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    match version {
        1 | 2 => {
            // Previous offline backups must remain verifiable without upgrading
            // the read-only backup file.
            let mut statement =
                connection.prepare("SELECT date,document FROM days ORDER BY date")?;
            for row in
                statement.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
            {
                let (date, document) = row?;
                days.insert(date, serde_json::from_str(&document)?);
            }
        }
        3..=DATABASE_VERSION => {
            let mut statement = connection.prepare("SELECT date FROM days ORDER BY date")?;
            for row in statement.query_map([], |r| r.get::<_, String>(0))? {
                let date = row?;
                let day = snapshots::load_version(connection, &date, version == 3)?
                    .ok_or(rusqlite::Error::QueryReturnedNoRows)?;
                days.insert(date, day);
            }
        }
        _ => return Err(AppError::BadRequest(crate::messages::database_version())),
    }
    let mut resources = BTreeMap::new();
    let mut statement = connection.prepare("SELECT key,document FROM resources ORDER BY key")?;
    for row in statement.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (key, document) = row?;
        resources.insert(key, serde_json::from_str(&document)?);
    }
    let mut intents = Vec::new();
    let mut statement = connection.prepare("SELECT document FROM intents ORDER BY sequence")?;
    for row in statement.query_map([], |r| r.get::<_, String>(0))? {
        intents.push(serde_json::from_str(&row?)?);
    }
    Ok((days, resources, intents))
}

pub(crate) fn managed_note_date(path: &Path) -> Option<&str> {
    let date = path.file_name()?.to_str()?.strip_suffix(".md")?;
    validate_date_param(date).ok()?;
    Some(date)
}

pub(crate) fn read_notes(paths: &DeepBlockPaths) -> AppResult<BTreeMap<String, String>> {
    let mut notes = BTreeMap::new();
    if paths.notes_dir().exists() {
        for entry in fs::read_dir(paths.notes_dir())? {
            let entry = entry?;
            let path = entry.path();
            if let Some(date) = managed_note_date(&path) {
                if !entry.file_type()?.is_file() {
                    return Err(AppError::BadRequest(crate::messages::note_files()));
                }
                notes.insert(date.to_string(), fs::read_to_string(path)?);
            }
        }
    }
    Ok(notes)
}

fn read_legacy(paths: &DeepBlockPaths) -> AppResult<PortablePlanning> {
    let mut days = BTreeMap::new();
    if paths.plan_dir().exists() {
        for entry in fs::read_dir(paths.plan_dir())? {
            let path = entry?.path();
            if path.extension().is_some_and(|e| e == "json") {
                let date = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .ok_or_else(|| AppError::BadRequest(crate::messages::day_filename()))?;
                validate_date_param(date)?;
                let mut day: StoredDayPlan = persist::read_json_file(&path)?;
                if day.history.is_none() && paths.history_file(date).exists() {
                    day.history = Some(persist::read_json_file(&paths.history_file(date))?);
                }
                days.insert(date.to_string(), day);
            }
        }
    }
    if paths.state_root.exists() {
        for entry in fs::read_dir(&paths.state_root)? {
            let path = entry?.path();
            if let Some(date) = path
                .file_name()
                .and_then(|s| s.to_str())
                .and_then(|s| s.strip_prefix("history-"))
                .and_then(|s| s.strip_suffix(".json"))
            {
                validate_date_param(date)?;
                if !days.contains_key(date) {
                    days.insert(
                        date.to_string(),
                        StoredDayPlan {
                            plan: DayPlan::new(date),
                            history: Some(persist::read_json_file(&path)?),
                        },
                    );
                }
            }
        }
    }
    let mut resources = BTreeMap::new();
    for (key, path) in [
        ("backlog", paths.backlog_file()),
        ("global", paths.state_file()),
    ] {
        if path.exists() {
            resources.insert(key.into(), persist::read_json_file(&path)?);
        }
    }
    let intents = days
        .values()
        .map(|d| IntentSnapshot::capture(&d.plan, &ContextCatalog::default()))
        .collect();
    Ok(PortablePlanning {
        format_version: 1,
        days,
        resources,
        intents,
        notes: read_notes(paths)?,
        managed_note_root: paths.notes_dir().to_string_lossy().into_owned(),
        configuration: paths
            .config_file()
            .exists()
            .then(|| fs::read_to_string(paths.config_file()))
            .transpose()?,
    })
}

/// Offline commands own the same stable lock as the server. Never delete it.
pub fn offline_lock(paths: &DeepBlockPaths) -> AppResult<fs::File> {
    paths.ensure_dirs()?;
    let lock = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(paths.data_root.join("server.lock"))?;
    lock.try_lock().map_err(|e| {
        std::io::Error::other(format!(
            "Stop the storage owner before portability operations: {e}"
        ))
    })?;
    Ok(lock)
}

pub fn restore_new(destination: &Path, mut portable: PortablePlanning) -> AppResult<()> {
    portable.validate()?;
    if destination.exists() {
        return Err(AppError::Conflict(crate::messages::restore_destination()));
    }
    let parent = destination
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    fs::create_dir_all(parent)?;
    let staged = tempfile::tempdir_in(parent)?;
    let staged_paths = DeepBlockPaths::from_roots(
        staged.path().join("data/deepblock"),
        staged.path().join("config/deepblock"),
        staged.path().join("state/deepblock"),
    );
    staged_paths.ensure_dirs()?;
    let final_root = if destination.is_absolute() {
        destination.to_path_buf()
    } else {
        std::env::current_dir()?.join(destination)
    };
    let final_paths = DeepBlockPaths::from_roots(
        final_root.join("data/deepblock"),
        final_root.join("config/deepblock"),
        final_root.join("state/deepblock"),
    );
    crate::replacement::retarget(&mut portable, &final_paths);
    for (date, content) in &portable.notes {
        persist::write_text_file(&staged_paths.note_file(date), content)?;
    }
    if let Some(configuration) = &portable.configuration {
        persist::write_text_file(&staged_paths.config_file(), configuration)?;
    }
    PlanningStore::activate(&staged_paths, &portable)?;
    sync_staged_tree(staged.path())?;
    fs::rename(staged.path(), destination)?;
    #[cfg(unix)]
    fs::File::open(parent)?.sync_all()?;
    Ok(())
}

pub fn export_offline(paths: &DeepBlockPaths, destination: &Path) -> AppResult<()> {
    let _owner = offline_lock(paths)?;
    if destination.exists() {
        return Err(AppError::Conflict(crate::messages::export_destination()));
    }
    let store = PlanningStore::open(paths)?;
    if destination
        .extension()
        .is_some_and(|extension| extension == "zip")
    {
        crate::bundle::write(destination, &store.export(paths)?)
    } else {
        let text = serde_json::to_string_pretty(&store.export(paths)?)?;
        if text.len() as u64 > crate::bundle::MAX_JSON {
            return Err(AppError::BadRequest(crate::messages::legacy_size()));
        }
        persist::write_text_file(destination, &text)
    }
}

pub fn export_text_offline(paths: &DeepBlockPaths, destination: &Path) -> AppResult<()> {
    let _owner = offline_lock(paths)?;
    let data = PlanningStore::open(paths)?.export(paths)?;
    crate::bundle::write_directory(destination, &data)
}

pub fn backup_offline(paths: &DeepBlockPaths, destination: &Path) -> AppResult<()> {
    let _owner = offline_lock(paths)?;
    if destination.exists() {
        return Err(AppError::Conflict(crate::messages::backup_destination()));
    }
    let parent = destination
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    fs::create_dir_all(parent)?;
    let staged = tempfile::tempdir_in(parent)?;
    let store = PlanningStore::open(paths)?;
    store.backup_database(&staged.path().join("planning.sqlite3"))?;
    persist::write_json_pretty(&staged.path().join("manifest.json"), &store.export(paths)?)?;
    fs::File::open(staged.path().join("planning.sqlite3"))?.sync_all()?;
    sync_staged_tree(staged.path())?;
    fs::rename(staged.path(), destination)?;
    #[cfg(unix)]
    fs::File::open(parent)?.sync_all()?;
    Ok(())
}

pub fn import_new(source: &Path, destination: &Path) -> AppResult<()> {
    let portable = if source.is_dir() {
        crate::bundle::read_directory(source)?
    } else {
        crate::bundle::read(source)?
    };
    restore_new(destination, portable)
}

pub fn restore_backup(source: &Path, destination: &Path) -> AppResult<()> {
    let portable: PortablePlanning = persist::read_json_file(&source.join("manifest.json"))?;
    portable.validate()?;
    let connection = Connection::open_with_flags(
        source.join("planning.sqlite3"),
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;
    let check: String = connection.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    let (days, resources, intents) = read_structured(&connection)?;
    if check != "ok"
        || days != portable.days
        || resources != portable.resources
        || intents != portable.intents
    {
        return Err(AppError::BadRequest(crate::messages::backup_manifest()));
    }
    restore_new(destination, portable)
}

pub(crate) fn unique_map<'de, D, T>(deserializer: D) -> Result<BTreeMap<String, T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    struct UniqueMap<T>(std::marker::PhantomData<T>);
    impl<'de, T: Deserialize<'de>> serde::de::Visitor<'de> for UniqueMap<T> {
        type Value = BTreeMap<String, T>;
        fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("a map without duplicate keys")
        }
        fn visit_map<A: serde::de::MapAccess<'de>>(
            self,
            mut access: A,
        ) -> Result<Self::Value, A::Error> {
            let mut result = BTreeMap::new();
            while let Some((key, value)) = access.next_entry::<String, T>()? {
                if result.insert(key, value).is_some() {
                    return Err(serde::de::Error::custom("Duplicate portable key"));
                }
            }
            Ok(result)
        }
    }
    deserializer.deserialize_map(UniqueMap(std::marker::PhantomData))
}

/// Only called on private staging trees. Make note/config/manifest files durable
/// before publishing the root beside the already-synchronized database.
pub(crate) fn sync_staged_tree(root: &Path) -> AppResult<()> {
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        if entry.file_type()?.is_dir() {
            sync_staged_tree(&entry.path())?;
        } else {
            fs::OpenOptions::new()
                .write(true)
                .open(entry.path())?
                .sync_all()?;
        }
    }
    #[cfg(unix)]
    fs::File::open(root)?.sync_all()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::context::{ContextCatalog, IntentSnapshot, Project};
    use crate::models::{DayPlan, Revision};
    use crate::state::AppState;
    use std::collections::BTreeMap;

    fn project(id: &str) -> Project {
        Project {
            id: id.into(),
            name: "Project".into(),
            ownership: crate::context::Ownership::Personal,
        }
    }

    fn catalog(projects: Vec<Project>) -> ContextCatalog {
        ContextCatalog {
            schema_version: 1,
            projects,
            goals: Vec::new(),
        }
    }

    fn intent(date: &str) -> IntentSnapshot {
        IntentSnapshot {
            schema_version: 1,
            version: uuid::Uuid::new_v4().to_string(),
            recorded_at: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Nanos, true),
            date: date.into(),
            revision_id: "A".into(),
            blocks: Vec::new(),
        }
    }

    fn portable_with(intents: Vec<IntentSnapshot>) -> PortablePlanning {
        let mut days = BTreeMap::new();
        for intent in &intents {
            days.insert(
                intent.date.clone(),
                StoredDayPlan {
                    plan: DayPlan::new(&intent.date),
                    history: None,
                },
            );
        }
        PortablePlanning {
            format_version: 1,
            days,
            resources: BTreeMap::new(),
            intents,
            notes: BTreeMap::new(),
            managed_note_root: "notes".into(),
            configuration: None,
        }
    }

    #[test]
    fn portable_validation_rejects_each_intent_defect_alone() {
        let date = "2026-01-05";
        let mut bad_schema = intent(date);
        bad_schema.schema_version = 2;
        portable_with(vec![bad_schema])
            .validate()
            .expect_err("wrong intent schema versions are rejected");

        let mut bad_uuid = intent(date);
        bad_uuid.version = "not-a-uuid".into();
        portable_with(vec![bad_uuid])
            .validate()
            .expect_err("intent versions must be UUIDs");

        let duplicate = intent(date);
        portable_with(vec![duplicate.clone(), duplicate])
            .validate()
            .expect_err("intent versions must be unique");

        let mut missing_day = portable_with(vec![intent(date)]);
        missing_day.days.clear();
        missing_day
            .validate()
            .expect_err("intents must reference a stored day");

        let mut bad_timestamp = intent(date);
        bad_timestamp.recorded_at = "yesterday".into();
        portable_with(vec![bad_timestamp])
            .validate()
            .expect_err("intent timestamps must be RFC 3339");

        portable_with(vec![intent(date)])
            .validate()
            .expect("a well-formed bundle validates");
    }

    #[test]
    fn plan_validation_rejects_each_defect_alone() {
        let date = "2026-01-05";
        let plan = DayPlan::new(date);
        validate_plan(date, &plan).expect("a fresh plan validates");

        let mut wrong_date = DayPlan::new("2026-01-06");
        validate_plan(date, &wrong_date).expect_err("dates must match the key");
        wrong_date.date = date.into();
        validate_plan(date, &wrong_date).expect("matching dates validate");

        let mut wrong_schema = DayPlan::new(date);
        wrong_schema.schema_version = 2;
        validate_plan(date, &wrong_schema).expect_err("schema version 1 is required");

        let mut no_revisions = DayPlan::new(date);
        no_revisions.revisions.clear();
        validate_plan(date, &no_revisions).expect_err("plans need at least one revision");

        let mut empty_id = DayPlan::new(date);
        empty_id.revisions[0].id.clear();
        validate_plan(date, &empty_id).expect_err("revision identities must be present");

        let mut duplicate = DayPlan::new(date);
        let clone: Revision = duplicate.revisions[0].clone();
        duplicate.revisions.push(clone);
        validate_plan(date, &duplicate).expect_err("revision identities must be unique");
    }

    #[test]
    fn update_catalog_blocks_dropping_but_allows_additions() {
        let dir = tempfile::tempdir().unwrap();
        let state = AppState::for_test(dir.path());
        let store = state.planning_store().unwrap();
        let first = project("0b6bb69c-4c74-4d63-bd50-a4b626a35a75");
        let second = project("16466e35-4c22-4c8f-8e2a-6db3924dd8f6");
        let third = project("24e25bf5-915c-4a2c-873e-6cbf10062028");

        store
            .update_catalog(
                &ContextCatalog::default(),
                &catalog(vec![first.clone(), second.clone()]),
            )
            .expect("the first catalog write succeeds");
        store
            .update_catalog(
                &catalog(vec![first.clone(), second.clone()]),
                &catalog(vec![first.clone(), second.clone(), third.clone()]),
            )
            .expect("adding projects is allowed");
        let error = store
            .update_catalog(
                &catalog(vec![first.clone(), second.clone(), third]),
                &catalog(vec![first, second]),
            )
            .expect_err("dropping a stored project is rejected");
        assert!(matches!(error, AppError::BadRequest(_)), "{error:?}");
    }
}
