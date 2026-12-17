//! Use case của File Service: xin URL tải lên → hoàn tất (kiểm nội dung) → tải xuống / liệt kê / xóa mềm; job dọn tệp treo

use std::{sync::Arc, time::Duration};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    domain::*,
    ports::{AccessPolicy, FileRepository, FileView, NewAttachment, NewFile, Storage},
};

#[derive(Debug, Clone)]
pub struct Settings {
    /// Tiền tố môi trường trong khóa lưu trữ (dev, staging, prod) – chỉ a-z 0-9 -
    pub env: String,
    pub max_bytes: u64,
    /// Thời hạn URL ký sẵn (5 phút)
    pub url_ttl: Duration,
    /// Tệp `pending` quá thời hạn này bị dọn (24 giờ)
    pub pending_ttl: Duration,
}

#[derive(Debug, Deserialize)]
pub struct UploadIntentInput {
    pub file_name: String,
    pub size_bytes: i64,
    pub entity_type: String,
    pub entity_id: Uuid,
    pub document_type: Option<String>,
    pub title: Option<String>,
    /// Nhân viên chọn cho khách xem (UC-17); tệp khách tự tải lên luôn hiển thị với khách
    pub customer_visible: Option<bool>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct UploadIntent {
    pub file_id: Uuid,
    pub upload_url: String,
    pub method: &'static str,
    /// Trình duyệt phải gửi đúng Content-Type này (đã ký trong URL)
    pub content_type: &'static str,
    pub expires_in: u64,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct DownloadUrl {
    pub url: String,
    pub expires_in: u64,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Completed {
    pub file_id: Uuid,
    pub status: &'static str,
    pub mime_type: String,
}

/// Kết quả đếm tệp đính kèm (GET /internal/attachments/count)
#[derive(Debug, serde::Serialize, PartialEq, Eq)]
pub struct AttachmentCount {
    pub active: i64,
    pub by_document_type: std::collections::BTreeMap<String, i64>,
}

/// T-401: tệp + các đối tượng nó được gắn (GET /internal/files/{id}/attachments) – Event kiểm minh chứng khoản chi
#[derive(Debug, serde::Serialize, PartialEq, Eq)]
pub struct FileLinks {
    pub file_id: Uuid,
    pub status: String,
    pub original_name: String,
    pub attachments: Vec<FileLink>,
}
#[derive(Debug, serde::Serialize, PartialEq, Eq)]
pub struct FileLink {
    pub entity_type: &'static str,
    pub entity_id: Uuid,
}

pub struct FileUseCases {
    repo: Arc<dyn FileRepository>,
    storage: Arc<dyn Storage>,
    access: Arc<dyn AccessPolicy>,
    settings: Settings,
}

impl FileUseCases {
    pub fn new(repo: Arc<dyn FileRepository>, storage: Arc<dyn Storage>, access: Arc<dyn AccessPolicy>, settings: Settings) -> Self {
        Self { repo, storage, access, settings }
    }

    pub async fn create_upload_intent(&self, principal: &Principal, token: &str, input: UploadIntentInput) -> Result<UploadIntent, FileError> {
        let (name, kind) = validate_name(&input.file_name)?;
        let size = validate_size(input.size_bytes, self.settings.max_bytes)?;
        let entity_type = EntityType::parse(&input.entity_type).ok_or(FileError::Validation("Loại đối tượng đính kèm không hợp lệ"))?;
        let document_type = validate_document_type(input.document_type.as_deref())?;
        let title = validate_title(input.title.as_deref())?;
        // Event tự suy ra sự kiện từ đối tượng – không tin event_id do client gửi
        let access = self.access.check(token, entity_type, input.entity_id, Action::Upload, false).await?;
        let event_id = match (access.allowed, access.event_id) {
            (true, Some(event_id)) => event_id,
            _ => return Err(FileError::Forbidden),
        };
        // UC-17: chỉ QLSK phụ trách / Quản lý / Admin được chia sẻ tệp cho khách (không tin client); tệp khách tự tải lên luôn hiển thị với khách
        let is_customer = access.relation == Some(Relation::Customer);
        if input.customer_visible == Some(true) && !is_customer && !access.can_share_with_customer {
            return Err(FileError::Forbidden);
        }
        // Tệp trong góp ý công việc luôn hiển thị cho cả hai bên
        let is_customer_visible = is_customer || entity_type == EntityType::TaskComment || input.customer_visible.unwrap_or(false);

        let id = Uuid::new_v4();
        let extension = name.rsplit_once('.').map(|(_, ext)| ext.to_ascii_lowercase()).unwrap_or_default();
        let file = NewFile {
            id,
            original_name: name,
            storage_key: storage_key(&self.settings.env, Utc::now(), id, &extension),
            storage_provider: self.storage.provider(),
            declared_mime: kind.mime,
            file_kind: kind.kind,
            size_bytes: size,
            uploaded_by: principal.user_id,
        };
        let attachment = NewAttachment { event_id, entity_type, entity_id: input.entity_id, document_type, title, is_customer_visible };
        self.repo.create_pending(file, attachment).await?;
        let upload_url = self.storage.presign_put(&incoming_key(&self.settings.env, id), kind.mime, size, self.settings.url_ttl)?;
        Ok(UploadIntent { file_id: id, upload_url, method: "PUT", content_type: kind.mime, expires_in: self.settings.url_ttl.as_secs() })
    }

    /// Chỉ người tải lên được hoàn tất. Máy chủ đọc tệp tạm, kiểm kích thước + magic bytes + SHA-256,
    /// rồi tự ghi nội dung ĐÃ KIỂM sang khóa chính (client không thể thay tệp sau bước kiểm).
    pub async fn complete(&self, principal: &Principal, id: Uuid) -> Result<Completed, FileError> {
        let file = self.repo.get(id).await?.filter(|f| f.uploaded_by == principal.user_id).ok_or(FileError::NotFound)?;
        match file.status.as_str() {
            "active" => return Ok(Completed { file_id: id, status: "active", mime_type: file.mime_type.unwrap_or(file.declared_mime) }),
            "pending" => {}
            _ => return Err(FileError::Conflict),
        }
        let incoming = incoming_key(&self.settings.env, id);
        let bytes = match self.storage.read(&incoming, file.size_bytes as u64).await {
            Ok(Some(bytes)) => bytes,
            // Chưa PUT xong: giữ pending để client thử lại trong thời hạn URL
            Ok(None) => return Err(FileError::Validation("Chưa nhận được nội dung tệp, vui lòng tải lên lại")),
            Err(FileError::TooLarge) => return self.reject(id, &incoming, "Kích thước tệp không khớp với khai báo").await,
            Err(error) => return Err(error),
        };
        let checked = match verify_content(&file.declared_mime, file.size_bytes as u64, &bytes) {
            Ok(checked) => checked,
            Err(reason) => return self.reject(id, &incoming, reason).await,
        };
        self.storage.write(&file.storage_key, checked.mime, bytes).await?;
        if !self.repo.mark_active(id, &checked).await? {
            return Err(FileError::Conflict);
        }
        if let Err(error) = self.storage.delete(&incoming).await {
            // Không ảnh hưởng người dùng: lifecycle của bucket tự xóa incoming/ sau 1 ngày
            tracing::warn!(?error, %id, "không xóa được tệp tạm");
        }
        Ok(Completed { file_id: id, status: "active", mime_type: checked.mime.to_owned() })
    }

    async fn reject(&self, id: Uuid, incoming: &str, reason: &'static str) -> Result<Completed, FileError> {
        if let Err(error) = self.storage.delete(incoming).await {
            tracing::warn!(?error, %id, "không xóa được tệp bị từ chối");
        }
        self.repo.mark_rejected(id, reason).await?;
        Err(FileError::Rejected(reason))
    }

    /// Hỏi quyền Event ở MỖI lần tải xuống (quyền có thể đã bị thu hồi)
    pub async fn download_url(&self, principal: &Principal, token: &str, id: Uuid) -> Result<DownloadUrl, FileError> {
        let file = self.repo.get(id).await?.filter(|f| f.status == "active").ok_or(FileError::NotFound)?;
        let mut allowed = false;
        for attachment in self.repo.attachments(id).await? {
            let access = self.access.check(token, attachment.entity_type, attachment.entity_id, Action::View, file.uploaded_by == principal.user_id).await?;
            if access.allowed && (access.relation == Some(Relation::Staff) || attachment.is_customer_visible) {
                allowed = true;
                break;
            }
        }
        if !allowed {
            return Err(FileError::Forbidden);
        }
        let content_type = file.mime_type.as_deref().unwrap_or(&file.declared_mime);
        let url = self.storage.presign_get(&file.storage_key, &attachment_disposition(&file.original_name), content_type, self.settings.url_ttl)?;
        Ok(DownloadUrl { url, expires_in: self.settings.url_ttl.as_secs() })
    }

    /// Tệp của một đối tượng nghiệp vụ; khách chỉ thấy tệp được phép hiển thị
    pub async fn list(&self, token: &str, entity_type: &str, entity_id: Uuid) -> Result<Vec<FileView>, FileError> {
        let entity_type = EntityType::parse(entity_type).ok_or(FileError::Validation("Loại đối tượng đính kèm không hợp lệ"))?;
        let access = self.access.check(token, entity_type, entity_id, Action::View, false).await?;
        if !access.allowed {
            return Err(FileError::Forbidden);
        }
        self.repo.list_for_entity(entity_type, entity_id, access.relation != Some(Relation::Staff)).await
    }

    /// Quản lý sự kiện chọn tệp kết quả cho khách xem. Hóa đơn / chứng từ chi luôn là tài liệu nội bộ.
    pub async fn set_customer_visible(&self, token: &str, id: Uuid, visible: bool) -> Result<(), FileError> {
        self.repo.get(id).await?.filter(|f| f.status == "active").ok_or(FileError::NotFound)?;
        for attachment in self.repo.attachments(id).await? {
            let access = self.access.check(token, attachment.entity_type, attachment.entity_id, Action::View, false).await?;
            if access.allowed && access.relation == Some(Relation::Staff) && access.can_share_with_customer {
                return if self.repo.set_customer_visible(id, visible).await? { Ok(()) } else { Err(FileError::Validation("Hóa đơn và chứng từ chi là tài liệu nội bộ, không chia sẻ cho khách")) };
            }
        }
        Err(FileError::Forbidden)
    }

    /// Xóa mềm. Event quyết định ai được xóa (vd. người tải lên hoặc quản lý sự kiện)
    pub async fn delete(&self, principal: &Principal, token: &str, id: Uuid) -> Result<(), FileError> {
        let file = self.repo.get(id).await?.filter(|f| f.status == "active").ok_or(FileError::NotFound)?;
        let mine = file.uploaded_by == principal.user_id;
        let mut allowed = false;
        for attachment in self.repo.attachments(id).await? {
            if self.access.check(token, attachment.entity_type, attachment.entity_id, Action::Delete, mine).await?.allowed {
                allowed = true;
                break;
            }
        }
        if !allowed {
            return Err(FileError::Forbidden);
        }
        if self.repo.soft_delete(id).await? { Ok(()) } else { Err(FileError::Conflict) }
    }

    pub fn max_bytes(&self) -> u64 {
        self.settings.max_bytes.min(HARD_MAX_BYTES)
    }

    /// Kho local: nhận nội dung từ URL ký (chữ ký đã kiểm ở lớp HTTP). Giống S3 ký sẵn Content-Type + kích thước:
    /// chỉ nhận đúng loại và đúng số byte đã khai báo, chỉ khi tệp còn `pending`. Kiểm magic bytes ở bước complete.
    pub async fn put_content(&self, id: Uuid, content_type: Option<&str>, bytes: Vec<u8>) -> Result<(), FileError> {
        let file = self.repo.get(id).await?.ok_or(FileError::NotFound)?;
        if file.status != "pending" {
            return Err(FileError::Conflict);
        }
        let content_type = content_type.and_then(|v| v.split(';').next()).map(str::trim);
        if content_type != Some(file.declared_mime.as_str()) {
            return Err(FileError::Validation("Content-Type không khớp với loại tệp đã khai báo"));
        }
        if bytes.len() as i64 != file.size_bytes {
            return Err(FileError::Validation("Kích thước tệp không khớp với khai báo"));
        }
        self.storage.write(&incoming_key(&self.settings.env, id), &file.declared_mime, bytes).await
    }

    /// Kho local: nội dung tệp `active` cho URL tải xuống đã ký (quyền đã hỏi Event khi cấp URL)
    pub async fn get_content(&self, id: Uuid) -> Result<(Vec<u8>, String, String), FileError> {
        let file = self.repo.get(id).await?.filter(|f| f.status == "active").ok_or(FileError::NotFound)?;
        let bytes = self.storage.read(&file.storage_key, file.size_bytes as u64).await?.ok_or_else(|| {
            tracing::error!(%id, "tệp active nhưng không còn trong kho");
            FileError::NotFound
        })?;
        Ok((bytes, file.mime_type.unwrap_or(file.declared_mime), file.original_name))
    }

    /// Job nền: tệp `pending` quá hạn → xóa tệp tạm, đánh dấu `rejected`
    /// T-304 (nội bộ, Event gọi bằng khóa): số tệp đang hoạt động của một đối tượng, tổng + theo loại chứng từ
    pub async fn count_active(&self, entity_type: &str, entity_id: Uuid) -> Result<AttachmentCount, FileError> {
        let entity_type = EntityType::parse(entity_type).ok_or(FileError::Validation("Loại đối tượng đính kèm không hợp lệ"))?;
        let by_document_type: std::collections::BTreeMap<String, i64> = self.repo.count_active(entity_type, entity_id).await?.into_iter().collect();
        Ok(AttachmentCount { active: by_document_type.values().sum(), by_document_type })
    }

    /// T-401: chỉ gọi nội bộ (Event). Tệp không tồn tại ⇒ NotFound
    pub async fn file_links(&self, id: Uuid) -> Result<FileLinks, FileError> {
        let file = self.repo.get(id).await?.ok_or(FileError::NotFound)?;
        let attachments = self.repo.attachments(id).await?.into_iter().map(|a| FileLink { entity_type: a.entity_type.as_str(), entity_id: a.entity_id }).collect();
        Ok(FileLinks { file_id: file.id, status: file.status, original_name: file.original_name, attachments })
    }

    pub async fn cleanup_pending(&self) -> Result<usize, FileError> {
        let ttl = chrono::Duration::from_std(self.settings.pending_ttl).map_err(|_| FileError::Internal)?;
        let stale = self.repo.stale_pending(Utc::now() - ttl, 200).await?;
        for id in &stale {
            if let Err(error) = self.storage.delete(&incoming_key(&self.settings.env, *id)).await {
                tracing::warn!(?error, %id, "job dọn: không xóa được tệp tạm");
            }
            self.repo.mark_rejected(*id, "Quá thời hạn tải lên").await?;
        }
        Ok(stale.len())
    }
}

#[cfg(test)]
#[path = "application_tests.rs"]
mod tests;
