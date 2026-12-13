//! Danh mục dùng chung do Admin quản lý: loại sự kiện, dịch vụ, trạng thái (báo cáo 1.2.3a).
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::EventError;

pub const CATALOG_TONES: [&str; 9] = ["gray", "blue", "indigo", "violet", "amber", "orange", "green", "red", "teal"];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CatalogKind {
    EventType,
    Service,
    Status,
}

impl CatalogKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::EventType => "event_type",
            Self::Service => "service",
            Self::Status => "status",
        }
    }
    pub fn parse(value: &str) -> Self {
        match value {
            "service" => Self::Service,
            "status" => Self::Status,
            _ => Self::EventType,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct CatalogItem {
    pub id: Uuid,
    pub kind: CatalogKind,
    /// Trạng thái: nhóm đối tượng (request, quotation, event, task)
    pub group_code: String,
    /// Trạng thái: mã cố định của quy trình
    pub code: String,
    pub name: String,
    pub description: Option<String>,
    pub tone: Option<String>,
    pub sort_order: i32,
    pub is_active: bool,
    pub updated_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct CreateCatalogItem {
    pub kind: CatalogKind,
    #[serde(flatten)]
    pub values: CatalogInput,
}

#[derive(Clone, Debug, Deserialize)]
pub struct CatalogInput {
    pub name: String,
    pub description: Option<String>,
    pub tone: Option<String>,
    #[serde(default)]
    pub sort_order: i32,
    #[serde(default = "active")]
    pub is_active: bool,
}
fn active() -> bool {
    true
}

/// Chuẩn hóa dữ liệu một mục danh mục. Trạng thái luôn bật: quy trình vẫn dùng mã đó nên không ẩn được.
pub fn validate_catalog(kind: CatalogKind, mut input: CatalogInput) -> Result<CatalogInput, EventError> {
    input.name = super::clean_required(&input.name, "name", 100)?;
    // Danh sách nhiều lựa chọn lưu nối bằng ";" nên tên không được chứa dấu này
    if kind != CatalogKind::Status && input.name.contains(';') {
        return Err(EventError::Validation("Tên danh mục không được chứa dấu “;”".into()));
    }
    input.description = input.description.map(|d| d.trim().to_owned()).filter(|d| !d.is_empty());
    if input.description.as_ref().is_some_and(|d| d.chars().count() > 500) {
        return Err(EventError::Validation("Mô tả tối đa 500 ký tự".into()));
    }
    if !(0..=100_000).contains(&input.sort_order) {
        return Err(EventError::Validation("Thứ tự hiển thị phải từ 0 đến 100000".into()));
    }
    if kind == CatalogKind::Status {
        if !input.tone.as_deref().is_some_and(|t| CATALOG_TONES.contains(&t)) {
            return Err(EventError::Validation("Màu hiển thị không hợp lệ".into()));
        }
        input.is_active = true;
    } else {
        input.tone = None;
    }
    Ok(input)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(name: &str, tone: Option<&str>, is_active: bool) -> CatalogInput {
        CatalogInput { name: name.into(), description: Some("  ".into()), tone: tone.map(Into::into), sort_order: 0, is_active }
    }

    #[test]
    fn names_are_trimmed_and_list_separator_is_rejected() {
        let saved = validate_catalog(CatalogKind::EventType, input("  Lễ động thổ ", Some("red"), false)).unwrap();
        assert_eq!(saved.name, "Lễ động thổ");
        assert!(saved.description.is_none() && saved.tone.is_none() && !saved.is_active);
        assert!(validate_catalog(CatalogKind::Service, input("A; B", None, true)).is_err());
        assert!(validate_catalog(CatalogKind::Service, input(" ", None, true)).is_err());
    }

    #[test]
    fn status_needs_known_tone_and_cannot_be_hidden() {
        assert!(validate_catalog(CatalogKind::Status, input("Đang làm", Some("pink"), true)).is_err());
        assert!(validate_catalog(CatalogKind::Status, input("Đang làm", Some("blue"), false)).unwrap().is_active);
    }
}
