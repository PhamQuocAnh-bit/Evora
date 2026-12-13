use std::sync::Arc;

use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode};
use uuid::Uuid;

use crate::auth::ports::PasswordHasher;
use crate::users::{
    domain::{
        AccountStatus, AuditEntry, AuditPage, AuditQuery, Authority, CreateAuthority, CreateCustomer, CreateRole, CustomerInput, CustomerPage, CustomerSummary, CustomerQuery, CreateStaff, CreateStaffProfile, CreateUser,
        DirectoryFilter, Principal, Role, StaffAccount, StaffProfile, UpdateProfile, User, UserError, UserStatus, normalize_code,
        normalize_email, normalize_username, validate_birth_date, validate_id_number, validate_person_name,
        validate_phone, validate_vn_phone,
    },
    ports::UserRepository,
};

#[derive(Clone, Debug, serde::Deserialize)]
struct AccessClaims {
    sub: Uuid,
    exp: usize,
    iat: usize,
    iss: String,
    #[serde(default)]
    typ: String,
}

pub const TOKEN_ISSUER: &str = crate::auth::domain::TOKEN_ISSUER;
pub const TOKEN_AUDIENCE: &str = crate::auth::domain::TOKEN_AUDIENCE;

/// Mục danh bạ nhân sự – khách hàng chỉ thấy tên và vai trò, nhân viên thấy thêm liên hệ
#[derive(Clone, Debug, serde::Serialize)]
pub struct DirectoryEntry {
    pub id: Uuid,
    pub full_name: String,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub roles: Vec<String>,
    /// Tài khoản đang hoạt động (không bị khóa / vô hiệu) – Event chỉ gửi email, phân công cho người active
    pub active: bool,
}

pub struct UserUseCases {
    repository: Arc<dyn UserRepository>,
    /// Băm mật khẩu ban đầu khi admin tạo tài khoản – dùng chung bộ băm của module auth
    hasher: Arc<dyn PasswordHasher>,
    access_token_secret: String,
    internal_service_key: String,
}

impl UserUseCases {
    pub fn new(
        repository: Arc<dyn UserRepository>,
        hasher: Arc<dyn PasswordHasher>,
        access_token_secret: String,
        internal_service_key: String,
    ) -> Self {
        Self {
            repository,
            hasher,
            access_token_secret,
            internal_service_key,
        }
    }

    /// Ghi nhật ký quản trị sau khi thao tác thành công. Lỗi ghi nhật ký không làm hỏng thao tác đã xong, chỉ ghi log.
    async fn audit(&self, principal: &Principal, action: &'static str, target_user: Option<Uuid>, label: Option<String>, detail: Option<String>) {
        let entry = AuditEntry { actor_id: principal.user_id, action, target_user, label, detail };
        if let Err(error) = self.repository.write_audit(&entry).await {
            tracing::error!(?error, action, "cannot write account audit log");
        }
    }

    /// Lịch sử thao tác quản trị tài khoản, chức danh, quyền, hồ sơ khách hàng
    pub async fn list_audit(&self, principal: &Principal, query: AuditQuery) -> Result<AuditPage, UserError> {
        principal.ensure_authority("user_manage")?;
        let limit = query.limit.unwrap_or(20).clamp(1, 100);
        let offset = query.offset.unwrap_or(0).max(0);
        self.repository.list_audit(&query, limit, offset).await
    }
}

#[path = "application/accounts.rs"]
mod accounts;
#[path = "application/authorization.rs"]
mod authorization;
#[path = "application/identity.rs"]
mod identity;
#[path = "application/profiles.rs"]
mod profiles;

fn clean_optional(value: Option<String>) -> Option<String> {
    value.map(|v| v.trim().to_owned()).filter(|v| !v.is_empty())
}

#[cfg(test)]
#[path = "application/tests/mod.rs"]
mod tests;
