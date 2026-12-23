use serde::Serialize;
use std::sync::{Arc, Mutex};
use tokio::sync::broadcast;

use crate::models::InteractionMode;

#[derive(Clone, Debug, Serialize)]
pub struct WsEvent {
    pub sequence: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    pub event: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub r#type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mode: Option<InteractionMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub generation: Option<String>,
}

#[derive(Clone, Debug)]
pub struct EventBus {
    sequence: Arc<Mutex<u64>>,
    sender: broadcast::Sender<WsEvent>,
}

impl EventBus {
    pub fn new() -> Self {
        let (sender, _) = broadcast::channel(64);
        Self {
            sender,
            sequence: Arc::default(),
        }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<WsEvent> {
        self.sender.subscribe()
    }

    fn publish(&self, mut event: WsEvent) {
        // Assign and publish under one short lock so concurrent dates stay ordered.
        let mut sequence = self.sequence.lock().unwrap_or_else(|e| e.into_inner());
        *sequence += 1;
        event.sequence = *sequence;
        let _ = self.sender.send(event);
    }
    pub fn send_refresh(&self, kind: &str) {
        self.refresh(kind, None)
    }
    pub fn send_day(&self, kind: &str, date: &str) {
        self.refresh(kind, Some(date.into()))
    }
    fn refresh(&self, kind: &str, date: Option<String>) {
        self.publish(WsEvent {
            sequence: 0,
            date,
            event: "refresh".to_string(),
            r#type: Some(kind.to_string()),
            mode: None,
            generation: None,
        });
    }

    pub fn send_mode_changed(&self, mode: InteractionMode) {
        self.publish(WsEvent {
            sequence: 0,
            date: None,
            event: "mode_changed".to_string(),
            r#type: None,
            mode: Some(mode),
            generation: None,
        });
    }

    pub fn send_dataset_replaced(&self, generation: String) {
        self.publish(WsEvent {
            sequence: 0,
            date: None,
            event: "dataset_replaced".into(),
            r#type: None,
            mode: None,
            generation: Some(generation),
        });
    }
}

impl Default for EventBus {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn all_producers_share_one_ordered_stream_without_plan_content() {
        let bus = EventBus::new();
        let mut events = bus.subscribe();
        bus.clone().send_day("plan_replanned", "2050-06-07");
        bus.send_refresh("config_updated");
        let first = events.try_recv().unwrap();
        assert_eq!(first.date.as_deref(), Some("2050-06-07"));
        let second = events.try_recv().unwrap();
        assert_eq!(first.sequence + 1, second.sequence);
        assert!(second.date.is_none());
    }
}
