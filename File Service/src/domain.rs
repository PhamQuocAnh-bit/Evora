//! Luật nghiệp vụ của File Service: tên tệp, danh sách trắng, nhận dạng nội dung (magic bytes), khóa lưu trữ.
//! Không phụ thuộc HTTP / cơ sở dữ liệu / kho lưu trữ nên kiểm thử đơn vị trực tiếp.

use chrono::{DateTime, Datelike, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

/// Trần cứng theo ERD (files.size_bytes ≤ 20 MB); cấu hình chỉ được hạ thấp hơn
pub const HARD_MAX_BYTES: u64 = 20 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum FileError {
    /// Dữ liệu khai báo sai – thông điệp tiếng Việt trả thẳng cho giao diện
    #[error("{0}")]
    Validation(&'static str),
    #[error("loại tệp không được phép")]
    UnsupportedType,
    #[error("tệp quá dung lượng")]
    TooLarge,
    /// Nội dung đã tải lên không qua kiểm tra (đổi đuôi, sai kích thước…)
    #[error("{0}")]
    Rejected(&'static str),
    #[error("không tìm thấy")]
    NotFound,
    #[error("không có quyền")]
    Forbidden,
    #[error("chưa đăng nhập")]
    Unauthorized,
    #[error("trạng thái tệp không cho phép thao tác")]
    Conflict,
    /// Không hỏi được quyền ở Event Service – từ chối (fail-closed)
    #[error("dịch vụ phụ thuộc không phản hồi")]
    Unavailable,
    #[error("lỗi hệ thống")]
    Internal,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Principal {
    pub user_id: Uuid,
    pub email: String,
    pub roles: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FileKind {
    Image,
    Pdf,
    Excel,
    Word,
}
impl FileKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Image => "image",
            Self::Pdf => "pdf",
            Self::Excel => "excel",
            Self::Word => "word",
        }
    }
}

/// Một loại tệp trong danh sách trắng
#[derive(Debug, PartialEq, Eq)]
pub struct AllowedType {
    pub extensions: &'static [&'static str],
    pub mime: &'static str,
    pub kind: FileKind,
}

pub const DOCX_MIME: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
pub const XLSX_MIME: &str = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
pub static ALLOWED: [AllowedType; 6] = [
    AllowedType { extensions: &["jpg", "jpeg"], mime: "image/jpeg", kind: FileKind::Image },
    AllowedType { extensions: &["png"], mime: "image/png", kind: FileKind::Image },
    AllowedType { extensions: &["webp"], mime: "image/webp", kind: FileKind::Image },
    AllowedType { extensions: &["pdf"], mime: "application/pdf", kind: FileKind::Pdf },
    AllowedType { extensions: &["docx"], mime: DOCX_MIME, kind: FileKind::Word },
    AllowedType { extensions: &["xlsx"], mime: XLSX_MIME, kind: FileKind::Excel },
];

pub fn type_by_mime(mime: &str) -> Option<&'static AllowedType> {
    ALLOWED.iter().find(|t| t.mime == mime)
}

/// Kiểm tra tên tệp gốc. Tên chỉ là metadata (không bao giờ dùng làm khóa lưu trữ) nhưng vẫn từ chối
/// ký tự đường dẫn / điều khiển để tránh lừa người tải xuống. Trả về tên đã cắt khoảng trắng và loại tệp theo đuôi.
pub fn validate_name(raw: &str) -> Result<(String, &'static AllowedType), FileError> {
    let name = raw.trim();
    if name.is_empty() || name.chars().count() > 255 {
        return Err(FileError::Validation("Tên tệp phải từ 1 đến 255 ký tự"));
    }
    let bad_char = |c: char| c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|');
    if name.chars().any(bad_char) || name.contains("..") || name.starts_with('.') {
        return Err(FileError::Validation("Tên tệp chứa ký tự không hợp lệ"));
    }
    let extension = name.rsplit_once('.').map(|(_, ext)| ext.to_ascii_lowercase()).ok_or(FileError::UnsupportedType)?;
    let kind = ALLOWED.iter().find(|t| t.extensions.contains(&extension.as_str())).ok_or(FileError::UnsupportedType)?;
    Ok((name.to_owned(), kind))
}

pub fn validate_size(size: i64, max_bytes: u64) -> Result<u64, FileError> {
    if size <= 0 {
        return Err(FileError::Validation("Tệp rỗng"));
    }
    if size as u64 > max_bytes.min(HARD_MAX_BYTES) {
        return Err(FileError::TooLarge);
    }
    Ok(size as u64)
}

/// Nhận dạng loại tệp theo nội dung (magic bytes) – không tin đuôi tệp hay Content-Type
pub fn sniff(bytes: &[u8]) -> Option<&'static AllowedType> {
    let mime = if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "image/jpeg"
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else if bytes.starts_with(b"%PDF-") {
        "application/pdf"
    } else if bytes.starts_with(b"PK\x03\x04") {
        // docx / xlsx: đọc [Content_Types].xml trong gói ZIP; tệp có macro (.docm/.xlsm đổi đuôi) bị từ chối
        match crate::office::detect(bytes)? {
            crate::office::Office::Docx => DOCX_MIME,
            crate::office::Office::Xlsx => XLSX_MIME,
        }
    } else {
        return None;
    };
    type_by_mime(mime)
}


