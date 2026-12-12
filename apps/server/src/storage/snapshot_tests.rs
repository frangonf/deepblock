use super::{PlanningStore, StoredDayPlan, restore_backup};
use crate::{history::PlanHistory, models::DayPlan, persist, state::AppState};
use rusqlite::{Connection, params};

const DATE: &str = "2064-06-08";

fn plan(i: usize) -> DayPlan {
    let mut plan = DayPlan::bootstrap(DATE);
    plan.revisions[0].reason = Some(i.to_string());
    plan
}

#[test]
fn bounded_history_matches_the_in_memory_model_across_restart_and_branching() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let store = state.planning_store().unwrap();
    let mut current = state.load_plan(DATE).unwrap();
    let mut history = PlanHistory::default();
    for i in 0..55 {
        history.snapshot(&current);
        current = store.commit_edit(plan(i)).unwrap();
        if i == 0 {
            assert_eq!(state.load_history(DATE).unwrap(), history);
        }
    }
    assert_eq!(state.load_history(DATE).unwrap(), history);
    for _ in 0..3 {
        current = history.undo(&current).unwrap();
        assert_eq!(store.step_history(DATE, false).unwrap(), current);
    }
    drop(state);
    let state = AppState::for_test(dir.path());
    let store = state.planning_store().unwrap();
    assert_eq!(state.load_history(DATE).unwrap(), history);
    current = history.redo(&current).unwrap();
    assert_eq!(store.step_history(DATE, true).unwrap(), current);
    current.note_path = Some("note.md".into());
    state.save_plan(&current).unwrap();
    assert_eq!(state.load_history(DATE).unwrap(), history);
    history.snapshot(&current);
    store.commit_edit(plan(99)).unwrap();
    assert!(store.step_history(DATE, true).is_err());
    assert_eq!(state.load_history(DATE).unwrap(), history);
    assert_eq!(store.step_history(DATE, false).unwrap(), current);
}

#[test]
fn editing_only_appends_one_snapshot_and_leaves_prior_rows_in_place() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let store = state.planning_store().unwrap();
    store.commit_edit(plan(1)).unwrap();
    let db = Connection::open(PlanningStore::path(&state.paths)).unwrap();
    db.execute_batch("CREATE TRIGGER reject_update BEFORE UPDATE ON day_snapshots BEGIN SELECT RAISE(ABORT,'rewritten'); END;
        CREATE TRIGGER reject_delete BEFORE DELETE ON day_snapshots BEGIN SELECT RAISE(ABORT,'deleted'); END;").unwrap();
    store.commit_edit(plan(2)).unwrap();
    let (inline,rows):(Option<String>,i64)=db.query_row("SELECT json_extract(document,'$._history'),(SELECT count(*) FROM day_snapshots) FROM days",[],|row|Ok((row.get(0)?,row.get(1)?))).unwrap();
    assert_eq!((inline, rows), (None, 2));
    assert_eq!(state.load_plan(DATE).unwrap(), plan(2));
    assert!(store.step_history(DATE, false).is_err());
    assert_eq!(state.load_plan(DATE).unwrap(), plan(2));
    assert!(state.load_history(DATE).unwrap().redo.is_empty());
}

fn legacy(state: &AppState) -> (Connection, StoredDayPlan) {
    let db = Connection::open(PlanningStore::path(&state.paths)).unwrap();
    db.execute_batch(include_str!("../planning-schema.sql"))
        .unwrap();
    db.execute("INSERT INTO dataset VALUES (1,'original')", [])
        .unwrap();
    let day = StoredDayPlan {
        plan: plan(3),
        history: Some(PlanHistory {
            undo: [plan(1), plan(2)].into(),
            redo: [plan(5), plan(4)].into(),
        }),
    };
    db.execute(
        "INSERT INTO days VALUES (?1,?2)",
        params![DATE, serde_json::to_string(&day).unwrap()],
    )
    .unwrap();
    (db, day)
}

#[test]
fn schema_two_upgrade_and_read_only_backup_restore_preserve_both_stacks() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let (db, expected) = legacy(&state);
    let backup = dir.path().join("backup");
    std::fs::create_dir(&backup).unwrap();
    let old = backup.join("planning.sqlite3");
    drop(db);
    std::fs::copy(PlanningStore::path(&state.paths), &old).unwrap();
    let original = std::fs::read(&old).unwrap();
    let store = state.planning_store().unwrap();
    assert_eq!(store.generation().unwrap(), "original");
    let portable = store.export(&state.paths).unwrap();
    assert_eq!(portable.days[DATE], expected);
    persist::write_json_pretty(&backup.join("manifest.json"), &portable).unwrap();
    restore_backup(&backup, &dir.path().join("restored")).unwrap();
    assert_eq!(std::fs::read(old).unwrap(), original);
    assert_eq!(store.step_history(DATE, true).unwrap(), plan(4));
}

#[test]
fn a_malformed_later_day_rolls_back_the_whole_upgrade() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let (db, original) = legacy(&state);
    db.execute("INSERT INTO days VALUES ('2064-06-09','{}')", [])
        .unwrap();
    assert!(PlanningStore::open(&state.paths).is_err());
    let version: u32 = db
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .unwrap();
    assert_eq!(version, 2);
    let raw: String = db
        .query_row("SELECT document FROM days WHERE date=?1", [DATE], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(
        serde_json::from_str::<StoredDayPlan>(&raw).unwrap(),
        original
    );
    db.execute("DELETE FROM days WHERE date='2064-06-09'", [])
        .unwrap();
    assert_eq!(
        state.planning_store().unwrap().load_day(DATE).unwrap(),
        Some(original)
    );
}

#[test]
fn schema_three_shares_identical_payloads_and_collects_abandoned_branches() {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let (db, mut original) = legacy(&state);
    db.execute_batch(include_str!("history.sql")).unwrap();
    let mut second = original.plan.revisions[0].clone();
    second.id = "B".to_owned();
    original.plan.revisions.push(second);
    db.execute(
        "UPDATE days SET document=?1,has_history=1",
        [serde_json::to_string(&original.plan).unwrap()],
    )
    .unwrap();
    let history = original.history.as_mut().unwrap();
    history.undo.push_back(plan(3));
    for (flag, stack) in [(0, &history.undo), (1, &history.redo)] {
        for p in stack {
            db.execute(
                "INSERT INTO day_snapshots(date,redo,document) VALUES (?1,?2,?3)",
                params![DATE, flag, serde_json::to_string(p).unwrap()],
            )
            .unwrap();
        }
    }
    assert_eq!(super::read_structured(&db).unwrap().0[DATE], original);
    let store = state.planning_store().unwrap();
    assert_eq!(store.load_day(DATE).unwrap(), Some(original));
    let counts = || {
        db.query_row(
            "SELECT (SELECT count(*) FROM revision_content),(SELECT count(*) FROM revision_links)",
            [],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)),
        )
        .unwrap()
    };
    assert_eq!(counts(), (6, 7));
    assert_eq!(store.step_history(DATE, false).unwrap(), plan(3));
    store.commit_edit(plan(6)).unwrap();
    assert_eq!(counts(), (4, 4));
    assert_eq!(state.load_plan(DATE).unwrap(), plan(6));
    db.execute("DELETE FROM revision_links WHERE snapshot=0", [])
        .unwrap();
    assert!(state.load_plan(DATE).is_err());
}
