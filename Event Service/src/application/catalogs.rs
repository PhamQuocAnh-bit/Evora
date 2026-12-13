//! Danh mục dùng chung: mọi người đã đăng nhập đọc được mục đang dùng; chỉ `catalog.manage` (Admin) thêm / sửa / xóa.
use super::*;

impl EventUseCases {
    /// `all`: kèm mục đang ẩn – chỉ có tác dụng với người quản lý danh mục
    pub async fn list_catalogs(&self, p: &Principal, all: bool) -> Result<Vec<CatalogItem>, EventError> {
        self.repository.list_catalogs(all && p.has_permission(perm::CATALOG_MANAGE)).await
    }

    pub async fn create_catalog(&self, p: &Principal, input: CreateCatalogItem) -> Result<CatalogItem, EventError> {
        p.ensure_permission(perm::CATALOG_MANAGE)?;
        if input.kind == CatalogKind::Status {
            return Err(EventError::Validation("Trạng thái gắn với quy trình của hệ thống nên không thêm mới được, chỉ đổi tên hiển thị và màu".into()));
        }
        let values = validate_catalog(input.kind, input.values)?;
        self.repository.create_catalog(p.user_id, input.kind, &values).await
    }

    pub async fn update_catalog(&self, p: &Principal, id: Uuid, input: CatalogInput) -> Result<CatalogItem, EventError> {
        p.ensure_permission(perm::CATALOG_MANAGE)?;
        let current = self.repository.get_catalog(id).await?.ok_or(EventError::NotFound)?;
        let values = validate_catalog(current.kind, input)?;
        self.repository.update_catalog(id, p.user_id, &values).await
    }

    /// Chỉ xóa mục chưa dùng ở hồ sơ, sự kiện hay gói nào; mục đang dùng thì ẩn đi để giữ dữ liệu cũ
    pub async fn delete_catalog(&self, p: &Principal, id: Uuid) -> Result<(), EventError> {
        p.ensure_permission(perm::CATALOG_MANAGE)?;
        let current = self.repository.get_catalog(id).await?.ok_or(EventError::NotFound)?;
        if current.kind == CatalogKind::Status {
            return Err(EventError::Validation("Không xóa được trạng thái của quy trình".into()));
        }
        if self.repository.catalog_in_use(&current).await? {
            return Err(EventError::Validation(format!("“{}” đang được dùng trong hồ sơ, sự kiện hoặc gói – hãy ẩn thay vì xóa", current.name)));
        }
        self.repository.delete_catalog(id).await
    }
}
