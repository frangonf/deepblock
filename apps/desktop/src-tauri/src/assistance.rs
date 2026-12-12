//! An explicit, short-lived focus card. The executor owns only its own window.
use crate::DesktopRuntimeState;
use chrono::{Local, Timelike};
use deepblock_server::{
    models::{Block, BlockStatus, DayPlan},
    routes::storage::GENERATION_HEADER,
};
use serde::Serialize;
use std::{
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use uuid::Uuid;

const ERROR: &str = "pinFailed";

#[derive(Clone, Serialize)]
pub struct Card {
    token: String,
    label: String,
    next_action: Option<String>,
}

#[derive(Default)]
pub struct Pins(Mutex<Option<Card>>);

fn active(plan: &DayPlan, date: &str, minute: u32, block_id: &str) -> Option<Block> {
    if plan.date != date {
        return None;
    }
    let block = plan
        .active_revision()?
        .blocks
        .iter()
        .find(|block| block.id == block_id)?;
    let start = chrono::NaiveTime::parse_from_str(&block.start, "%H:%M")
        .ok()?
        .num_seconds_from_midnight()
        / 60;
    if matches!(block.status, BlockStatus::Done | BlockStatus::Cancelled)
        || !(start..start + u32::from(block.duration)).contains(&minute)
    {
        return None;
    }
    Some(block.clone())
}

pub(crate) async fn current(
    app: &tauri::AppHandle,
    generation: &str,
    expected: &Block,
) -> Option<Block> {
    let base = app.state::<DesktopRuntimeState>().api_base_url.clone();
    let mut url = reqwest::Url::parse(&base).ok()?;
    if url.scheme() != "http"
        || !url.host_str().is_some_and(|host| {
            host == "localhost"
                || host
                    .trim_matches(['[', ']'])
                    .parse::<std::net::IpAddr>()
                    .is_ok_and(|ip| ip.is_loopback())
        })
    {
        return None;
    }
    url.set_path("/plan/today");
    let response = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(3))
        .build()
        .ok()?
        .get(url)
        .send()
        .await
        .ok()?;
    if !response.status().is_success() || response.headers().get(GENERATION_HEADER)? != generation {
        return None;
    }
    let plan = response.json::<DayPlan>().await.ok()?;
    let now = Local::now();
    active(
        &plan,
        &now.date_naive().to_string(),
        now.hour() * 60 + now.minute(),
        &expected.id,
    )
    .filter(|block| block == expected)
}

#[tauri::command]
pub fn focus_card(pins: tauri::State<'_, Pins>) -> Result<Option<Card>, &'static str> {
    Ok(pins.0.lock().map_err(|_| ERROR)?.clone())
}

fn clear(app: &tauri::AppHandle, token: &str) {
    if let Ok(mut state) = app.state::<Pins>().0.lock()
        && state.as_ref().is_some_and(|card| card.token == token)
    {
        *state = None;
    }
}

pub fn close_all(app: &tauri::AppHandle) {
    let token = app
        .state::<Pins>()
        .0
        .lock()
        .ok()
        .and_then(|pin| pin.as_ref().map(|card| card.token.clone()));
    if let Some(token) = token {
        let _ = unpin_focus(app.clone(), token);
    }
}

#[tauri::command]
pub fn unpin_focus(app: tauri::AppHandle, token: String) -> Result<(), &'static str> {
    if app
        .state::<Pins>()
        .0
        .lock()
        .map_err(|_| ERROR)?
        .as_ref()
        .is_none_or(|card| card.token != token)
    {
        return Err(ERROR);
    }
    if let Some(window) = app.get_webview_window(&token) {
        window.destroy().map_err(|_| ERROR)?;
    }
    clear(&app, &token);
    Ok(())
}

#[tauri::command]
pub async fn pin_focus(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    block: Block,
    generation: String,
) -> Result<Card, &'static str> {
    if window.label() != "main" || current(&app, &generation, &block).await.is_none() {
        return Err(ERROR);
    }
    let token = format!("focus-{}", Uuid::new_v4());
    let card = Card {
        token: token.clone(),
        label: block.label.clone(),
        next_action: block.next_action.clone(),
    };
    {
        let pins = app.state::<Pins>();
        let mut state = pins.0.lock().map_err(|_| ERROR)?;
        if state.is_some() {
            return Err(ERROR);
        }
        *state = Some(card.clone());
    }
    let result = WebviewWindowBuilder::new(&app, &token, WebviewUrl::App("index.html".into()))
        .title("DeepBlock")
        .inner_size(350., 185.)
        .always_on_top(true)
        .focused(false)
        .initialization_script("window.__DEEPBLOCK_FOCUS_CARD__ = true")
        .build();
    let Ok(companion) = result else {
        clear(&app, &token);
        return Err(ERROR);
    };
    let owner = app.clone();
    let key = token.clone();
    companion.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            clear(&owner, &key);
        }
    });
    tauri::async_runtime::spawn(async move {
        let started = Instant::now();
        loop {
            tokio::time::sleep(Duration::from_secs(10)).await;
            if app.get_webview_window(&token).is_none() {
                clear(&app, &token);
                break;
            }
            if started.elapsed() >= Duration::from_secs(900)
                || current(&app, &generation, &block).await.is_none()
            {
                let _ = unpin_focus(app, token);
                break;
            }
        }
    });
    Ok(card)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_a_current_unfinished_saved_block_can_be_pinned() {
        let mut plan = DayPlan::new("2028-01-03");
        let block = Block::from_request(
            serde_json::from_value(
                serde_json::json!({"label":"Test","start":"09:00","duration":30}),
            )
            .unwrap(),
            &[],
        );
        let id = block.id.clone();
        plan.revisions[0].blocks.push(block);
        let date = "2028-01-03";
        assert!(active(&plan, date, 540, &id).is_some());
        assert!(active(&plan, date, 539, &id).is_none());
        assert!(active(&plan, date, 570, &id).is_none());
        assert!(active(&plan, "2028-01-04", 550, &id).is_none());
        for status in [BlockStatus::Done, BlockStatus::Cancelled] {
            plan.revisions[0].blocks[0].status = status;
            assert!(active(&plan, date, 550, &id).is_none());
        }
    }
}
