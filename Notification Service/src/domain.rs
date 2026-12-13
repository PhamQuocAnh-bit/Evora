//! Miền của Notification Service: sự kiện nhận từ outbox, thông báo, email và luật kiểm tra dữ liệu.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum NotifyError {
    #[error("unauthorized")]
    Unauthorized,
    #[error("forbidden")]
    Forbidden,
    #[error("invalid: {0}")]
    Invalid(&'static str),
    #[error("internal")]
    Internal,
}

/// Người dùng đã xác thực (access token do Identity phát, mang `perms` như Event Service)
#[derive(Clone, Debug)]
pub struct Principal {
    pub user_id: Uuid,
    pub permissions: Vec<String>,
}

pub const CATEGORIES: [&str; 6] = ["request", "quotation", "event", "task", "payment", "system"];

/// Sự kiện nghiệp vụ Event Service gửi từ `outbox_events` (POST /internal/events)
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct IncomingEvent {
    pub id: Uuid,
    pub event_type: String,
    pub aggregate_type: String,
    pub aggregate_id: Uuid,
    pub payload: EventPayload,
}

/// Nội dung sự kiện: các thông báo cần tạo và email cần gửi
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct EventPayload {
    #[serde(default)]
    pub notifications: Vec<NotificationSpec>,
    #[serde(default)]
    pub emails: Vec<EmailSpec>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct NotificationSpec {
    pub recipient_id: Option<Uuid>,
    pub recipient_permission: Option<String>,
    pub category: Option<String>,
    pub title: String,
    pub body: Option<String>,
    pub link: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct EmailSpec {
    pub to: String,
    pub subject: String,
    pub body: String,
}

/// Nhóm thông báo theo loại bản ghi phát sinh (ERD: event_request · quotation · event · task · payment)
pub fn category_of(aggregate_type: &str) -> &'static str {
    match aggregate_type {
        "event_request" => "request",
        "quotation" => "quotation",
        "event" | "event_plan" => "event",
        "task" => "task",
        "payment" => "payment",
        _ => "system",
    }
}

fn chars(value: &str) -> usize {
    value.chars().count()
}

/// Đường dẫn nội bộ của ứng dụng (FE gọi navigate(link)): bắt đầu bằng một "/" duy nhất. Chặn "//host" và "/\host"
/// (trình duyệt hiểu là URL tới máy khác – open redirect), dấu "\" và ký tự điều khiển.
pub fn is_internal_link(link: &str) -> bool {
    link.starts_with('/') && !link.starts_with("//") && !link.contains('\\') && !link.chars().any(char::is_control)
}

impl IncomingEvent {
    /// Kiểm tra theo ràng buộc ERD A.41–A.44 trước khi ghi; sai ⇒ 422 (Event đánh dấu lỗi, không thử lại mãi)
    pub fn validate(&self) -> Result<(), NotifyError> {
        if self.event_type.trim().is_empty() || chars(&self.event_type) > 60 {
            return Err(NotifyError::Invalid("event_type"));
        }
        if self.aggregate_type.trim().is_empty() || chars(&self.aggregate_type) > 30 {
            return Err(NotifyError::Invalid("aggregate_type"));
        }
        if self.payload.notifications.len() > 50 || self.payload.emails.len() > 50 {
            return Err(NotifyError::Invalid("payload quá lớn"));
        }
        for n in &self.payload.notifications {
            if n.recipient_id.is_none() && n.recipient_permission.as_deref().is_none_or(|p| p.trim().is_empty()) {
                return Err(NotifyError::Invalid("thông báo thiếu người nhận"));
            }
            if n.recipient_permission.as_deref().is_some_and(|p| chars(p) > 80) {
                return Err(NotifyError::Invalid("recipient_permission"));
            }
            if n.title.trim().is_empty() || chars(&n.title) > 200 {
                return Err(NotifyError::Invalid("title"));
            }
            if n.link.as_deref().is_some_and(|l| chars(l) > 300 || !is_internal_link(l)) {
                return Err(NotifyError::Invalid("link"));
            }
            if n.category.as_deref().is_some_and(|c| !CATEGORIES.contains(&c)) {
                return Err(NotifyError::Invalid("category"));
            }
        }
        for e in &self.payload.emails {
            let at = e.to.find('@');
            if chars(&e.to) > 254 || at.is_none_or(|i| i == 0 || i + 1 >= e.to.len()) || e.to.contains(char::is_whitespace) {
                return Err(NotifyError::Invalid("email người nhận"));
            }
            if e.subject.trim().is_empty() || chars(&e.subject) > 300 || e.subject.contains(['\r', '\n']) {
                return Err(NotifyError::Invalid("subject"));
            }
        }
        Ok(())
    }

    /// Nhóm của một thông báo: Event ghi rõ thì dùng, không thì suy theo loại bản ghi
    pub fn category_for(&self, spec: &NotificationSpec) -> String {
        spec.category.clone().unwrap_or_else(|| category_of(&self.aggregate_type).to_owned())
    }
}

/// Kết quả nhận một sự kiện
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct IngestOutcome {
    /// false ⇒ đã xử lý trước đó (gửi lại), không tạo gì thêm
    pub created: bool,
    pub notifications: u64,
    pub emails: u64,
}

/// Thông báo trả cho Front-end – giữ hợp đồng JSON cũ của Event Service (`/notifications`) + `category`
#[derive(Debug, Serialize)]
pub struct Notification {
    pub id: Uuid,
    pub category: String,
    pub title: String,
    pub body: Option<String>,
    pub link: Option<String>,
    pub read: bool,
    pub created_at: DateTime<Utc>,
}

/// Email chờ gửi (tiến trình nền)
#[derive(Clone, Debug)]
pub struct PendingEmail {
    pub id: Uuid,
    pub recipient_email: String,
    pub subject: String,
    pub body: String,
    pub attempts: i16,
}

/// Số lần thử tối đa của một email (ERD A.44)
pub const MAX_EMAIL_ATTEMPTS: i16 = 3;

/// Lần thử kế tiếp sau `attempts` lần lỗi: 1, 2, 4… phút (trần 60)
pub fn backoff_minutes(attempts: i16) -> i64 {
    (1i64 << attempts.clamp(0, 6)).min(60)
}

#[cfg(test)]
#[path = "domain_tests.rs"]
pub(crate) mod tests;
