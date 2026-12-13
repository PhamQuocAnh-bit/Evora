//! Gửi sự kiện outbox sang Notification Service (`POST /internal/events`, khóa `x-internal-service-key`) – T-310.

use async_trait::async_trait;

use crate::{
    domain::PendingOutbox,
    ports::{DeliveryError, NotificationSender},
};

pub struct NotificationClient {
    http: reqwest::Client,
    base_url: String,
    key: String,
}

impl NotificationClient {
    pub fn new(base_url: String, key: String) -> Result<Self, String> {
        let http = reqwest::Client::builder().timeout(std::time::Duration::from_secs(5)).build().map_err(|e| e.to_string())?;
        Ok(Self { http, base_url: base_url.trim_end_matches('/').to_owned(), key })
    }
}

#[async_trait]
impl NotificationSender for NotificationClient {
    async fn deliver(&self, event: &PendingOutbox) -> Result<(), DeliveryError> {
        let body = serde_json::json!({
            "id": event.id,
            "event_type": event.event_type,
            "aggregate_type": event.aggregate_type,
            "aggregate_id": event.aggregate_id,
            "payload": event.payload,
        });
        let response = self
            .http
            .post(format!("{}/internal/events", self.base_url))
            .header("x-internal-service-key", &self.key)
            .json(&body)
            .send()
            .await
            .map_err(|e| DeliveryError::Unreachable(format!("không kết nối được Notification Service: {e}")))?;
        let status = response.status();
        // 201 vừa tạo / 200 đã xử lý trước đó (gửi lại) – đều là đã giao
        if status.is_success() {
            return Ok(());
        }
        let detail = response.text().await.unwrap_or_default().chars().take(300).collect::<String>();
        // 422: dữ liệu sự kiện sai – gửi lại cũng không thành công ⇒ đánh dấu failed ngay
        if status == reqwest::StatusCode::UNPROCESSABLE_ENTITY {
            return Err(DeliveryError::Rejected(format!("{status}: {detail}")));
        }
        Err(DeliveryError::Retry(format!("{status}: {detail}")))
    }
}

/// Không cấu hình NOTIFICATION_INTERNAL_URL: giữ sự kiện ở trạng thái pending (thử lại sau), không mất thông báo
pub struct NoNotification;

#[async_trait]
impl NotificationSender for NoNotification {
    async fn deliver(&self, _event: &PendingOutbox) -> Result<(), DeliveryError> {
        Err(DeliveryError::Unreachable("NOTIFICATION_INTERNAL_URL chưa cấu hình".into()))
    }
}
