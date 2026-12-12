use super::*;
use crate::state::AppState;

#[test]
fn crash_reopens_committed_frames_after_partial_checkpoint() {
    const CHILD: &str = "DEEPBLOCK_WAL_CHILD_TEMP_ROOT";
    if let Some(root) = std::env::var_os(CHILD) {
        let state = AppState::for_test(Path::new(&root));
        let store = state.planning_store().unwrap();
        let db = PlanningStore::path(&state.paths);
        let mut writer = store.lock().unwrap();
        let query = |sql| {
            writer
                .query_row(sql, [], |row| row.get::<_, i64>(0))
                .unwrap()
        };
        assert_eq!(query("PRAGMA synchronous"), 2);
        assert_eq!(query("PRAGMA wal_autocheckpoint"), 1000);
        writer
            .execute("INSERT INTO resources VALUES ('probe','1')", [])
            .unwrap();
        // Pin an older snapshot so a checkpoint cannot copy the second commit.
        let reader = Connection::open(db).unwrap();
        reader
            .execute_batch("BEGIN; SELECT * FROM resources;")
            .unwrap();
        writer
            .execute("UPDATE resources SET document='2' WHERE key='probe'", [])
            .unwrap();
        let (frames, copied): (i64, i64) = writer
            .query_row("PRAGMA wal_checkpoint(PASSIVE)", [], |row| {
                Ok((row.get(1)?, row.get(2)?))
            })
            .unwrap();
        assert!(frames > copied && copied > 0);
        let tx = writer.transaction().unwrap();
        tx.execute("UPDATE resources SET document='3' WHERE key='probe'", [])
            .unwrap();
        tx.cache_flush().unwrap();
        // Exit with a live reader and an uncommitted transaction, skipping Drop.
        std::process::exit(42);
    }

    let dir = tempfile::tempdir().unwrap();
    let status = std::process::Command::new(std::env::current_exe().unwrap())
        .args([
            "--exact",
            "storage::wal_tests::crash_reopens_committed_frames_after_partial_checkpoint",
        ])
        .env(CHILD, dir.path())
        .status()
        .unwrap();
    assert_eq!(status.code(), Some(42));
    let state = AppState::for_test(dir.path());
    assert!(
        state
            .paths
            .data_root
            .join("planning.sqlite3-wal")
            .metadata()
            .unwrap()
            .len()
            > 0
    );
    let store = state.planning_store().unwrap();
    assert_eq!(store.load_resource::<i64>("probe").unwrap(), Some(2));
    store.save_resource("probe", &4).unwrap();
    let dest = dir.path().join("copy.sqlite3");
    store.backup_database(&dest).unwrap();
    let copy =
        Connection::open_with_flags(&dest, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
    assert_eq!(
        copy.query_row("PRAGMA journal_mode", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "delete"
    );
    assert_eq!(read_resource::<i64>(&copy, "probe").unwrap(), Some(4));
    assert!(!dir.path().join("copy.sqlite3-wal").exists());
}

#[test]
fn orphaned_journal_blocks_fresh_activation() {
    for suffix in ["-wal", "-shm", "-journal"] {
        let dir = tempfile::tempdir().unwrap();
        let state = AppState::for_test(dir.path());
        let file = state
            .paths
            .data_root
            .join(format!("planning.sqlite3{suffix}"));
        fs::write(&file, b"preserve").unwrap();
        assert!(state.planning_store().is_err());
        assert!(!PlanningStore::path(&state.paths).exists());
        assert_eq!(fs::read(file).unwrap(), b"preserve");
    }
}
