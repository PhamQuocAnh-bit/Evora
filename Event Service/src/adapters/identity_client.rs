//! Gọi API nội bộ của Identity Service: danh bạ nhân viên (kiểm tra chức danh, email CSKH/Sales).
//! Email nghiệp vụ không còn gửi qua Identity – đi qua outbox → Notification Service (T-310).

use async_trait::async_trait;
use serde::Deserialize;
use uuid::Uuid;

use crate::{domain::EventError, ports::Company};

pub struct IdentityClient {
    http: reqwest::Client,
    base_url: String,
    key: String,
}

#[derive(Deserialize)]
struct DirectoryEntry {
    id: Uuid,
    email: Option<String>,
    roles: Vec<String>,
    #[serde(default = "yes")]
    active: bool,
}
fn yes() -> bool {
    true
}

impl IdentityClient {
    pub fn new(base_url: String, key: String) -> Result<Self, String> {
        let http = reqwest::Client::builder().timeout(std::time::Duration::from_secs(10)).build().map_err(|e| e.to_string())?;
        Ok(Self { http, base_url: base_url.trim_end_matches('/').to_owned(), key })
    }
}

impl IdentityClient {
    async fn directory(&self) -> Result<Vec<DirectoryEntry>, EventError> {
        let response = self
            .http
            .get(format!("{}/internal/directory", self.base_url))
            .header("x-internal-service-key", &self.key)
            .send()
            .await
            .map_err(|error| {
                tracing::error!(%error, "không gọi được danh bạ Identity");
                EventError::DirectoryUnavailable
            })?;
        if !response.status().is_success() {
            tracing::error!(status = %response.status(), "Identity từ chối lời gọi danh bạ (kiểm tra INTERNAL_SERVICE_KEY)");
            return Err(EventError::DirectoryUnavailable);
        }
        response.json().await.map_err(|_| EventError::DirectoryUnavailable)
    }
}

#[async_trait]
impl Company for IdentityClient {
    async fn staff_roles(&self, user_id: Uuid) -> Result<Option<Vec<String>>, EventError> {
        let entries = self.directory().await?;
        // Tài khoản bị khóa / vô hiệu coi như không có chức danh (không phân công được)
        Ok(Some(entries.into_iter().find(|e| e.id == user_id && e.active).map(|e| e.roles).unwrap_or_default()))
    }

    async fn staff_emails(&self, roles: &[&str]) -> Result<Vec<String>, EventError> {
        let mut emails: Vec<String> = self
            .directory()
            .await?
            .into_iter()
            .filter(|e| e.active && e.roles.iter().any(|r| roles.contains(&r.as_str())))
            .filter_map(|e| e.email)
            .filter(|email| email.contains('@'))
            .map(|email| email.to_ascii_lowercase())
            .collect();
        emails.sort();
        emails.dedup();
        Ok(emails)
    }
}

/// Không cấu hình Identity nội bộ: KHÔNG tra được chức danh ⇒ `staff_roles` trả None và mọi thao tác cần kiểm chức danh
/// (tạo sự kiện, phân công) bị từ chối (fail-closed, T-303); không gửi email (chỉ ghi log)
pub struct NoCompany;

#[async_trait]
impl Company for NoCompany {
    async fn staff_roles(&self, _user_id: Uuid) -> Result<Option<Vec<String>>, EventError> {
        Ok(None)
    }
    async fn staff_emails(&self, _roles: &[&str]) -> Result<Vec<String>, EventError> {
        Ok(Vec::new())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// T-706: Identity tắt → lỗi riêng (503 thân thiện), vẫn không cho thao tác
    #[tokio::test]
    async fn unreachable_identity_is_directory_unavailable() {
        let client = IdentityClient::new("http://127.0.0.1:9".into(), "k".repeat(32)).unwrap();
        assert_eq!(client.staff_roles(Uuid::nil()).await, Err(EventError::DirectoryUnavailable));
        assert_eq!(client.staff_emails(&["cskh"]).await, Err(EventError::DirectoryUnavailable));
        assert_eq!(NoCompany.staff_roles(Uuid::nil()).await, Ok(None));
    }
}
