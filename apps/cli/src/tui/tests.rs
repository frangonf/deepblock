use super::{
    planner::{Action, Planner},
    view,
};
use deepblock_server::{
    models::{DayPlan, ReplanOperation, ReplanRequest},
    routes::plans::preview_replan,
};
use ratatui::{
    Terminal,
    backend::TestBackend,
    crossterm::event::{KeyCode, KeyEvent, KeyModifiers},
};
use serde_json::json;

fn press(p: &mut Planner, key: KeyCode) -> anyhow::Result<Action> {
    p.handle(KeyEvent::new(key, KeyModifiers::NONE))
}

fn command(p: &mut Planner, key: char) -> Action {
    press(p, KeyCode::Char(key)).unwrap()
}

fn typed(p: &mut Planner, key: char, line: &str) {
    command(p, key);
    p.handle(KeyEvent::new(KeyCode::Char('u'), KeyModifiers::CONTROL))
        .unwrap();
    for c in line.chars() {
        command(p, c);
    }
    press(p, KeyCode::Enter).unwrap();
}

fn screen(p: &Planner, width: u16, height: u16) -> String {
    let mut terminal = Terminal::new(TestBackend::new(width, height)).unwrap();
    terminal.draw(|frame| view::draw(frame, p, None)).unwrap();
    terminal
        .backend()
        .buffer()
        .content()
        .iter()
        .map(|cell| cell.symbol())
        .collect()
}

fn seeded(fixed: bool) -> Planner {
    let day = DayPlan::new("2099-01-03");
    let request: ReplanRequest = serde_json::from_value(json!({"operations":[
        {"op":"create","label":"Deep","start":"09:00","duration":60},
        {"op":"create","label":"Call","start":"10:00","duration":30,"metadata":{"fixed_time":fixed}}
    ]}))
    .unwrap();
    Planner::new(preview_replan(&day, request).unwrap()).unwrap()
}

#[test]
fn narrow_and_wide_agendas_keep_selection_and_show_displacement() {
    let mut p = seeded(false);
    assert!(screen(&p, 80, 24).contains("Deep"));
    command(&mut p, '+');
    assert_eq!(p.revision().blocks[1].start, "10:15");
    let wide = screen(&p, 128, 26);
    assert!(wide.contains("Revision A") && wide.contains("Draft B"));
    assert!(wide.contains("10:00") && wide.contains("10:15"));
    assert_eq!(p.plan.revisions.len(), 1);
    press(&mut p, KeyCode::Left).unwrap();
    assert!(press(&mut p, KeyCode::Char('d')).is_err());
    press(&mut p, KeyCode::Right).unwrap();
    command(&mut p, 'j');
    assert_eq!(p.selected, 1);
    assert!(screen(&p, 80, 24).contains("UNSAVED"));
    assert_eq!(p.selected, 1);
    command(&mut p, 'u');
    assert!(!p.dirty());
    command(&mut p, 'U');
    assert_eq!(p.revision().blocks[1].start, "10:15");
    assert_eq!(command(&mut p, 's'), Action::Save);
    assert!(p.dirty());
    command(&mut p, 'q');
    assert_eq!(command(&mut p, 'n'), Action::Stay);
    assert!(p.dirty());
    command(&mut p, 'q');
    assert_eq!(command(&mut p, 'y'), Action::Quit);
}

#[test]
fn protected_time_and_past_days_do_not_stage_changes() {
    let mut p = seeded(true);
    assert!(press(&mut p, KeyCode::Char('J')).is_err());
    assert!(p.operations.is_empty());
    assert!(!p.dirty());
    p.plan.date = "2000-01-01".into();
    assert!(press(&mut p, KeyCode::Char('e')).is_err());
    assert!(screen(&p, 80, 24).contains("READ ONLY"));
}

#[test]
fn draft_identifiers_round_trip_and_unicode_edits_are_reversible() {
    let mut p = Planner::new(DayPlan::new("2099-02-01")).unwrap();
    typed(&mut p, 'a', "09:00 45 focus Café");
    command(&mut p, 'e');
    press(&mut p, KeyCode::Backspace).unwrap();
    command(&mut p, 'é');
    command(&mut p, '!');
    press(&mut p, KeyCode::Enter).unwrap();
    command(&mut p, 'J');
    let decoded: ReplanRequest =
        serde_json::from_slice(&serde_json::to_vec(&p.request()).unwrap()).unwrap();
    assert!(matches!(
        decoded.operations[2],
        ReplanOperation::Update { .. }
    ));
    let preview = preview_replan(&p.plan, decoded).unwrap();
    let b = &preview.revisions[0].blocks[0];
    assert_eq!((&*b.label, &*b.start), ("Café!", "09:15"));
    command(&mut p, 'd');
    assert!(p.revision().blocks.is_empty());
    command(&mut p, 'u');
    assert_eq!(p.revision().blocks[0].label, "Café!");
    assert!(press(&mut p, KeyCode::Char(']')).is_err());
    assert!(screen(&p, 80, 24).contains("Café!"));
}

#[test]
fn scrolling_keeps_the_last_block_visible() {
    let mut p = seeded(false);
    let mut b = p.revision().blocks[1].clone();
    for i in 0..50 {
        b.id = format!("test{i}");
        b.label = format!("Later {i}");
        p.plan.revisions[0].blocks.push(b.clone());
    }
    press(&mut p, KeyCode::End).unwrap();
    assert!(screen(&p, 80, 24).contains("Later 49"));
    assert!(screen(&p, 110, 15).contains("Later 49"));
    press(&mut p, KeyCode::Home).unwrap();
    assert!(screen(&p, 80, 24).contains("Deep"));
}

