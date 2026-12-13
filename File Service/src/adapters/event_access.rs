//! Hỏi Event Service quyền của người dùng với đối tượng nghiệp vụ: `GET /internal/access`.
//! Gửi kèm khóa nội bộ + access token của người dùng; Event tự suy ra sự kiện từ đối tượng.
//! Không hỏi được (Event tắt, lỗi mạng, phản hồi lạ) → từ chối (fail-closed).

use std::time::Duration;

use reqwest::{Client, StatusCode};
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    domain::{Access, Action, EntityType, FileError, Relation},
    ports::AccessPolicy,
};

pub struct EventAccessClient {
    base_url: String,
    key: String,
    http: Client,
}

#[derive(Deserialize)]
struct AccessBody {
    allowed: bool,
    event_id: Option<Uuid>,
    relation: Option<Relation>,
    /// QLSK phụ trách hoặc Quản lý/Admin: được chia sẻ tệp cho khách (UC-17)
    #[serde(default)]
    can_share_with_customer: bool,
}

impl EventAccessClient {
    pub fn new(base_url: String, key: String) -> Result<Self, String> {
        let http = Client::builder().timeout(Duration::from_secs(5)).build().map_err(|e| e.to_string())?;
        Ok(Self { base_url: base_url.trim_end_matches('/').to_owned(), key, http })
    }

    pub fn url(&self, entity_type: EntityType, entity_id: Uuid, action: Action, uploaded_by_me: bool) -> String {
        // Mọi giá trị là enum / UUID / bool nên không cần mã hóa thêm
        format!(
            "{}/internal/access?entity_type={}&entity_id={entity_id}&action={}&uploaded_by_me={uploaded_by_me}",
            self.base_url,
            entity_type.as_str(),
            action.as_str()
        )
    }
}

#[async_trait::async_trait]
impl AccessPolicy for EventAccessClient {
    async fn check(&self, token: &str, entity_type: EntityType, entity_id: Uuid, action: Action, uploaded_by_me: bool) -> Result<Access, FileError> {
        let response = self
            .http
            .get(self.url(entity_type, entity_id, action, uploaded_by_me))
            .header("x-internal-service-key", &self.key)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|error| {
                tracing::error!(%error, "không gọi được Event Service để kiểm tra quyền");
                FileError::Unavailable
            })?;
        match response.status() {
            StatusCode::OK => {
                let body: AccessBody = response.json().await.map_err(|_| FileError::Unavailable)?;
                // allowed mà thiếu sự kiện / quan hệ là phản hồi lạ → không cho
                if body.allowed && (body.event_id.is_none() || body.relation.is_none()) {
                    tracing::error!("Event trả allowed nhưng thiếu event_id / relation");
                    return Ok(Access::denied());
                }
                Ok(Access { allowed: body.allowed, event_id: body.event_id, relation: body.relation, can_share_with_customer: body.allowed && body.can_share_with_customer })
            }
            // Event trả 403 cho cả "không có quyền" lẫn "đối tượng không tồn tại"
            StatusCode::FORBIDDEN => Ok(Access::denied()),
            // 404 chỉ khi khóa nội bộ sai / Event chưa có endpoint ⇒ lỗi cấu hình, không phải lỗi quyền
            StatusCode::NOT_FOUND => {
                tracing::error!("Event /internal/access trả 404 – kiểm tra INTERNAL_SERVICE_KEY và phiên bản Event Service");
                Err(FileError::Unavailable)
            }
            StatusCode::UNAUTHORIZED => Err(FileError::Unauthorized),
            status => {
                tracing::error!(%status, "Event Service trả lỗi khi kiểm tra quyền");
                Err(FileError::Unavailable)
            }
        }
    }
}

/// Khi chưa cấu hình EVENT_INTERNAL_URL / INTERNAL_SERVICE_KEY: từ chối mọi thao tác
pub struct DenyAll;
#[async_trait::async_trait]
impl AccessPolicy for DenyAll {
    async fn check(&self, _: &str, _: EntityType, _: Uuid, _: Action, _: bool) -> Result<Access, FileError> {
        Err(FileError::Unavailable)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_internal_access_url() {
        let client = EventAccessClient::new("http://127.0.0.1:8083/".into(), "k".repeat(32)).unwrap();
        let id = Uuid::nil();
        assert_eq!(
            client.url(EntityType::Payment, id, Action::View, true),
            "http://127.0.0.1:8083/internal/access?entity_type=payment&entity_id=00000000-0000-0000-0000-000000000000&action=view&uploaded_by_me=true"
        );
    }

    #[tokio::test]
    async fn unreachable_event_service_fails_closed() {
        // Cổng 9 (discard) không có service – lỗi kết nối phải thành Unavailable, không phải cho phép
        let client = EventAccessClient::new("http://127.0.0.1:9".into(), "k".repeat(32)).unwrap();
        assert_eq!(client.check("t", EntityType::EventCost, Uuid::nil(), Action::Upload, false).await, Err(FileError::Unavailable));
        assert_eq!(DenyAll.check("t", EntityType::EventCost, Uuid::nil(), Action::View, false).await, Err(FileError::Unavailable));
    }

    /// Event giả trả mã cố định: 404 (sai khóa nội bộ) → 503; 403 → từ chối; 200 → quyền + can_share
    #[tokio::test]
    async fn maps_event_status_codes() {
        use axum::{Json, Router, http::StatusCode as S, routing::get};
        let serve = |status: S, body: serde_json::Value| async move {
            let app = Router::new().route("/internal/access", get(move || async move { (status, Json(body)) }));
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let address = listener.local_addr().unwrap();
            tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
            EventAccessClient::new(format!("http://{address}"), "k".repeat(32)).unwrap()
        };
        let check = |client: EventAccessClient| async move { client.check("t", EntityType::EventDocument, Uuid::nil(), Action::Upload, false).await };
        assert_eq!(check(serve(S::NOT_FOUND, serde_json::json!({"code": "NOT_FOUND"})).await).await, Err(FileError::Unavailable));
        assert_eq!(check(serve(S::FORBIDDEN, serde_json::json!({"allowed": false})).await).await, Ok(Access::denied()));
        assert_eq!(check(serve(S::UNAUTHORIZED, serde_json::json!({})).await).await, Err(FileError::Unauthorized));
        assert_eq!(check(serve(S::INTERNAL_SERVER_ERROR, serde_json::json!({})).await).await, Err(FileError::Unavailable));
        let event_id = Uuid::new_v4();
        let ok = check(serve(S::OK, serde_json::json!({"allowed": true, "event_id": event_id, "relation": "staff", "can_share_with_customer": true})).await).await.unwrap();
        assert_eq!(ok, Access { allowed: true, event_id: Some(event_id), relation: Some(Relation::Staff), can_share_with_customer: true });
        // allowed nhưng thiếu event_id → coi như từ chối
        assert_eq!(check(serve(S::OK, serde_json::json!({"allowed": true, "relation": "staff"})).await).await, Ok(Access::denied()));
    }
}
