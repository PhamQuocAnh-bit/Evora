//! Use case của Notification Service

use std::sync::Arc;

use uuid::Uuid;

use crate::{
    domain::{IncomingEvent, IngestOutcome, MAX_EMAIL_ATTEMPTS, Notification, NotifyError, Principal, backoff_minutes},
    ports::{Mailer, NotificationRepository},
};

/// Số thông báo tối đa trả về một lần (Front-end hiển thị 50 mới nhất như trước)
pub const MAX_LIST: i64 = 100;

pub struct NotificationUseCases {
    repository: Arc<dyn NotificationRepository>,
    mailer: Arc<dyn Mailer>,
}

impl NotificationUseCases {
    pub fn new(repository: Arc<dyn NotificationRepository>, mailer: Arc<dyn Mailer>) -> Self {
        Self { repository, mailer }
    }

    /// Nhận một sự kiện từ outbox của Event. Gửi lại cùng id ⇒ không tạo trùng (processed_events).
    pub async fn ingest(&self, event: IncomingEvent) -> Result<IngestOutcome, NotifyError> {
        event.validate()?;
        let outcome = self.repository.ingest(&event).await?;
        if outcome.created {
            tracing::info!(event_id = %event.id, event_type = %event.event_type, notifications = outcome.notifications, emails = outcome.emails, "đã nhận sự kiện");
        } else {
            tracing::info!(event_id = %event.id, "sự kiện đã xử lý trước đó – bỏ qua");
        }
        Ok(outcome)
    }

    pub async fn list(&self, p: &Principal, limit: Option<i64>) -> Result<Vec<Notification>, NotifyError> {
        let limit = limit.unwrap_or(50).clamp(1, MAX_LIST);
        self.repository.list(p.user_id, &p.permissions, limit).await
    }

    pub async fn unread_count(&self, p: &Principal) -> Result<i64, NotifyError> {
        self.repository.unread_count(p.user_id, &p.permissions).await
    }

    pub async fn mark_read(&self, p: &Principal, ids: Vec<Uuid>) -> Result<u64, NotifyError> {
        if ids.len() > 200 {
            return Err(NotifyError::Invalid("tối đa 200 thông báo mỗi lần"));
        }
        self.repository.mark_read(p.user_id, &p.permissions, &ids).await
    }

    /// Gửi một lô email đến hạn; trả số email đã xử lý. Lỗi ⇒ thử lại theo backoff, quá 3 lần ⇒ failed.
    pub async fn deliver_emails(&self) -> Result<usize, NotifyError> {
        let batch = self.repository.due_emails(20).await?;
        for email in &batch {
            match self.mailer.send(&email.recipient_email, &email.subject, &email.body).await {
                Ok(()) => self.repository.email_sent(email.id).await?,
                Err(error) => {
                    let attempts = email.attempts + 1;
                    tracing::warn!(id = %email.id, attempts, %error, "gửi email lỗi");
                    self.repository.email_failed(email.id, &error, attempts >= MAX_EMAIL_ATTEMPTS, backoff_minutes(email.attempts)).await?;
                }
            }
        }
        Ok(batch.len())
    }
}

#[cfg(test)]
#[path = "application_tests.rs"]
mod tests;
