//! Outbox (T-310, ERD A.31): sự kiện nghiệp vụ gửi sang Notification Service.
//! Use case dựng sự kiện từ kết quả ghi dữ liệu; repository ghi `outbox_events` trong CÙNG giao dịch với thay đổi đó.

use serde::Serialize;
use uuid::Uuid;

use super::NewNotification;

/// Thư điện tử cần gửi (Notification ghi email_logs; dev: SMTP tắt – chỉ ghi log)
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct OutboxEmail {
    pub to: String,
    pub subject: String,
    pub body: String,
}

/// Một sự kiện nghiệp vụ: thông báo trong hệ thống + email phát sinh từ một thay đổi dữ liệu
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OutboxEvent {
    pub event_type: &'static str,
    pub aggregate_type: &'static str,
    pub aggregate_id: Uuid,
    pub notifications: Vec<NewNotification>,
    pub emails: Vec<OutboxEmail>,
}

impl OutboxEvent {
    pub fn new(event_type: &'static str, aggregate_type: &'static str, aggregate_id: Uuid) -> Self {
        Self { event_type, aggregate_type, aggregate_id, notifications: Vec::new(), emails: Vec::new() }
    }
    pub fn notify(mut self, notification: NewNotification) -> Self {
        self.notifications.push(notification);
        self
    }
    /// Tiêu đề có thể chứa dữ liệu người dùng nhập: bỏ xuống dòng (chống chèn header) và cắt 300 ký tự (ERD A.44)
    pub fn email(mut self, to: impl Into<String>, subject: impl Into<String>, body: impl Into<String>) -> Self {
        let subject: String = subject.into().replace(['\r', '\n'], " ").chars().take(300).collect();
        self.emails.push(OutboxEmail { to: to.into(), subject, body: body.into() });
        self
    }
    pub fn is_empty(&self) -> bool {
        self.notifications.is_empty() && self.emails.is_empty()
    }

    /// Payload JSONB theo hợp đồng `POST /internal/events` của Notification Service
    pub fn payload(&self) -> serde_json::Value {
        serde_json::json!({
            "notifications": self.notifications.iter().map(|n| serde_json::json!({
                "recipient_id": n.recipient_id,
                "recipient_permission": n.recipient_permission,
                "title": n.title,
                "body": n.body,
                "link": n.link,
            })).collect::<Vec<_>>(),
            "emails": self.emails,
        })
    }
}

/// Sự kiện đã ghi, chờ tiến trình nền gửi sang Notification Service
#[derive(Clone, Debug)]
pub struct PendingOutbox {
    pub id: Uuid,
    pub event_type: String,
    pub aggregate_type: String,
    pub aggregate_id: Uuid,
    pub payload: serde_json::Value,
    pub attempts: i16,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

/// Quá số lần này thì đánh dấu `failed` (không thử nữa – xem last_error)
pub const MAX_OUTBOX_ATTEMPTS: i16 = 10;

/// Lần thử kế tiếp sau `attempts` lần lỗi: 1, 2, 4… phút, trần 60 (ERD A.31)
pub fn outbox_backoff_minutes(attempts: i16) -> i64 {
    (1i64 << attempts.clamp(0, 6)).min(60)
}

/// Dựng các sự kiện outbox từ kết quả ghi (gọi BÊN TRONG giao dịch, trước commit). Không phát gì: `&no_outbox`.
pub type Outbox<'a, T> = &'a (dyn Fn(&T) -> Vec<OutboxEvent> + Send + Sync);

/// Không phát sự kiện nào
pub fn no_outbox<T>(_: &T) -> Vec<OutboxEvent> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn payload_matches_notification_contract() {
        let user = Uuid::new_v4();
        let event = OutboxEvent::new("quotation.sent", "quotation", Uuid::new_v4())
            .notify(NewNotification { recipient_id: Some(user), recipient_permission: None, title: "Báo giá".into(), body: None, link: Some("/khach-hang/bao-gia/x".into()) })
            .notify(NewNotification { recipient_id: None, recipient_permission: Some("request.process"), title: "Mới".into(), body: Some("b".into()), link: None })
            .email("khach@evora.test", "Báo giá Q-1", "Nội dung");
        let p = event.payload();
        assert_eq!(p["notifications"][0]["recipient_id"], serde_json::json!(user));
        assert_eq!(p["notifications"][1]["recipient_permission"], "request.process");
        assert!(p["notifications"][1]["recipient_id"].is_null());
        assert_eq!(p["emails"][0]["to"], "khach@evora.test");
        assert_eq!(p["emails"][0]["subject"], "Báo giá Q-1");
        assert!(!event.is_empty());
        assert!(OutboxEvent::new("x", "y", Uuid::nil()).is_empty(), "sự kiện rỗng không được ghi");
    }

    #[test]
    fn email_subject_cannot_inject_headers_and_is_capped() {
        let event = OutboxEvent::new("x", "y", Uuid::nil()).email("a@evora.test", format!("Tiệc\r\nBcc: x@y.z{}", "á".repeat(400)), "b");
        let subject = &event.emails[0].subject;
        assert!(!subject.contains(['\r', '\n']));
        assert_eq!(subject.chars().count(), 300);
    }

    #[test]
    fn backoff_is_one_two_four_minutes_capped_at_sixty() {
        assert_eq!((0..8).map(outbox_backoff_minutes).collect::<Vec<_>>(), vec![1, 2, 4, 8, 16, 32, 60, 60]);
    }
}