/// Kết quả kiểm tra nội dung đã tải lên
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckedContent {
    pub mime: &'static str,
    pub kind: FileKind,
    pub sha256: String,
}

/// Đối chiếu nội dung thật với khai báo: đúng kích thước, đúng loại theo magic bytes
pub fn verify_content(declared_mime: &str, declared_size: u64, bytes: &[u8]) -> Result<CheckedContent, &'static str> {
    if bytes.len() as u64 != declared_size {
        return Err("Kích thước tệp không khớp với khai báo");
    }
    let detected = sniff(bytes).ok_or("Nội dung tệp không thuộc loại được phép")?;
    if detected.mime != declared_mime {
        return Err("Nội dung tệp không khớp với đuôi tệp");
    }
    Ok(CheckedContent { mime: detected.mime, kind: detected.kind, sha256: hex::encode(Sha256::digest(bytes)) })
}

/// Khóa lưu trữ do máy chủ sinh: `{env}/{yyyy}/{mm}/{uuid}.{ext}` – không chứa tên người dùng nhập
pub fn storage_key(env: &str, at: DateTime<Utc>, id: Uuid, extension: &str) -> String {
    format!("{env}/{:04}/{:02}/{id}.{extension}", at.year(), at.month())
}

/// Khóa tạm nhận tệp từ trình duyệt. Máy chủ kiểm nội dung rồi tự ghi sang khóa chính, nên client
/// (còn giữ URL tải lên) không thể thay tệp sau khi đã kiểm. Bucket tự xóa `incoming/` sau 1 ngày.
pub fn incoming_key(env: &str, id: Uuid) -> String {
    format!("incoming/{env}/{id}")
}

/// Đối tượng nghiệp vụ của Event Service được gắn tệp (file_attachments.entity_type)
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EntityType {
    TaskProgress,
    EventCost,
    Payment,
    EventDocument,
    /// Tệp trong góp ý công việc – khách hàng và người quản lý cùng xem
    TaskComment,
}
impl EntityType {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::TaskProgress => "task_progress",
            Self::EventCost => "event_cost",
            Self::Payment => "payment",
            Self::EventDocument => "event_document",
            Self::TaskComment => "task_comment",
        }
    }
    pub fn parse(raw: &str) -> Option<Self> {
        [Self::TaskProgress, Self::EventCost, Self::Payment, Self::EventDocument, Self::TaskComment].into_iter().find(|t| t.as_str() == raw)
    }
}

pub const DOCUMENT_TYPES: [&str; 9] = ["evidence", "receipt", "payment_proof", "contract", "invoice", "minutes", "script", "guest_list", "other"];

pub fn validate_document_type(raw: Option<&str>) -> Result<Option<String>, FileError> {
    match raw.map(str::trim).filter(|v| !v.is_empty()) {
        None => Ok(None),
        Some(value) if DOCUMENT_TYPES.contains(&value) => Ok(Some(value.to_owned())),
        Some(_) => Err(FileError::Validation("Loại chứng từ không hợp lệ")),
    }
}

pub fn validate_title(raw: Option<&str>) -> Result<Option<String>, FileError> {
    match raw.map(str::trim).filter(|v| !v.is_empty()) {
        None => Ok(None),
        Some(value) if value.chars().count() <= 200 && !value.chars().any(char::is_control) => Ok(Some(value.to_owned())),
        Some(_) => Err(FileError::Validation("Tiêu đề tối đa 200 ký tự")),
    }
}

/// Thao tác cần hỏi quyền ở Event Service
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Upload,
    View,
    Delete,
}
impl Action {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Upload => "upload",
            Self::View => "view",
            Self::Delete => "delete",
        }
    }
}

/// Quan hệ của người dùng với sự kiện (Event Service trả về)
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Relation {
    Staff,
    Customer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Access {
    pub allowed: bool,
    pub event_id: Option<Uuid>,
    pub relation: Option<Relation>,
    /// Được đặt is_customer_visible = true (Event quyết định: QLSK phụ trách hoặc Quản lý/Admin)
    pub can_share_with_customer: bool,
}
impl Access {
    pub fn denied() -> Self {
        Self { allowed: false, event_id: None, relation: None, can_share_with_customer: false }
    }
}

/// `Content-Disposition` cho URL tải xuống: luôn `attachment` (không hiển thị trực tiếp trong trình duyệt),
/// tên ASCII dự phòng + tên UTF-8 theo RFC 5987
pub fn attachment_disposition(name: &str) -> String {
    let ascii: String = name.chars().map(|c| if c.is_ascii_graphic() && c != '"' && c != '\\' || c == ' ' { c } else { '_' }).collect();
    let encoded = percent_encoding::utf8_percent_encode(name, crate::adapters::sigv4::STRICT).to_string();
    format!("attachment; filename=\"{ascii}\"; filename*=UTF-8''{encoded}")
}

#[cfg(test)]
#[path = "domain_tests.rs"]
mod tests;
