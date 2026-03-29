use serde::Serialize;
use tokio::sync::broadcast;

/// A live streaming event from agent execution, broadcast to CLI/dashboard/SSE.
/// Per PRD §11.2/§4.4: "Tokens stream to agent actor, event bus, and log simultaneously."
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum StreamEvent {
    /// A text token delta from the LLM.
    TextDelta {
        agent_id: String,
        task_id: String,
        text: String,
    },
    /// Agent invoked a tool.
    ToolCall {
        agent_id: String,
        task_id: String,
        tool_name: String,
        tool_id: String,
    },
    /// Tool execution completed.
    ToolResult {
        agent_id: String,
        task_id: String,
        tool_name: String,
        tool_id: String,
        is_error: bool,
    },
    /// LLM turn completed with token counts.
    TurnComplete {
        agent_id: String,
        task_id: String,
        input_tokens: u64,
        output_tokens: u64,
        iteration: u32,
    },
    /// Agent run completed.
    RunComplete {
        agent_id: String,
        task_id: String,
        total_iterations: u32,
        total_input_tokens: u64,
        total_output_tokens: u64,
    },
    /// Error during agent execution.
    Error {
        agent_id: String,
        task_id: String,
        error: String,
    },
}

/// Fan-out channel for streaming LLM events to multiple consumers.
///
/// Uses `tokio::sync::broadcast` so multiple subscribers (SSE, CLI watch,
/// dashboard WebSocket) can each receive all events independently.
#[derive(Clone)]
pub struct StreamFanOut {
    sender: broadcast::Sender<StreamEvent>,
}

impl StreamFanOut {
    /// Create a new fan-out channel with the given capacity.
    pub fn new(capacity: usize) -> Self {
        let (sender, _) = broadcast::channel(capacity);
        Self { sender }
    }

    /// Broadcast an event to all subscribers. Silently drops if no subscribers.
    pub fn send(&self, event: StreamEvent) {
        // broadcast::send returns Err only if there are no receivers, which is fine
        let _ = self.sender.send(event);
    }

    /// Subscribe to receive streaming events.
    pub fn subscribe(&self) -> broadcast::Receiver<StreamEvent> {
        self.sender.subscribe()
    }

    /// Get the number of active subscribers.
    pub fn subscriber_count(&self) -> usize {
        self.sender.receiver_count()
    }
}

impl Default for StreamFanOut {
    fn default() -> Self {
        Self::new(1024)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn fanout_broadcasts_to_subscribers() {
        let fanout = StreamFanOut::new(16);
        let mut rx1 = fanout.subscribe();
        let mut rx2 = fanout.subscribe();

        fanout.send(StreamEvent::TextDelta {
            agent_id: "backend".into(),
            task_id: "task-1".into(),
            text: "Hello".into(),
        });

        let e1 = rx1.recv().await.unwrap();
        let e2 = rx2.recv().await.unwrap();

        assert!(matches!(&e1, StreamEvent::TextDelta { text, .. } if text == "Hello"));
        assert!(matches!(&e2, StreamEvent::TextDelta { text, .. } if text == "Hello"));
    }

    #[test]
    fn fanout_no_subscribers_ok() {
        let fanout = StreamFanOut::new(16);
        // Should not panic even without subscribers
        fanout.send(StreamEvent::TextDelta {
            agent_id: "backend".into(),
            task_id: "task-1".into(),
            text: "nobody listening".into(),
        });
    }

    #[tokio::test]
    async fn fanout_subscriber_count() {
        let fanout = StreamFanOut::new(16);
        assert_eq!(fanout.subscriber_count(), 0);

        let _rx1 = fanout.subscribe();
        assert_eq!(fanout.subscriber_count(), 1);

        let _rx2 = fanout.subscribe();
        assert_eq!(fanout.subscriber_count(), 2);

        drop(_rx1);
        // Note: broadcast subscriber_count may not update immediately on drop
    }

    #[tokio::test]
    async fn fanout_multiple_event_types() {
        let fanout = StreamFanOut::new(16);
        let mut rx = fanout.subscribe();

        fanout.send(StreamEvent::TextDelta {
            agent_id: "backend".into(),
            task_id: "t1".into(),
            text: "thinking...".into(),
        });
        fanout.send(StreamEvent::ToolCall {
            agent_id: "backend".into(),
            task_id: "t1".into(),
            tool_name: "write_file".into(),
            tool_id: "tc_1".into(),
        });
        fanout.send(StreamEvent::RunComplete {
            agent_id: "backend".into(),
            task_id: "t1".into(),
            total_iterations: 2,
            total_input_tokens: 500,
            total_output_tokens: 200,
        });

        let e1 = rx.recv().await.unwrap();
        assert!(matches!(e1, StreamEvent::TextDelta { .. }));

        let e2 = rx.recv().await.unwrap();
        assert!(matches!(e2, StreamEvent::ToolCall { tool_name, .. } if tool_name == "write_file"));

        let e3 = rx.recv().await.unwrap();
        assert!(matches!(
            e3,
            StreamEvent::RunComplete {
                total_iterations: 2,
                ..
            }
        ));
    }

    #[test]
    fn stream_event_serializes() {
        let event = StreamEvent::TextDelta {
            agent_id: "backend".into(),
            task_id: "task-1".into(),
            text: "Hello".into(),
        };
        let json = serde_json::to_string(&event).unwrap();
        assert!(json.contains("\"type\":\"text_delta\""));
        assert!(json.contains("\"text\":\"Hello\""));
    }
}
