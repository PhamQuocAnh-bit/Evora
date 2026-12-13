use super::*;

impl UserUseCases {
    pub fn authorize_internal(&self, supplied: &str) -> Result<(), UserError> {
        // So sánh thời gian hằng để không lộ khóa qua thời gian phản hồi
        if !self.internal_service_key.is_empty()
            && crate::adapters::hardening::secure_eq(supplied, &self.internal_service_key)
        {
            Ok(())
        } else {
            Err(UserError::Unauthorized)
        }
    }

    /// Xác thực request vào API người dùng. Identity sở hữu dữ liệu nên đọc vai trò và trạng thái
    /// mới nhất từ cơ sở dữ liệu thay vì tin claim trong token.
    pub async fn authenticate(&self, token: &str) -> Result<Principal, UserError> {
        let mut validation = Validation::new(Algorithm::HS256);
        validation.set_issuer(&[TOKEN_ISSUER]);
        validation.set_audience(&[TOKEN_AUDIENCE]);
        validation.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
        validation.leeway = 30;
        let claims = decode::<AccessClaims>(
            token,
            &DecodingKey::from_secret(self.access_token_secret.as_bytes()),
            &validation,
        )
        .map_err(|_| UserError::Unauthorized)?
        .claims;
        if claims.typ != "access" {
            return Err(UserError::Unauthorized);
        }
        let _validated_claim_fields = (claims.iat, claims.exp, claims.iss);
        let user = self
            .repository
            .get_user(claims.sub)
            .await?
            .ok_or(UserError::Unauthorized)?;
        if user.status != UserStatus::Active {
            return Err(UserError::Unauthorized);
        }
        Ok(Principal {
            user_id: user.id,
            email: user.email,
            roles: user.roles,
            authorities: user.authorities,
            status: user.status,
        })
    }

    /// Kiểm tra dữ liệu và tạo người dùng kèm tài khoản đăng nhập
    pub(super) async fn create_account(&self, input: CreateUser, created_by: Option<Uuid>) -> Result<User, UserError> {
        let email = normalize_email(&input.email)?;
        let full_name = validate_person_name(&input.full_name, "full_name")?;
        let phone = validate_phone(input.phone)?;
        let password = match input.password {
            Some(password) => {
                crate::auth::domain::validate_password(&password).map_err(|error| UserError::Validation(error.to_string()))?;
                password
            }
            // Mật khẩu ngẫu nhiên không ai biết: người dùng đặt mật khẩu qua quên mật khẩu (OTP)
            None => format!("{}{}", Uuid::new_v4(), Uuid::new_v4()),
        };
        if self.repository.find_user_by_email(&email).await?.is_some() {
            return Err(UserError::DuplicateEmail);
        }
        let password_hash = self.hasher.hash(&password).map_err(|_| UserError::Internal)?;
        self.repository
            .create_user(
                CreateUser {
                    email,
                    full_name,
                    username: normalize_username(input.username)?,
                    phone,
                    password: None,
                },
                password_hash,
                created_by,
            )
            .await
    }

    /// Lời gọi nội bộ: trạng thái và vai trò hiện tại của một tài khoản
    pub async fn account_status(&self, user_id: Uuid) -> Result<AccountStatus, UserError> {
        let user = self.repository.get_user(user_id).await?.ok_or(UserError::NotFound)?;
        Ok(AccountStatus { id: user.id, status: user.status, roles: user.roles })
    }

    /// Lời gọi nội bộ: danh bạ nhân sự đầy đủ để Event hiển thị tên người phụ trách
    /// API nội bộ (Event Service): cùng logic lọc ở database với danh bạ, gồm cả tài khoản bị khóa (cờ `active`)
    pub async fn internal_directory(&self, filter: crate::users::domain::DirectoryFilter) -> Result<Vec<DirectoryEntry>, UserError> {
        let filter = crate::users::domain::DirectoryFilter { active_only: false, ..filter.normalized()? };
        let users = self.repository.list_staff(&filter).await?;
        Ok(users
            .into_iter()
            .map(|user| DirectoryEntry {
                id: user.id,
                full_name: user.full_name,
                email: Some(user.email),
                phone: user.phone,
                active: matches!(user.status, crate::users::domain::UserStatus::Active),
                roles: user.roles,
            })
            .collect())
    }
}
