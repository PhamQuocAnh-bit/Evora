use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

use async_trait::async_trait;
use chrono::Utc;

use super::*;
use crate::users::domain::{
    Authority, CreateAuthority, CreateRole, CreateStaffProfile, Role, StaffProfile,
};
use crate::users::ports::UserRepository;
use tower::ServiceExt;

#[derive(Default)]
struct MemoryRepository {
    users: Mutex<HashMap<Uuid, User>>,
    /// Hash mật khẩu của tài khoản đăng nhập tạo cùng người dùng
    password_hashes: Mutex<HashMap<Uuid, String>>,
}

impl MemoryRepository {
    fn insert_user(&self, id: Uuid, email: &str, roles: Vec<&str>) -> User {
        let now = Utc::now();
        let authorities = if roles.contains(&"admin") {
            vec![
                "user_manage".into(),
                "role_manage".into(),
                "customer_manage".into(),
                "staff_manage".into(),
            ]
        } else {
            vec!["profile_read_own".into(), "profile_update_own".into()]
        };
        let user = User {
            id,
            full_name: "Test Person".into(),
            username: None,
            email: email.into(),
            phone: None,
            status: UserStatus::Active,
            roles: roles.iter().map(|role| (*role).to_owned()).collect(),
            authorities,
            created_at: now,
            updated_at: now,
        };
        self.users.lock().unwrap().insert(id, user.clone());
        user
    }
}

#[async_trait]
impl UserRepository for MemoryRepository {
    async fn create_user(&self, input: CreateUser, password_hash: String, _created_by: Option<Uuid>) -> Result<User, UserError> {
        if self
            .users
            .lock()
            .unwrap()
            .values()
            .any(|u| u.email == input.email)
        {
            return Err(UserError::DuplicateEmail);
        }
        let now = Utc::now();
        let user = User {
            id: Uuid::new_v4(),
            full_name: input.full_name,
            username: input.username,
            email: input.email,
            phone: input.phone,
            status: UserStatus::Active,
            roles: vec![],
            authorities: vec![],
            created_at: now,
            updated_at: now,
        };
        self.users.lock().unwrap().insert(user.id, user.clone());
        self.password_hashes.lock().unwrap().insert(user.id, password_hash);
        Ok(user)
    }    async fn get_user(&self, id: Uuid) -> Result<Option<User>, UserError> {
        Ok(self.users.lock().unwrap().get(&id).cloned())
    }
    async fn find_user_by_email(&self, email: &str) -> Result<Option<User>, UserError> {
        Ok(self
            .users
            .lock()
            .unwrap()
            .values()
            .find(|u| u.email == email)
            .cloned())
    }
    async fn list_users(&self, _: i64, _: i64) -> Result<Vec<User>, UserError> {
        Ok(self.users.lock().unwrap().values().cloned().collect())
    }
    /// Cùng ngữ nghĩa với truy vấn SQL: có chức danh khác customer, lọc chức danh / tên / trạng thái, không giới hạn N mới nhất
    async fn list_staff(&self, filter: &crate::users::domain::DirectoryFilter) -> Result<Vec<User>, UserError> {
        Ok(self
            .users
            .lock()
            .unwrap()
            .values()
            .filter(|u| u.roles.iter().any(|r| r != "customer" && filter.role.as_ref().is_none_or(|want| r == want)))
            .filter(|u| !filter.active_only || u.status == UserStatus::Active)
            .filter(|u| filter.q.as_ref().is_none_or(|q| u.full_name.to_lowercase().contains(&q.to_lowercase())))
            .cloned()
            .collect())
    }
    async fn update_profile(&self, id: Uuid, input: UpdateProfile) -> Result<User, UserError> {
        let mut users = self.users.lock().unwrap();
        let user = users.get_mut(&id).ok_or(UserError::NotFound)?;
        if let Some(name) = input.full_name {
            user.full_name = name;
        }
        if let Some(username) = input.username {
            user.username = Some(username);
        }
        if let Some(phone) = input.phone {
            user.phone = Some(phone);
        }
        user.updated_at = Utc::now();
        Ok(user.clone())
    }
    async fn set_status(&self, id: Uuid, value: UserStatus) -> Result<User, UserError> {
        let mut users = self.users.lock().unwrap();
        let user = users.get_mut(&id).ok_or(UserError::NotFound)?;
        user.status = value;
        Ok(user.clone())
    }
    async fn delete_user(&self, id: Uuid) -> Result<(), UserError> {
        self.set_status(id, UserStatus::Inactive).await.map(|_| ())
    }
    async fn assign_role(&self, _: Uuid, _: &str, _: Option<Uuid>) -> Result<(), UserError> {
        Err(UserError::Internal)
    }
    async fn remove_role(&self, _: Uuid, _: &str) -> Result<(), UserError> {
        Err(UserError::Internal)
    }

    async fn create_staff_profile(
        &self,
        _: Uuid,
        _: CreateStaffProfile,
    ) -> Result<StaffProfile, UserError> {
        Err(UserError::Internal)
    }
    async fn get_staff_profile(&self, _: Uuid) -> Result<Option<StaffProfile>, UserError> {
        Ok(None)
    }
    async fn create_role(&self, _: CreateRole) -> Result<Role, UserError> {
        Err(UserError::Internal)
    }
    async fn list_roles(&self) -> Result<Vec<Role>, UserError> {
        Ok(vec![])
    }
    async fn delete_role(&self, _: &str) -> Result<(), UserError> {
        Err(UserError::Internal)
    }
    async fn create_authority(&self, _: CreateAuthority) -> Result<Authority, UserError> {
        Err(UserError::Internal)
    }
    async fn assign_authority(&self, _: &str, _: &str) -> Result<(), UserError> {
        Err(UserError::Internal)
    }
    async fn remove_authority(&self, _: &str, _: &str) -> Result<(), UserError> {
        Err(UserError::Internal)
    }
}

fn fixture() -> (UserUseCases, Arc<MemoryRepository>, Principal, Principal) {
    let repo = Arc::new(MemoryRepository::default());
    let admin_id = Uuid::new_v4();
    let user_id = Uuid::new_v4();
    repo.insert_user(admin_id, "admin@example.com", vec!["admin"]);
    repo.insert_user(user_id, "user@example.com", vec!["customer"]);
    let admin = Principal {
        user_id: admin_id,
        email: "admin@example.com".into(),
        roles: vec!["admin".into()],
        authorities: vec![
            "user_manage".into(),
            "role_manage".into(),
            "customer_manage".into(),
            "staff_manage".into(),
        ],
        status: UserStatus::Active,
    };
    let user = Principal {
        user_id,
        email: "user@example.com".into(),
        roles: vec!["customer".into()],
        authorities: vec!["profile_read_own".into(), "profile_update_own".into()],
        status: UserStatus::Active,
    };
    (
        UserUseCases::new(
            repo.clone(),
            Arc::new(crate::auth::adapters::security::Argon2PasswordHasher),
            "01234567890123456789012345678901".into(),
            "internal-test-key-012345678901".into(),
        ),
        repo,
        admin,
        user,
    )
}

include!("cases.inc");
