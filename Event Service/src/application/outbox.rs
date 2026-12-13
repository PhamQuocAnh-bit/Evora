//! T-310: tiến trình nền gửi `outbox_events` sang Notification Service theo lô; lỗi ⇒ thử lại backoff 1, 2, 4… phút.
//! Notification tắt chỉ làm sự kiện chờ lâu hơn – nghiệp vụ của Event không bị chặn.

use std::sync::Arc;

use crate::{
    domain::{EventError, MAX_OUTBOX_ATTEMPTS, outbox_backoff_minutes},
    ports::{DeliveryError, NotificationSender, OutboxStore},
};

pub struct OutboxDispatcher {
    repository: Arc<dyn OutboxStore>,
    sender: Arc<dyn NotificationSender>,
}

/// Kết quả một lượt gửi
#[derive(Debug, Default, PartialEq, Eq)]
pub struct DispatchReport {
    pub sent: usize,
    pub retried: usize,
    pub failed: usize,
}

impl OutboxDispatcher {
    pub fn new(repository: Arc<dyn OutboxStore>, sender: Arc<dyn NotificationSender>) -> Self {
        Self { repository, sender }
    }

    /// Gửi một lô sự kiện đến hạn theo thứ tự phát sinh. Không kết nối được ⇒ hẹn lại phần còn lại của lô (khỏi chờ timeout
    /// từng sự kiện); lỗi riêng một sự kiện (5xx) ⇒ chỉ sự kiện đó thử lại; 422 ⇒ failed ngay.
    pub async fn dispatch_once(&self, batch: i64) -> Result<DispatchReport, EventError> {
        let mut report = DispatchReport::default();
        let due = self.repository.due_outbox(batch).await?;
        let mut unreachable: Option<String> = None;
        for event in &due {
            let outcome = match &unreachable {
                // Đã biết Notification không phản hồi: hẹn lại luôn, không chờ timeout từng sự kiện
                Some(error) => Err(DeliveryError::Unreachable(error.clone())),
                None => self.sender.deliver(event).await,
            };
            match outcome {
                Ok(()) => {
                    self.repository.outbox_sent(event.id).await?;
                    report.sent += 1;
                }
                Err(DeliveryError::Rejected(error)) => {
                    tracing::error!(id = %event.id, event_type = %event.event_type, %error, "Notification từ chối sự kiện – đánh dấu failed");
                    self.repository.outbox_failed(event.id, &error, true, 0).await?;
                    report.failed += 1;
                }
                Err(failure) => {
                    let (error, down) = match failure {
                        DeliveryError::Unreachable(error) => (error, true),
                        DeliveryError::Retry(error) | DeliveryError::Rejected(error) => (error, false),
                    };
                    let give_up = event.attempts + 1 >= MAX_OUTBOX_ATTEMPTS;
                    self.repository.outbox_failed(event.id, &error, give_up, outbox_backoff_minutes(event.attempts)).await?;
                    if give_up { report.failed += 1 } else { report.retried += 1 }
                    if unreachable.is_none() {
                        tracing::warn!(id = %event.id, attempts = event.attempts + 1, %error, "gửi sự kiện sang Notification lỗi – thử lại sau");
                    }
                    // Không kết nối được: các sự kiện còn lại của lô hẹn lại luôn; lỗi riêng một sự kiện thì gửi tiếp các sự kiện khác
                    if down && unreachable.is_none() {
                        unreachable = Some(error);
                    }
                }
            }
        }
        Ok(report)
    }
}

#[cfg(test)]
#[path = "outbox_tests.rs"]
mod tests;
