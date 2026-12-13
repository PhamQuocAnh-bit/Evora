use super::*;

impl UserUseCases {
    pub async fn get_user(&self, principal: &Principal, user_id: Uuid) -> Result<User, UserError> {
        principal.ensure_active()?;
        if principal.user_id != user_id && !principal.authorities.iter().any(|a| a == "user_manage")
        {
            return Err(UserError::Forbidden);
        }
        self.repository
            .get_user(user_id)
            .await?
            .ok_or(UserError::NotFound)
    }

    pub async fn delete_user(&self, principal: &Principal, user_id: Uuid) -> Result<(), UserError> {
        principal.ensure_authority("user_manage")?;
        if principal.user_id == user_id {
            return Err(UserError::Conflict);
        }
        self.repository.delete_user(user_id).await?;
        self.audit(principal, "user.deactivated", Some(user_id), None, None).await;
        Ok(())
    }

    pub async fn set_status(
        &self,
        principal: &Principal,
        user_id: Uuid,
        status: UserStatus,
    ) -> Result<User, UserError> {
        principal.ensure_authority("user_manage")?;
        if principal.user_id == user_id && status != UserStatus::Active {
            return Err(UserError::Conflict);
        }
        let action = status_action(&status);
        let user = self.repository.set_status(user_id, status).await?;
        self.audit(principal, action, Some(user_id), None, None).await;
        Ok(user)
    }

    /// Danh bạ nhân sự (không gồm khách hàng) để hiển thị người phụ trách, người thực hiện
    /// Lọc ở database (T-005): chỉ người đang hoạt động có chức danh khác `customer`; `?role=`, `?q=` tùy chọn
    pub async fn directory(&self, principal: &Principal, filter: DirectoryFilter) -> Result<Vec<DirectoryEntry>, UserError> {
        principal.ensure_active()?;
        let is_staff = principal.roles.iter().any(|role| role != "customer");
        let filter = DirectoryFilter { active_only: true, ..filter.normalized()? };
        let users = self.repository.list_staff(&filter).await?;
        Ok(users
            .into_iter()
            .map(|user| DirectoryEntry {
                id: user.id,
                full_name: user.full_name,
                email: is_staff.then_some(user.email),
                phone: if is_staff { user.phone } else { None },
                active: true,
                roles: user.roles,
            })
            .collect())
    }

    pub async fn list_users(
        &self,
        principal: &Principal,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<User>, UserError> {
        principal.ensure_authority("user_manage")?;
        self.repository
            .list_users(limit.clamp(1, 100), offset.max(0))
            .await
    }

    pub async fn create_user(
        &self,
        principal: &Principal,
        input: CreateUser,
    ) -> Result<User, UserError> {
        principal.ensure_authority("user_manage")?;
        let user = self.create_account(input, Some(principal.user_id)).await?;
        self.audit(principal, "user.created", Some(user.id), None, None).await;
        Ok(user)
    }

    pub async fn update_profile(
        &self,
        principal: &Principal,
        user_id: Uuid,
        input: UpdateProfile,
    ) -> Result<User, UserError> {
        principal.ensure_active()?;
        if principal.user_id != user_id && !principal.authorities.iter().any(|a| a == "user_manage")
        {
            return Err(UserError::Forbidden);
        }
        let full_name = input
            .full_name
            .map(|value| validate_person_name(&value, "full_name"))
            .transpose()?;
        let phone = validate_phone(input.phone)?;
        let username = normalize_username(input.username)?;
        let user = self
            .repository
            .update_profile(
                user_id,
                UpdateProfile {
                    full_name,
                    username,
                    phone,
                },
            )
            .await?;
        // Tự sửa hồ sơ của mình không phải thao tác quản trị
        if principal.user_id != user_id {
            self.audit(principal, "user.updated", Some(user_id), None, None).await;
        }
        Ok(user)
    }
}

impl UserUseCases {
    /// Quản lý thông tin khách hàng: tìm kiếm, lọc trạng thái, phân trang ngay ở database
    pub async fn list_customers(&self, principal: &Principal, query: CustomerQuery) -> Result<CustomerPage, UserError> {
        principal.ensure_authority("customer.view")?;
        let limit = query.limit.unwrap_or(20).clamp(1, 100);
        let offset = query.offset.unwrap_or(0).max(0);
        self.repository.list_customers(&query, limit, offset).await
    }

    /// Khóa / mở tài khoản khách hàng (quyền customer.lock). Không dùng được cho tài khoản nhân viên.
    /// Khóa thì mọi phiên đăng nhập của khách bị thu hồi ngay.
    pub async fn set_customer_status(&self, principal: &Principal, user_id: Uuid, status: UserStatus) -> Result<User, UserError> {
        principal.ensure_authority("customer.lock")?;
        let user = self.repository.get_user(user_id).await?.ok_or(UserError::NotFound)?;
        if user.roles.iter().any(|role| role != "customer") {
            return Err(UserError::Forbidden);
        }
        let action = status_action(&status);
        let user = self.repository.set_status(user_id, status).await?;
        self.audit(principal, action, Some(user_id), None, None).await;
        Ok(user)
    }

    /// Sales/CSKH tạo hồ sơ khách hàng (khách gọi điện, đến trực tiếp…)
    pub async fn create_customer(&self, principal: &Principal, input: CreateCustomer) -> Result<CustomerSummary, UserError> {
        principal.ensure_authority("customer.manage")?;
        let email = normalize_email(&input.email)?;
        let profile = input.profile.validated()?;
        if self.repository.find_user_by_email(&email).await?.is_some() {
            return Err(UserError::DuplicateEmail);
        }
        // Mật khẩu ngẫu nhiên không ai biết: khách đặt mật khẩu qua "Quên mật khẩu" (OTP gửi về email)
        let hash = self.hasher.hash(&format!("{}{}", Uuid::new_v4(), Uuid::new_v4())).map_err(|_| UserError::Internal)?;
        let id = self.repository.create_customer(&email, &profile, hash, principal.user_id).await?;
        self.audit(principal, "customer.created", Some(id), None, None).await;
        self.repository.get_customer(id).await?.ok_or(UserError::Internal)
    }

    /// Cập nhật thông tin liên hệ của khách hàng; không dùng được cho tài khoản nhân viên
    pub async fn update_customer(&self, principal: &Principal, id: Uuid, input: CustomerInput) -> Result<CustomerSummary, UserError> {
        principal.ensure_authority("customer.manage")?;
        let profile = input.validated()?;
        self.repository.get_customer(id).await?.ok_or(UserError::NotFound)?;
        self.repository.update_customer(id, &profile, principal.user_id).await?;
        self.audit(principal, "customer.updated", Some(id), None, None).await;
        self.repository.get_customer(id).await?.ok_or(UserError::NotFound)
    }
}

fn status_action(status: &UserStatus) -> &'static str {
    match status {
        UserStatus::Active => "user.activated",
        UserStatus::Inactive => "user.deactivated",
        UserStatus::Locked => "user.locked",
    }
}
