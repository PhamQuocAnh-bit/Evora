use async_trait::async_trait;
use uuid::Uuid;

use crate::users::domain::{
    AuditEntry, AuditPage, AuditQuery, Authority, CreateAuthority, CreateRole, CustomerInput, CustomerPage, CustomerSummary, CustomerQuery, CreateStaff, DirectoryFilter, CreateStaffProfile, CreateUser, Role, StaffAccount,
    StaffProfile, UpdateProfile, User, UserError, UserStatus,
};

#[async_trait]
pub trait UserRepository: Send + Sync {
    /// Tạo hồ sơ người dùng và tài khoản đăng nhập trong cùng một giao dịch
    async fn create_user(&self, input: CreateUser, password_hash: String, created_by: Option<Uuid>) -> Result<User, UserError>;
    /// Tạo nhân viên trong một giao dịch: hồ sơ, tài khoản đăng nhập, chức danh, hồ sơ nhân viên (mã NV tự sinh)
    async fn create_staff(&self, _input: CreateStaff, _password_hash: String, _created_by: Uuid) -> Result<StaffAccount, UserError> {
        Err(UserError::Internal)
    }
    async fn get_user(&self, id: Uuid) -> Result<Option<User>, UserError>;
    async fn find_user_by_email(&self, email: &str) -> Result<Option<User>, UserError>;
    async fn list_users(&self, limit: i64, offset: i64) -> Result<Vec<User>, UserError>;
    /// Danh bạ nhân sự: người có ít nhất một chức danh khác `customer`, lọc chức danh / tên / trạng thái ở database
    async fn list_staff(&self, filter: &DirectoryFilter) -> Result<Vec<User>, UserError>;
    async fn update_profile(&self, id: Uuid, input: UpdateProfile) -> Result<User, UserError>;
    /// Đổi trạng thái cả hồ sơ lẫn tài khoản đăng nhập; khóa/vô hiệu thì thu hồi mọi refresh token
    async fn set_status(&self, id: Uuid, status: UserStatus) -> Result<User, UserError>;
    async fn delete_user(&self, id: Uuid) -> Result<(), UserError>;
    /// Gán/gỡ vai trò và thu hồi refresh token để token mới mang vai trò mới
    async fn assign_role(&self, user_id: Uuid, role_code: &str, assigned_by: Option<Uuid>) -> Result<(), UserError>;
    async fn remove_role(&self, user_id: Uuid, role_code: &str) -> Result<(), UserError>;
    async fn create_staff_profile(
        &self,
        user_id: Uuid,
        input: CreateStaffProfile,
    ) -> Result<StaffProfile, UserError>;
    async fn get_staff_profile(&self, user_id: Uuid) -> Result<Option<StaffProfile>, UserError>;
    async fn create_role(&self, input: CreateRole) -> Result<Role, UserError>;
    async fn list_roles(&self) -> Result<Vec<Role>, UserError>;
    async fn delete_role(&self, code: &str) -> Result<(), UserError>;
    async fn create_authority(&self, input: CreateAuthority) -> Result<Authority, UserError>;
    async fn list_authorities(&self) -> Result<Vec<Authority>, UserError> {
        Ok(vec![])
    }
    async fn list_customers(&self, _query: &CustomerQuery, _limit: i64, _offset: i64) -> Result<CustomerPage, UserError> {
        Err(UserError::Internal)
    }
    async fn get_customer(&self, _id: Uuid) -> Result<Option<CustomerSummary>, UserError> {
        Err(UserError::Internal)
    }
    /// Tài khoản, chức danh `customer` và hồ sơ khách hàng trong một giao dịch
    async fn create_customer(&self, _email: &str, _input: &CustomerInput, _password_hash: String, _actor: Uuid) -> Result<Uuid, UserError> {
        Err(UserError::Internal)
    }
    async fn update_customer(&self, _id: Uuid, _input: &CustomerInput, _actor: Uuid) -> Result<(), UserError> {
        Err(UserError::Internal)
    }
    async fn write_audit(&self, _entry: &AuditEntry) -> Result<(), UserError> {
        Ok(())
    }
    async fn list_audit(&self, _query: &AuditQuery, _limit: i64, _offset: i64) -> Result<AuditPage, UserError> {
        Err(UserError::Internal)
    }
    async fn assign_authority(
        &self,
        role_code: &str,
        authority_code: &str,
    ) -> Result<(), UserError>;
    async fn remove_authority(
        &self,
        role_code: &str,
        authority_code: &str,
    ) -> Result<(), UserError>;
}