#[tokio::test]
async fn replacing_even_an_identical_dataset_invalidates_the_terminal_session() {
    use deepblock_server::{app, replacement, state::AppState};
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::for_test(dir.path());
    let router = app(state.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let server = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let date = "2099-06-02";
    let (client, mut planner) = super::load(&url, date).await.unwrap();
    typed(&mut planner, 'a', "09:00 30 focus Draft");
    let store = state.planning_store().unwrap();
    let old = store.export(&state.paths).unwrap();
    replacement::replace(&state.paths, store, old).unwrap();
    let error = client.replan(date, &planner.request()).await.unwrap_err();
    assert_eq!(
        error
            .downcast_ref::<reqwest::Error>()
            .unwrap()
            .status()
            .unwrap(),
        409
    );
    assert!(planner.dirty());
    assert!(
        state.load_plan(date).unwrap().revisions[0]
            .blocks
            .is_empty()
    );
    let (fresh, _) = super::load(&url, date).await.unwrap();
    assert!(fresh.get_plan(Some(date)).await.is_ok());
    server.abort();
}

#[tokio::test]
async fn spanish_terminal_and_shortcuts_use_the_same_actions() {
    deepblock_server::messages::in_language("es", async {
        let mut p = seeded(false);
        command(&mut p, 'J');
        let ui = screen(&p, 80, 24);
        assert!(ui.contains("SIN GUARDAR"));
        assert!(ui.contains("añadir"));
        assert_eq!(command(&mut p, 's'), Action::Save);
    })
    .await;
}

#[test]
fn shift_the_rest_of_a_day_as_one_undo_unit() {
    let mut p = seeded(false);
    typed(&mut p, 'a', "15:00 30 shallow Read");
    press(&mut p, KeyCode::Home).unwrap();
    command(&mut p, '>');
    let starts = |p: &Planner| {
        p.revision()
            .blocks
            .iter()
            .map(|b| b.start.clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(starts(&p), ["09:15", "10:15", "15:15"]);
    command(&mut p, 'u');
    assert_eq!(starts(&p), ["09:00", "10:00", "15:00"]);
    command(&mut p, 'U');
    assert_eq!(starts(&p), ["09:15", "10:15", "15:15"]);
}

#[test]
fn journal_survives_abrupt_session_end_and_never_rebases_silently() {
    use super::recovery::Journal;
    let dir = tempfile::tempdir().unwrap();
    let mut original = seeded(false);
    let mut next = Planner::new(original.plan.clone()).unwrap();
    let file = Journal::at(dir.path(), "abc", &mut original).unwrap();
    command(&mut original, '>');
    file.persist(&original).unwrap();
    assert!(Journal::at(dir.path(), "abc", &mut next).is_err());
    drop(file);
    let other = Journal::at(dir.path(), "def", &mut next).unwrap();
    assert!(!next.dirty());
    drop(other);
    let recovered = Journal::at(dir.path(), "abc", &mut next).unwrap();
    assert_eq!(next.revision().blocks, original.revision().blocks);
    command(&mut next, 'u');
    assert!(!next.dirty());
    drop(recovered);
    next.plan.revisions[0].blocks[0].label = "Changed".into();
    let stale = Journal::at(dir.path(), "abc", &mut next).unwrap();
    assert!(next.recovered_stale && !next.editable());
    assert!(press(&mut next, KeyCode::Char('s')).is_err());
    assert_eq!(next.plan.revisions[0].blocks[0].label, "Changed");
    stale.clear().unwrap();
    drop(stale);
    let mut fresh = Planner::new(next.plan).unwrap();
    Journal::at(dir.path(), "abc", &mut fresh).unwrap();
    assert!(!fresh.dirty());
}

#[tokio::test]
async fn a_stale_save_explains_how_to_reload_in_both_languages() {
    use deepblock_server::{app, messages::in_language, state::AppState};
    for (language, stale, rejected) in [
        ("en", "Press r to review reload options", "Draft kept."),
        (
            "es",
            "Pulsa r para recargar",
            "Borrador conservado. Error HTTP 400",
        ),
    ] {
        let dir = tempfile::tempdir().unwrap();
        let router = app(AppState::for_test(dir.path()));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        in_language(language, async {
            let date = "2099-06-03";
            let (client, mut planner) = super::load(&url, date).await.unwrap();
            typed(&mut planner, 'a', "09:00 30 focus Draft");
            client.replan(date, &planner.request()).await.unwrap();
            // The same request now builds on a plan that has moved on.
            let error = client.replan(date, &planner.request()).await.unwrap_err();
            let message = super::save_error(&error);
            assert!(message.contains(stale), "{message}");

            let mut invalid = planner.request();
            invalid.base_revision = None;
            let Some(ReplanOperation::Create { fields, .. }) = invalid.operations.first_mut()
            else {
                panic!("expected a created block");
            };
            fields.duration = Some(0);
            let error = client.replan(date, &invalid).await.unwrap_err();
            let message = super::save_error(&error);
            assert!(message.starts_with(rejected), "{message}");
            assert!(!message.contains(stale), "{message}");
        })
        .await;
        server.abort();
    }
}

#[test]
fn a_cancelled_block_is_no_longer_protected() {
    let mut p = seeded(true);
    press(&mut p, KeyCode::End).unwrap();
    assert!(press(&mut p, KeyCode::Char('J')).is_err());

    let mut plan = p.plan.clone();
    plan.revisions[0].blocks[1].status = deepblock_server::models::BlockStatus::Cancelled;
    let mut p = Planner::new(plan).unwrap();
    press(&mut p, KeyCode::End).unwrap();
    command(&mut p, 'J');
    assert_eq!(p.revision().blocks[1].start, "10:15");
}
