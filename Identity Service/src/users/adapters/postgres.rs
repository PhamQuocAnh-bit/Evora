use async_trait::async_trait;
use sqlx::{PgPool, Postgres, QueryBuilder, Row};
use uuid::Uuid;

use crate::users::{
    domain::{
        AuditEntry, AuditPage, AuditQuery, AuditRecord, Authority, CreateAuthority, CreateRole, CustomerInput, CustomerPage, CustomerQuery, CustomerSummary, CreateStaff, CreateStaffProfile, CreateUser, DirectoryFilter, Role, StaffAccount,
        StaffProfile, UpdateProfile, User, UserError, UserStatus,
    },
    ports::UserRepository,
};

/// Thu hồi mọi refresh token còn hiệu lực – dùng khi trạng thái hoặc vai trò thay đổi,
/// để quyền cũ chỉ còn tối đa đến hết hạn access token (15 phút)
async fn revoke_sessions(tx: &mut sqlx::Transaction<'_, Postgres>, user_id: Uuid) -> Result<(), UserError> {
    sqlx::query("UPDATE refresh_tokens SET revoked_at=now(), revoked_reason='account_changed' WHERE user_id=$1 AND revoked_at IS NULL")
        .bind(user_id)
        .execute(&mut **tx)
        .await
        .map(|_| ())
        .map_err(database_error)
}

pub struct PgUserRepository {
    pool: PgPool,
}

impl PgUserRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn status(value: &str) -> UserStatus {
    match value {
        "inactive" => UserStatus::Inactive,
        "locked" => UserStatus::Locked,
        _ => UserStatus::Active,
    }
}

fn database_error(error: sqlx::Error) -> UserError {
    if let sqlx::Error::Database(db) = &error {
        match db.constraint() {
            Some("users_email_key") | Some("auth_accounts_email_key") => return UserError::DuplicateEmail,
            Some("staff_profiles_id_number_key") => return UserError::DuplicateIdNumber,
            Some("users_pkey") => return UserError::Conflict,
            Some("users_username_key")
            | Some("staff_profiles_user_id_key")
            | Some("staff_profiles_employee_code_key")
            | Some("roles_code_key")
            | Some("authorities_code_key") => return UserError::Conflict,
            Some("user_roles_role_id_fkey") => return UserError::RoleInUse,
            Some("user_roles_user_id_fkey")
            | Some("staff_profiles_user_id_fkey")
            | Some("authorities_parent_id_fkey")
            | Some("role_authorities_authority_id_fkey") => return UserError::NotFound,
            _ => {}
        }
    }
    tracing::error!(?error, "user repository operation failed");
    UserError::Internal
}

fn user_from(row: &sqlx::postgres::PgRow) -> User {
    User {
        id: row.get("id"),
        full_name: row.get("full_name"),
        username: row.get("username"),
        email: row.get("email"),
        phone: row.get("phone"),
        status: status(&row.get::<String, _>("status")),
        roles: row.get("roles"),
        authorities: row.get("authorities"),
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
    }
}

fn user_select<'a>() -> QueryBuilder<'a, Postgres> {
    QueryBuilder::new(
        "SELECT u.id, u.full_name, u.username, u.email, u.phone, u.status, u.created_at, u.updated_at, COALESCE(ur.roles, ARRAY[]::text[]) AS roles, COALESCE(ur.authorities, ARRAY[]::text[]) AS authorities FROM users u LEFT JOIN LATERAL (SELECT array_agg(DISTINCT r.code ORDER BY r.code) AS roles, COALESCE(array_agg(DISTINCT a.code ORDER BY a.code) FILTER (WHERE a.code IS NOT NULL), ARRAY[]::text[]) AS authorities FROM user_roles x JOIN roles r ON r.id=x.role_id LEFT JOIN role_authorities ra ON ra.role_id=r.id LEFT JOIN authorities a ON a.id=ra.authority_id WHERE x.user_id=u.id) ur ON true ",
    )
}

mod accounts;
mod customers;
mod authorization;
mod profiles;

