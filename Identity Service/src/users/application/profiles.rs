use super::*;

// Hồ sơ khách hàng đã chuyển sang Event Service (module sales); Identity chỉ giữ hồ sơ nhân viên.
impl UserUseCases {
    /// Admin tạo tài khoản nhân viên với đầy đủ thông tin bắt buộc; chức danh quyết định quyền sử dụng hệ thống
    pub async fn create_staff(&self, principal: &Principal, input: CreateStaff) -> Result<StaffAccount, UserError> {
        principal.ensure_authority("user_manage")?;
        let full_name = validate_person_name(&input.full_name, "full_name")?;
        if full_name.chars().count() < 2 {
            return Err(UserError::Validation("Họ tên phải có ít nhất 2 ký tự".into()));
        }
        let email = normalize_email(&input.email)?;
        let phone = validate_vn_phone(&input.phone)?;
        let date_of_birth = validate_birth_date(input.date_of_birth, chrono::Utc::now().date_naive())?;
        let id_number = validate_id_number(&input.id_number)?;
        let address = input.address.trim().to_owned();
        if !(5..=255).contains(&address.chars().count()) {
            return Err(UserError::Validation("Địa chỉ phải từ 5 đến 255 ký tự".into()));
        }
        let role_code = normalize_code(&input.role_code)?;
        crate::auth::domain::validate_password(&input.password).map_err(|error| UserError::Validation(error.to_string()))?;
        if self.repository.find_user_by_email(&email).await?.is_some() {
            return Err(UserError::DuplicateEmail);
        }
        let password_hash = self.hasher.hash(&input.password).map_err(|_| UserError::Internal)?;
        let account = self
            .repository
            .create_staff(
                CreateStaff { full_name, email, phone, date_of_birth, id_number, address, role_code, password: String::new() },
                password_hash,
                principal.user_id,
            )
            .await?;
        self.audit(principal, "user.created", Some(account.user.id), None, account.profile.position.clone()).await;
        Ok(account)
    }

    pub async fn get_staff_profile(
        &self,
        principal: &Principal,
        user_id: Uuid,
    ) -> Result<StaffProfile, UserError> {
        principal.ensure_active()?;
        if principal.user_id != user_id
            && !principal.authorities.iter().any(|a| a == "staff_manage")
        {
            return Err(UserError::Forbidden);
        }
        self.repository
            .get_staff_profile(user_id)
            .await?
            .ok_or(UserError::NotFound)
    }

    pub async fn create_staff_profile(
        &self,
        principal: &Principal,
        user_id: Uuid,
        input: CreateStaffProfile,
    ) -> Result<StaffProfile, UserError> {
        principal.ensure_authority("staff_manage")?;
        let employee_code = normalize_code(&input.employee_code)?;
        let department = input
            .department
            .map(|v| validate_person_name(&v, "department"))
            .transpose()?;
        let position = input
            .position
            .map(|v| validate_person_name(&v, "position"))
            .transpose()?;
        self.repository
            .create_staff_profile(
                user_id,
                CreateStaffProfile {
                    employee_code,
                    department,
                    position,
                    joined_at: input.joined_at,
                },
            )
            .await
    }
}
