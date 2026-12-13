//! T-304: hỏi File Service số tệp minh chứng của một báo cáo công việc
//! (`GET /internal/attachments/count?entity_type=task_progress&entity_id=…`, khóa `x-internal-service-key`).

use std::collections::BTreeMap;

use async_trait::async_trait;
use serde::Deserialize;
use uuid::Uuid;

use crate::{domain::EventError, ports::EvidenceCounter};

pub struct FileClient {
    http: reqwest::Client,
    base_url: String,
    key: String,
}

impl FileClient {
    pub fn new(base_url: String, key: String) -> Result<Self, String> {
        let http = reqwest::Client::builder().timeout(std::time::Duration::from_secs(5)).build().map_err(|e| e.to_string())?;
        Ok(Self { http, base_url: base_url.trim_end_matches('/').to_owned(), key })
    }
}

#[derive(Deserialize)]
struct Count {
    #[serde(default)]
    by_document_type: BTreeMap<String, i64>,
}

#[async_trait]
impl EvidenceCounter for FileClient {
    async fn evidence_count(&self, report_id: Uuid) -> Result<i64, EventError> {
        let response = self
            .http
            .get(format!("{}/internal/attachments/count?entity_type=task_progress&entity_id={report_id}", self.base_url))
            .header("x-internal-service-key", &self.key)
            .send()
            .await
            .map_err(|error| {
                tracing::warn!(%error, "không kết nối được File Service để kiểm minh chứng");
                EventError::FileServiceUnavailable
            })?;
        if !response.status().is_success() {
            tracing::warn!(status = %response.status(), "File Service từ chối đếm minh chứng");
            return Err(EventError::FileServiceUnavailable);
        }
        let count: Count = response.json().await.map_err(|_| EventError::FileServiceUnavailable)?;
        // Chỉ tài liệu / hình ảnh minh chứng (document_type = evidence); hóa đơn, giấy tờ là tùy chọn (UC-11 bước 8)
        Ok(count.by_document_type.get("evidence").copied().unwrap_or(0))
    }

    async fn file_links(&self, file_id: Uuid) -> Result<Option<(String, Vec<(String, Uuid)>)>, EventError> {
        let response = self
            .http
            .get(format!("{}/internal/files/{file_id}/attachments", self.base_url))
            .header("x-internal-service-key", &self.key)
            .send()
            .await
            .map_err(|error| {
                tracing::warn!(%error, "không kết nối được File Service để kiểm minh chứng khoản chi");
                EventError::FileServiceUnavailable
            })?;
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(None);
        }
        if !response.status().is_success() {
            tracing::warn!(status = %response.status(), "File Service từ chối tra tệp minh chứng");
            return Err(EventError::FileServiceUnavailable);
        }
        let links: Links = response.json().await.map_err(|_| EventError::FileServiceUnavailable)?;
        Ok(Some((links.status, links.attachments.into_iter().map(|a| (a.entity_type, a.entity_id)).collect())))
    }
}

#[derive(Deserialize)]
struct Links {
    status: String,
    #[serde(default)]
    attachments: Vec<Link>,
}
#[derive(Deserialize)]
struct Link {
    entity_type: String,
    entity_id: Uuid,
}

/// Chưa cấu hình FILE_INTERNAL_URL: không kiểm được minh chứng ⇒ từ chối gửi xác nhận (fail-closed)
pub struct NoFiles;

#[async_trait]
impl EvidenceCounter for NoFiles {
    async fn evidence_count(&self, _report_id: Uuid) -> Result<i64, EventError> {
        Err(EventError::FileServiceUnavailable)
    }
}