#[async_trait]
impl UserRepository for PgUserRepository {
    async fn create_user(&self, input: CreateUser, password_hash: String, created_by: Option<Uuid>) -> Result<User, UserError> {
        PgUserRepository::create_user(&self, input, password_hash, created_by).await
    }
    async fn create_staff(&self, input: CreateStaff, password_hash: String, created_by: Uuid) -> Result<StaffAccount, UserError> {
        PgUserRepository::create_staff(&self, input, password_hash, created_by).await
    }
    async fn get_user(&self, id: Uuid) -> Result<Option<User>, UserError> {
        PgUserRepository::get_user(&self, id).await
    }
    async fn list_staff(&self, filter: &DirectoryFilter) -> Result<Vec<User>, UserError> {
        PgUserRepository::list_staff(&self, filter).await
    }
    async fn find_user_by_email(&self, email: &str) -> Result<Option<User>, UserError> {
        PgUserRepository::find_user_by_email(&self, email).await
    }
    async fn list_users(&self, limit: i64, offset: i64) -> Result<Vec<User>, UserError> {
        PgUserRepository::list_users(&self, limit, offset).await
    }
    async fn update_profile(&self, id: Uuid, input: UpdateProfile) -> Result<User, UserError> {
        PgUserRepository::update_profile(&self, id, input).await
    }
    async fn set_status(&self, id: Uuid, status_value: UserStatus) -> Result<User, UserError> {
        PgUserRepository::set_status(&self, id, status_value).await
    }
    async fn delete_user(&self, id: Uuid) -> Result<(), UserError> {
        PgUserRepository::delete_user(&self, id).await
    }
    async fn assign_role(&self, user_id: Uuid, role_code: &str, assigned_by: Option<Uuid>) -> Result<(), UserError> {
        PgUserRepository::assign_role(&self, user_id, role_code, assigned_by).await
    }
    async fn remove_role(&self, user_id: Uuid, role_code: &str) -> Result<(), UserError> {
        PgUserRepository::remove_role(&self, user_id, role_code).await
    }
    async fn create_staff_profile(
        &self,
        user_id: Uuid,
        input: CreateStaffProfile,
    ) -> Result<StaffProfile, UserError> {
        PgUserRepository::create_staff_profile(&self, user_id, input).await
    }
    async fn get_staff_profile(&self, user_id: Uuid) -> Result<Option<StaffProfile>, UserError> {
        PgUserRepository::get_staff_profile(&self, user_id).await
    }
    async fn create_role(&self, input: CreateRole) -> Result<Role, UserError> {
        PgUserRepository::create_role(&self, input).await
    }
    async fn list_roles(&self) -> Result<Vec<Role>, UserError> {
        PgUserRepository::list_roles(&self).await
    }
    async fn delete_role(&self, code: &str) -> Result<(), UserError> {
        PgUserRepository::delete_role(&self, code).await
    }
    async fn create_authority(&self, input: CreateAuthority) -> Result<Authority, UserError> {
        PgUserRepository::create_authority(&self, input).await
    }
    async fn list_authorities(&self) -> Result<Vec<Authority>, UserError> {
        PgUserRepository::list_authorities(&self).await
    }
    async fn list_customers(&self, query: &CustomerQuery, limit: i64, offset: i64) -> Result<CustomerPage, UserError> {
        PgUserRepository::list_customers(&self, query, limit, offset).await
    }
    async fn get_customer(&self, id: Uuid) -> Result<Option<CustomerSummary>, UserError> {
        PgUserRepository::get_customer(self, id).await
    }
    async fn create_customer(&self, email: &str, input: &CustomerInput, password_hash: String, actor: Uuid) -> Result<Uuid, UserError> {
        PgUserRepository::create_customer(self, email, input, password_hash, actor).await
    }
    async fn update_customer(&self, id: Uuid, input: &CustomerInput, actor: Uuid) -> Result<(), UserError> {
        PgUserRepository::update_customer(self, id, input, actor).await
    }
    async fn write_audit(&self, entry: &AuditEntry) -> Result<(), UserError> {
        PgUserRepository::write_audit(self, entry).await
    }
    async fn list_audit(&self, query: &AuditQuery, limit: i64, offset: i64) -> Result<AuditPage, UserError> {
        PgUserRepository::list_audit(self, query, limit, offset).await
    }
    async fn assign_authority(
        &self,
        role_code: &str,
        authority_code: &str,
    ) -> Result<(), UserError> {
        PgUserRepository::assign_authority(&self, role_code, authority_code).await
    }
    async fn remove_authority(
        &self,
        role_code: &str,
        authority_code: &str,
    ) -> Result<(), UserError> {
        PgUserRepository::remove_authority(&self, role_code, authority_code).await
    }
}

fn staff_from(row: &sqlx::postgres::PgRow) -> StaffProfile {
    StaffProfile {
        id: row.get("id"),
        user_id: row.get("user_id"),
        employee_code: row.get("employee_code"),
        department: row.get("department"),
        position: row.get("position"),
        status: row.get("status"),
        joined_at: row.get("joined_at"),
        date_of_birth: row.get("date_of_birth"),
        id_number: row.get("id_number"),
        address: row.get("address"),
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
    }
}
