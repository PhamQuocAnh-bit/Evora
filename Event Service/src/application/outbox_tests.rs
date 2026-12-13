use std::sync::Mutex;

use async_trait::async_trait;
use uuid::Uuid;

use super::*;
use crate::domain::PendingOutbox;

/// Hàng đợi outbox giả trong bộ nhớ
#[derive(Default)]
struct Outboxes {
    pending: Mutex<Vec<PendingOutbox>>,
    sent: Mutex<Vec<Uuid>>,
    failed: Mutex<Vec<(Uuid, bool, i64)>>,
}

#[async_trait]
impl OutboxStore for Outboxes {
    async fn due_outbox(&self, limit: i64) -> Result<Vec<PendingOutbox>, EventError> {
        Ok(self.pending.lock().unwrap().iter().take(limit as usize).cloned().collect())
    }
    async fn outbox_sent(&self, id: Uuid) -> Result<(), EventError> {
        self.sent.lock().unwrap().push(id);
        Ok(())
    }
    async fn outbox_failed(&self, id: Uuid, _error: &str, give_up: bool, retry_minutes: i64) -> Result<(), EventError> {
        self.failed.lock().unwrap().push((id, give_up, retry_minutes));
        Ok(())
    }
}

/// Bên nhận giả: trả kết quả theo kịch bản cho từng lần gọi
struct Scripted(Mutex<Vec<Result<(), DeliveryError>>>, Mutex<usize>);
#[async_trait]
impl NotificationSender for Scripted {
    async fn deliver(&self, _event: &PendingOutbox) -> Result<(), DeliveryError> {
        *self.1.lock().unwrap() += 1;
        let mut script = self.0.lock().unwrap();
        if script.is_empty() { Ok(()) } else { script.remove(0) }
    }
}

fn pending(attempts: i16) -> PendingOutbox {
    PendingOutbox { id: Uuid::new_v4(), event_type: "quotation.sent".into(), aggregate_type: "quotation".into(), aggregate_id: Uuid::new_v4(), payload: serde_json::json!({}), attempts, created_at: chrono::Utc::now() }
}

fn setup(events: Vec<PendingOutbox>, script: Vec<Result<(), DeliveryError>>) -> (Arc<Outboxes>, Arc<Scripted>, OutboxDispatcher) {
    let repo = Arc::new(Outboxes::default());
    *repo.pending.lock().unwrap() = events;
    let sender = Arc::new(Scripted(Mutex::new(script), Mutex::new(0)));
    (repo.clone(), sender.clone(), OutboxDispatcher::new(repo, sender))
}

#[tokio::test]
async fn delivered_events_are_marked_sent() {
    let (repo, _, d) = setup(vec![pending(0), pending(0)], vec![]);
    assert_eq!(d.dispatch_once(50).await.unwrap(), DispatchReport { sent: 2, retried: 0, failed: 0 });
    assert_eq!(repo.sent.lock().unwrap().len(), 2);
}

#[tokio::test]
async fn unreachable_notification_postpones_the_rest_without_calling_again() {
    let (repo, sender, d) = setup(vec![pending(0), pending(2), pending(0)], vec![Err(DeliveryError::Unreachable("down".into()))]);
    assert_eq!(d.dispatch_once(50).await.unwrap(), DispatchReport { sent: 0, retried: 3, failed: 0 });
    assert_eq!(*sender.1.lock().unwrap(), 1, "không gọi lại Notification khi đã biết không kết nối được");
    // backoff 1, 4, 1 phút theo số lần đã thử
    assert_eq!(repo.failed.lock().unwrap().iter().map(|(_, g, m)| (*g, *m)).collect::<Vec<_>>(), vec![(false, 1), (false, 4), (false, 1)]);
}

#[tokio::test]
async fn one_bad_event_does_not_block_others() {
    let (repo, _, d) = setup(vec![pending(0), pending(0)], vec![Err(DeliveryError::Retry("500".into())), Ok(())]);
    assert_eq!(d.dispatch_once(50).await.unwrap(), DispatchReport { sent: 1, retried: 1, failed: 0 });
    assert_eq!(repo.sent.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn rejected_or_exhausted_events_are_failed() {
    let (repo, _, d) = setup(vec![pending(0), pending(MAX_OUTBOX_ATTEMPTS - 1)], vec![Err(DeliveryError::Rejected("422".into())), Err(DeliveryError::Retry("500".into()))]);
    assert_eq!(d.dispatch_once(50).await.unwrap(), DispatchReport { sent: 0, retried: 0, failed: 2 });
    assert!(repo.failed.lock().unwrap().iter().all(|(_, give_up, _)| *give_up));
}
