//! Cổng (port) của Notification Service – application chỉ phụ thuộc các trait này

use async_trait::async_trait;
use uuid::Uuid;

use crate::domain::{IncomingEvent, IngestOutcome, Notification, NotifyError, PendingEmail, Principal};

#[async_trait]
pub trait NotificationRepository: Send + Sync {
    /// Ghi processed_events + thông báo + email trong MỘT giao dịch; event_id đã có ⇒ `created = false`, không ghi gì
    async fn ingest(&self, event: &IncomingEvent) -> Result<IngestOutcome, NotifyError>;
    /// Thông báo gửi cho người dùng hoặc cho một quyền người dùng đang có, mới nhất trước
    async fn list(&self, user: Uuid, permissions: &[String], limit: i64) -> Result<Vec<Notification>, NotifyError>;
    async fn unread_count(&self, user: Uuid, permissions: &[String]) -> Result<i64, NotifyError>;
    /// Đánh dấu đã đọc (ids rỗng = tất cả); id không thuộc người dùng bị bỏ qua (không lộ tồn tại)
    async fn mark_read(&self, user: Uuid, permissions: &[String], ids: &[Uuid]) -> Result<u64, NotifyError>;
    /// Lấy và khóa một lô email đến hạn gửi
    async fn due_emails(&self, limit: i64) -> Result<Vec<PendingEmail>, NotifyError>;
    async fn email_sent(&self, id: Uuid) -> Result<(), NotifyError>;
    /// Ghi lỗi; `give_up` ⇒ status failed, ngược lại hẹn lần thử sau `retry_minutes`
    async fn email_failed(&self, id: Uuid, error: &str, give_up: bool, retry_minutes: i64) -> Result<(), NotifyError>;
}

#[async_trait]
pub trait Authenticator: Send + Sync {
    async fn authenticate(&self, token: &str) -> Result<Principal, NotifyError>;
}

/// Gửi email. Dev: `LogMailer` chỉ ghi log (SMTP tắt – không gửi mail thật). SMTP thật bổ sung sau (T-311).
#[async_trait]
pub trait Mailer: Send + Sync {
    async fn send(&self, to: &str, subject: &str, body: &str) -> Result<(), String>;
}
