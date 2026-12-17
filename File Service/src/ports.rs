//! Cổng (port) của File Service – lõi nghiệp vụ chỉ biết các trait này

use std::time::Duration;

use chrono::{DateTime, Utc};
use serde::Serialize;
use uuid::Uuid;

use crate::domain::{Access, Action, CheckedContent, EntityType, FileError, FileKind, Principal};

/// Kho đối tượng (S3 / MinIO / R2). Adapter `s3` dùng thật; `memory` chỉ cho unit test.
#[async_trait::async_trait]
pub trait Storage: Send + Sync {
    /// Ghi vào `files.storage_provider`: local | minio | s3
    fn provider(&self) -> &'static str;
    /// URL ký sẵn cho trình duyệt PUT thẳng lên kho; kho chỉ nhận đúng Content-Type và kích thước đã ký
    fn presign_put(&self, key: &str, content_type: &str, size: u64, ttl: Duration) -> Result<String, FileError>;
    /// URL ký sẵn tải xuống, kèm Content-Disposition: attachment
    fn presign_get(&self, key: &str, disposition: &str, content_type: &str, ttl: Duration) -> Result<String, FileError>;
    /// Đọc object; `Ok(None)` khi chưa có; `Err(TooLarge)` khi vượt `max_bytes`
    async fn read(&self, key: &str, max_bytes: u64) -> Result<Option<Vec<u8>>, FileError>;
    async fn write(&self, key: &str, content_type: &str, bytes: Vec<u8>) -> Result<(), FileError>;
    async fn delete(&self, key: &str) -> Result<(), FileError>;
}

/// Hỏi Event Service người dùng có quyền gì với đối tượng nghiệp vụ (fail-closed khi không hỏi được)
#[async_trait::async_trait]
pub trait AccessPolicy: Send + Sync {
    async fn check(&self, token: &str, entity_type: EntityType, entity_id: Uuid, action: Action, uploaded_by_me: bool) -> Result<Access, FileError>;
}

/// Đăng nhập: đọc access token do Identity Service phát
#[async_trait::async_trait]
pub trait Authenticator: Send + Sync {
    async fn authenticate(&self, token: &str) -> Result<Principal, FileError>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewFile {
    pub id: Uuid,
    pub original_name: String,
    pub storage_key: String,
    pub storage_provider: &'static str,
    pub declared_mime: &'static str,
    pub file_kind: FileKind,
    pub size_bytes: u64,
    pub uploaded_by: Uuid,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewAttachment {
    pub event_id: Uuid,
    pub entity_type: EntityType,
    pub entity_id: Uuid,
    pub document_type: Option<String>,
    pub title: Option<String>,
    pub is_customer_visible: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileRecord {
    pub id: Uuid,
    pub original_name: String,
    pub storage_key: String,
    pub declared_mime: String,
    pub mime_type: Option<String>,
    pub size_bytes: i64,
    pub status: String,
    pub uploaded_by: Uuid,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AttachmentRecord {
    pub entity_type: EntityType,
    pub entity_id: Uuid,
    pub is_customer_visible: bool,
}

/// Tệp hiển thị trong danh sách đính kèm của một đối tượng
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FileView {
    pub id: Uuid,
    pub original_name: String,
    pub mime_type: Option<String>,
    pub file_kind: String,
    pub size_bytes: i64,
    pub status: String,
    pub document_type: Option<String>,
    pub title: Option<String>,
    pub is_customer_visible: bool,
    pub uploaded_by: Uuid,
    pub uploaded_at: Option<DateTime<Utc>>,
}

#[async_trait::async_trait]
pub trait FileRepository: Send + Sync {
    /// Tạo tệp `pending` và bản ghi đính kèm trong một giao dịch
    async fn create_pending(&self, file: NewFile, attachment: NewAttachment) -> Result<(), FileError>;
    async fn get(&self, id: Uuid) -> Result<Option<FileRecord>, FileError>;
    async fn attachments(&self, file_id: Uuid) -> Result<Vec<AttachmentRecord>, FileError>;
    /// `pending` → `active`; false khi tệp không còn `pending` (đã xử lý ở lời gọi khác)
    async fn mark_active(&self, id: Uuid, checked: &CheckedContent) -> Result<bool, FileError>;
    /// `pending` → `rejected`
    async fn mark_rejected(&self, id: Uuid, reason: &str) -> Result<bool, FileError>;
    /// `active` → `deleted` (xóa mềm; object giữ theo chính sách lưu trữ)
    async fn soft_delete(&self, id: Uuid) -> Result<bool, FileError>;
    /// Đánh dấu tệp của báo cáo công việc cho khách xem; false khi tệp không thuộc loại chia sẻ được (hóa đơn, chứng từ chi)
    async fn set_customer_visible(&self, id: Uuid, visible: bool) -> Result<bool, FileError>;
    async fn list_for_entity(&self, entity_type: EntityType, entity_id: Uuid, customer_only: bool) -> Result<Vec<FileView>, FileError>;
    /// T-304: số tệp `active` gắn với một đối tượng, theo loại chứng từ (NULL ⇒ "other")
    async fn count_active(&self, entity_type: EntityType, entity_id: Uuid) -> Result<Vec<(String, i64)>, FileError>;
    /// Tệp `pending` tạo trước `before` (job dọn)
    async fn stale_pending(&self, before: DateTime<Utc>, limit: i64) -> Result<Vec<Uuid>, FileError>;
}
