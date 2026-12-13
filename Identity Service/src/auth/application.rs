use std::sync::{Arc, OnceLock};

use crate::auth::{
    domain::{
        Account, AuthError, LoginPolicy, NewAccount, OTP_MAX_ATTEMPTS, OTP_TTL_MINUTES, OtpPurpose, PendingRegistration,
        RegisterProfile, SocialIdentity, TokenPair, validate_email, validate_full_name, validate_otp, validate_password,
    },
    ports::{AuthRepository, FacebookVerifier, GoogleVerifier, OtpSender, PasswordHasher, TokenService},
};

pub struct AuthUseCases {
    repository: Arc<dyn AuthRepository>,
    hasher: Arc<dyn PasswordHasher>,
    tokens: Arc<dyn TokenService>,
    otp_sender: Option<Arc<dyn OtpSender>>,
    /// Chưa cấu hình GOOGLE_CLIENT_ID thì đăng nhập Google trả lỗi "chưa bật"
    google: Option<Arc<dyn GoogleVerifier>>,
    /// Chưa cấu hình FACEBOOK_APP_ID/SECRET thì đăng nhập Facebook trả lỗi "chưa bật"
    facebook: Option<Arc<dyn FacebookVerifier>>,
    policy: LoginPolicy,
    /// Email được tự gán vai trò admin khi đăng ký (khởi tạo quản trị viên đầu tiên)
    bootstrap_admin_emails: Vec<String>,
    /// Hash giả để email không tồn tại vẫn tốn thời gian kiểm tra như email thật
    dummy_hash: OnceLock<String>,
}

impl AuthUseCases {
    pub fn new(
        repository: Arc<dyn AuthRepository>,
        hasher: Arc<dyn PasswordHasher>,
        tokens: Arc<dyn TokenService>,
    ) -> Self {
        Self {
            repository,
            hasher,
            tokens,
            otp_sender: None,
            google: None,
            facebook: None,
            policy: LoginPolicy::default(),
            bootstrap_admin_emails: Vec::new(),
            dummy_hash: OnceLock::new(),
        }
    }

    pub fn with_policy(mut self, policy: LoginPolicy) -> Self {
        self.policy = policy;
        self
    }

    pub fn with_otp_sender(mut self, sender: Arc<dyn OtpSender>) -> Self {
        self.otp_sender = Some(sender);
        self
    }

    pub fn with_bootstrap_admins(mut self, emails: Vec<String>) -> Self {
        self.bootstrap_admin_emails = emails;
        self
    }

    pub fn with_google(mut self, verifier: Arc<dyn GoogleVerifier>) -> Self {
        self.google = Some(verifier);
        self
    }

    pub fn with_facebook(mut self, verifier: Arc<dyn FacebookVerifier>) -> Self {
        self.facebook = Some(verifier);
        self
    }

    /// Mã OTP đi đâu: `email` (SMTP) hoặc `dev_file` (chỉ log/file dev). Là cấu hình chung của máy chủ,
    /// không phụ thuộc email nào nên trả về cho client không làm lộ tài khoản.
    pub fn otp_delivery(&self) -> &'static str {
        if self.otp_sender.as_ref().is_some_and(|sender| sender.delivers_email()) { "email" } else { "dev_file" }
    }

    /// Vai trò khi tạo tài khoản khách hàng mới; email trong BOOTSTRAP_ADMIN_EMAILS nhận thêm admin
    fn initial_roles(&self, email: &str) -> Vec<String> {
        let mut roles = vec!["customer".to_owned()];
        if self.bootstrap_admin_emails.iter().any(|admin| admin == email) {
            roles.push("admin".into());
            tracing::info!("bootstrap admin role granted on registration");
        }
        roles
    }

    fn clean_profile(email: &str, profile: &RegisterProfile) -> Result<(String, Option<String>), AuthError> {
        let full_name = match profile.full_name.as_deref() {
            Some(name) => validate_full_name(name)?,
            None => email.split('@').next().unwrap_or("user").to_owned(),
        };
        let phone = profile.phone.as_deref().map(str::trim).filter(|p| !p.is_empty()).map(str::to_owned);
        Ok((full_name, phone))
    }

    #[cfg_attr(not(test), allow(dead_code))]
    pub async fn register(&self, email: &str, password: &str) -> Result<TokenPair, AuthError> {
        self.register_with_profile(email, password, RegisterProfile::default()).await
    }

    /// Tạo tài khoản ngay không qua OTP – chỉ dùng trong kiểm thử; API công khai đi qua
    /// `start_registration` + `verify_registration`
    #[cfg_attr(not(test), allow(dead_code))]
    pub async fn register_with_profile(&self, email: &str, password: &str, profile: RegisterProfile) -> Result<TokenPair, AuthError> {
        let email = validate_email(email)?;
        validate_password(password)?;
        let (full_name, phone) = Self::clean_profile(&email, &profile)?;
        if self.repository.find_account_by_email(&email).await?.is_some() {
            return Err(AuthError::DuplicateEmail);
        }
        let account = self
            .repository
            .create_account(NewAccount {
                roles: self.initial_roles(&email),
                email,
                password_hash: self.hasher.hash(password)?,
                full_name,
                phone,
                provider: "password",
            })
            .await?;
        self.create_session(&account).await
    }

    /// Đăng ký bước 1: kiểm tra dữ liệu, lưu bản chờ và gửi OTP 6 số về email.
    /// Chưa tạo tài khoản – email chưa được chứng minh là của người đăng ký.
    pub async fn start_registration(&self, email: &str, password: &str, profile: RegisterProfile, ip: Option<&str>) -> Result<(), AuthError> {
        let email = validate_email(email)?;
        validate_password(password)?;
        let (full_name, phone) = Self::clean_profile(&email, &profile)?;
        if self.repository.find_account_by_email(&email).await?.is_some() {
            return Err(AuthError::DuplicateEmail);
        }
        let Some(sender) = &self.otp_sender else {
            tracing::error!("registration requires an OTP sender (SMTP or dev log)");
            return Err(AuthError::EmailDeliveryFailed);
        };
        let pending = PendingRegistration { email, full_name, phone, password_hash: self.hasher.hash(password)? };
        let otp = self.tokens.new_otp();
        let expires_at = chrono::Utc::now() + chrono::Duration::minutes(OTP_TTL_MINUTES);
        self.repository
            .save_pending_registration(&pending, &self.tokens.hash_refresh_token(&otp), expires_at, ip)
            .await?;
        sender.send_otp(&pending.email, &otp, OtpPurpose::Register).await
    }

    /// Đăng ký bước 2: OTP đúng thì tạo tài khoản (hồ sơ + đăng nhập + vai trò) và đăng nhập luôn
    pub async fn verify_registration(&self, email: &str, otp: &str) -> Result<TokenPair, AuthError> {
        let otp = validate_otp(otp)?;
        let email = validate_email(email).map_err(|_| AuthError::InvalidOtp)?;
        let pending = self
            .repository
            .take_pending_registration(&email, &self.tokens.hash_refresh_token(otp), OTP_MAX_ATTEMPTS)
            .await?;
        let account = self
            .repository
            .create_account(NewAccount {
                roles: self.initial_roles(&pending.email),
                email: pending.email,
                password_hash: pending.password_hash,
                full_name: pending.full_name,
                phone: pending.phone,
                provider: "password",
            })
            .await?;
        self.create_session(&account).await
    }

    /// Đăng nhập Google: máy chủ tự xác minh access token với Google, không tin email trình duyệt gửi.
    pub async fn login_with_google(&self, access_token: &str, ip: Option<&str>) -> Result<TokenPair, AuthError> {
        let verifier = self.google.as_ref().ok_or(AuthError::GoogleNotConfigured)?;
        if access_token.trim().is_empty() {
            return Err(AuthError::GoogleAuthFailed);
        }
        let identity = verifier.verify(access_token.trim()).await?;
        self.login_with_social(identity, "google", ip).await
    }

    /// Đăng nhập Facebook: Identity kiểm tra token với Graph API (đúng ứng dụng) và lấy email đã xác nhận.
    /// Tài khoản Facebook không có email (đăng ký bằng số điện thoại) hoặc từ chối chia sẻ email thì không dùng được.
    pub async fn login_with_facebook(&self, access_token: &str, ip: Option<&str>) -> Result<TokenPair, AuthError> {
        let verifier = self.facebook.as_ref().ok_or(AuthError::FacebookNotConfigured)?;
        if access_token.trim().is_empty() {
            return Err(AuthError::FacebookAuthFailed);
        }
        let identity = verifier.verify(access_token.trim()).await?;
        self.login_with_social(identity, "facebook", ip).await
    }

    /// Phần chung của đăng nhập mạng xã hội: email đã có tài khoản thì đăng nhập vào tài khoản đó,
    /// chưa có thì tạo tài khoản khách hàng (nhà cung cấp đã xác thực email).
    async fn login_with_social(&self, identity: SocialIdentity, provider: &'static str, ip: Option<&str>) -> Result<TokenPair, AuthError> {
        let email = validate_email(&identity.email).map_err(|_| AuthError::SocialEmailMissing)?;
        let account: Account = match self.repository.find_account_by_email(&email).await? {
            Some(account) => {
                if !account.active {
                    self.repository.record_attempt(&email, Some(account.user_id), ip, false, Some("inactive")).await?;
                    return Err(AuthError::InactiveAccount);
                }
                self.repository.record_login_success(account.user_id).await?;
                account
            }
            None => {
                let full_name = identity
                    .name
                    .as_deref()
                    .and_then(|name| validate_full_name(name).ok())
                    .unwrap_or_else(|| email.split('@').next().unwrap_or("user").to_owned());
                // Mật khẩu ngẫu nhiên không ai biết; muốn đăng nhập bằng mật khẩu thì dùng Quên mật khẩu
                let random = format!("{}{}", self.tokens.new_refresh_token(), self.tokens.new_refresh_token());
                self.repository
                    .create_account(NewAccount {
                        roles: self.initial_roles(&email),
                        email: email.clone(),
                        password_hash: self.hasher.hash(&random)?,
                        full_name,
                        phone: None,
                        provider,
                    })
                    .await?
            }
        };
        self.repository.record_attempt(&email, Some(account.user_id), ip, true, Some(provider)).await?;
        self.create_session(&account).await
    }

    #[cfg_attr(not(test), allow(dead_code))]
    pub async fn login(&self, email: &str, password: &str) -> Result<TokenPair, AuthError> {
        self.login_from(email, password, None).await
    }

    /// Đăng nhập kèm IP client để ghi nhật ký; áp dụng khóa tạm thời khi sai nhiều lần
    pub async fn login_from(&self, email: &str, password: &str, ip: Option<&str>) -> Result<TokenPair, AuthError> {
        let email = validate_email(email)?;
        let Some(account) = self.repository.find_account_by_email(&email).await? else {
            let dummy = self.dummy_hash.get_or_init(|| self.hasher.hash("timing-equalizer-password").unwrap_or_default());
            let _ = self.hasher.verify(password, dummy);
            self.repository.record_attempt(&email, None, ip, false, Some("unknown_email")).await?;
            return Err(AuthError::InvalidCredentials);
        };
        if self.repository.locked_until(account.user_id).await?.is_some_and(|until| until > chrono::Utc::now()) {
            self.repository.record_attempt(&email, Some(account.user_id), ip, false, Some("locked")).await?;
            return Err(AuthError::AccountLocked);
        }
        if !self.hasher.verify(password, &account.password_hash)? {
            self.repository
                .record_login_failure(account.user_id, self.policy.max_failed_attempts, self.policy.lockout_minutes)
                .await?;
            self.repository.record_attempt(&email, Some(account.user_id), ip, false, Some("wrong_password")).await?;
            return Err(AuthError::InvalidCredentials);
        }
        if !account.active {
            self.repository.record_attempt(&email, Some(account.user_id), ip, false, Some("inactive")).await?;
            return Err(AuthError::InactiveAccount);
        }
        self.repository.record_login_success(account.user_id).await?;
        self.repository.record_attempt(&email, Some(account.user_id), ip, true, None).await?;
        self.create_session(&account).await
    }

    pub async fn refresh(&self, raw_token: &str) -> Result<TokenPair, AuthError> {
        if raw_token.trim().is_empty() {
            return Err(AuthError::InvalidRefreshToken);
        }
        let old_hash = self.tokens.hash_refresh_token(raw_token);
        let new_raw = self.tokens.new_refresh_token();
        let new_hash = self.tokens.hash_refresh_token(&new_raw);
        let expiry = self.tokens.refresh_expiry();
        let account = self
            .repository
            .rotate_refresh_session_and_find_account(&old_hash, &new_hash, expiry)
            .await?;
        let (access_token, expires_in) = self.tokens.issue(account.user_id, &account.email, &account.roles, &account.permissions)?;
        Ok(TokenPair {
            access_token,
            refresh_token: new_raw,
            token_type: "Bearer",
            expires_in,
        })
    }

    pub async fn logout(&self, raw_token: &str) -> Result<(), AuthError> {
        if raw_token.trim().is_empty() {
            return Ok(());
        }
        self.repository
            .revoke_refresh_session(&self.tokens.hash_refresh_token(raw_token))
            .await
    }

    /// FR-04: gửi OTP đặt lại mật khẩu. Luôn trả thành công để không lộ email nào đã đăng ký.
    pub async fn request_password_reset(&self, email: &str, ip: Option<&str>) -> Result<(), AuthError> {
        let Ok(email) = validate_email(email) else {
            return Ok(());
        };
        let Some(account) = self.repository.find_account_by_email(&email).await? else {
            return Ok(());
        };
        if !account.active {
            return Ok(());
        }
        let otp = self.tokens.new_otp();
        let expires_at = chrono::Utc::now() + chrono::Duration::minutes(OTP_TTL_MINUTES);
        self.repository
            .save_reset_otp(account.user_id, &self.tokens.hash_refresh_token(&otp), expires_at, ip)
            .await?;
        match &self.otp_sender {
            // Lỗi gửi mail chỉ ghi log: trả lỗi sẽ cho biết email này có tài khoản
            Some(sender) => {
                if let Err(error) = sender.send_otp(&account.email, &otp, OtpPurpose::ResetPassword).await {
                    tracing::error!(%error, "password reset code was not delivered");
                }
                Ok(())
            }
            None => {
                tracing::warn!("no OTP sender configured: password reset code was not delivered");
                Ok(())
            }
        }
    }

    /// FR-04: đặt mật khẩu mới bằng OTP; thành công thì mọi phiên đăng nhập cũ bị thu hồi
    pub async fn reset_password(&self, email: &str, otp: &str, new_password: &str) -> Result<(), AuthError> {
        validate_password(new_password)?;
        let otp = validate_otp(otp)?;
        let email = validate_email(email).map_err(|_| AuthError::InvalidOtp)?;
        let account = self.repository.find_account_by_email(&email).await?.ok_or(AuthError::InvalidOtp)?;
        if !account.active {
            return Err(AuthError::InvalidOtp);
        }
        let new_hash = self.hasher.hash(new_password)?;
        self.repository
            .reset_password_with_otp(account.user_id, &self.tokens.hash_refresh_token(otp), &new_hash, OTP_MAX_ATTEMPTS)
            .await
    }

    /// Người dùng đang đăng nhập (access token hợp lệ) và tài khoản còn hoạt động
    async fn current_account(&self, access_token: &str) -> Result<Account, AuthError> {
        let claims = self.tokens.verify_access_token(access_token)?;
        let account = self.repository.find_account_by_id(claims.sub).await?.ok_or(AuthError::InvalidAccessToken)?;
        if !account.active {
            return Err(AuthError::InactiveAccount);
        }
        Ok(account)
    }

    /// Thư báo không chặn thao tác: gửi lỗi chỉ ghi log
    async fn notify(&self, email: &str, subject: &str, body: &str) {
        if let Some(sender) = &self.otp_sender {
            if let Err(error) = sender.send_notice(email, subject, body).await {
                tracing::warn!(%error, "notice email was not delivered");
            }
        }
    }

    /// Đổi mật khẩu bước 1: đúng mật khẩu hiện tại thì gửi OTP về email tài khoản.
    /// Mật khẩu mới (đã băm) chờ ở bảng password_change_requests, chưa có hiệu lực cho tới bước 2.
    pub async fn request_password_change(&self, access_token: &str, current_password: &str, new_password: &str) -> Result<(), AuthError> {
        let account = self.current_account(access_token).await?;
        validate_password(new_password)?;
        if !self.hasher.verify(current_password, &account.password_hash)? {
            return Err(AuthError::WrongPassword);
        }
        if current_password == new_password {
            return Err(AuthError::Validation("Mật khẩu mới phải khác mật khẩu hiện tại".into()));
        }
        let sender = self.otp_sender.as_ref().ok_or(AuthError::EmailDeliveryFailed)?;
        let otp = self.tokens.new_otp();
        let expires_at = chrono::Utc::now() + chrono::Duration::minutes(OTP_TTL_MINUTES);
        self.repository
            .save_password_change(account.user_id, &self.hasher.hash(new_password)?, &self.tokens.hash_refresh_token(&otp), expires_at)
            .await?;
        sender.send_otp(&account.email, &otp, OtpPurpose::ChangePassword).await
    }

    /// Đổi mật khẩu bước 2: OTP đúng thì áp dụng mật khẩu mới. Mọi phiên khác bị đăng xuất; thiết bị đang dùng nhận cặp token mới.
    pub async fn confirm_password_change(&self, access_token: &str, otp: &str) -> Result<TokenPair, AuthError> {
        let account = self.current_account(access_token).await?;
        let otp = validate_otp(otp)?;
        let new_hash = self
            .repository
            .take_password_change(account.user_id, &self.tokens.hash_refresh_token(otp), OTP_MAX_ATTEMPTS)
            .await?;
        self.repository.change_password(account.user_id, &new_hash).await?;
        self.notify(
            &account.email,
            "Mật khẩu tài khoản Evora vừa được đổi",
            "Mật khẩu tài khoản Evora của bạn vừa được đổi và các thiết bị khác đã bị đăng xuất.\n\nNếu không phải bạn thực hiện, hãy dùng chức năng Quên mật khẩu ngay để lấy lại tài khoản.",
        )
        .await;
        self.create_session(&account).await
    }

    /// Đổi email bước 1: xác nhận mật khẩu hiện tại, gửi OTP tới email mới. Email chưa đổi cho tới bước 2.
    pub async fn request_email_change(&self, access_token: &str, new_email: &str, current_password: &str) -> Result<String, AuthError> {
        let account = self.current_account(access_token).await?;
        if !self.hasher.verify(current_password, &account.password_hash)? {
            return Err(AuthError::WrongPassword);
        }
        let new_email = validate_email(new_email)?;
        if new_email == account.email {
            return Err(AuthError::Validation("Email mới trùng với email hiện tại".into()));
        }
        if self.repository.find_account_by_email(&new_email).await?.is_some() {
            return Err(AuthError::DuplicateEmail);
        }
        let sender = self.otp_sender.as_ref().ok_or(AuthError::EmailDeliveryFailed)?;
        let otp = self.tokens.new_otp();
        let expires_at = chrono::Utc::now() + chrono::Duration::minutes(OTP_TTL_MINUTES);
        self.repository
            .save_email_change(account.user_id, &new_email, &self.tokens.hash_refresh_token(&otp), expires_at)
            .await?;
        sender.send_otp(&new_email, &otp, OtpPurpose::ChangeEmail).await?;
        Ok(new_email)
    }

    /// Đổi email bước 2: OTP đúng thì đổi email (hồ sơ + đăng nhập), đăng xuất thiết bị khác, báo về email cũ
    pub async fn confirm_email_change(&self, access_token: &str, otp: &str) -> Result<TokenPair, AuthError> {
        let account = self.current_account(access_token).await?;
        let otp = validate_otp(otp)?;
        let new_email = self
            .repository
            .take_email_change(account.user_id, &self.tokens.hash_refresh_token(otp), OTP_MAX_ATTEMPTS)
            .await?;
        self.repository.change_email(account.user_id, &new_email).await?;
        self.notify(
            &account.email,
            "Email tài khoản Evora đã được thay đổi",
            &format!(
                "Email đăng nhập tài khoản Evora của bạn vừa được đổi sang {new_email}.\nTừ nay hãy đăng nhập và nhận thông báo bằng địa chỉ mới.\n\nNếu không phải bạn thực hiện, hãy liên hệ ngay với Evora để được hỗ trợ."
            ),
        )
        .await;
        let updated = self.repository.find_account_by_id(account.user_id).await?.ok_or(AuthError::Internal)?;
        self.create_session(&updated).await
    }

    async fn create_session(&self, account: &Account) -> Result<TokenPair, AuthError> {
        let (access_token, expires_in) = self.tokens.issue(account.user_id, &account.email, &account.roles, &account.permissions)?;
        let refresh_token = self.tokens.new_refresh_token();
        self.repository
            .save_refresh_session(
                account.user_id,
                &self.tokens.hash_refresh_token(&refresh_token),
                uuid::Uuid::new_v4(),
                self.tokens.refresh_expiry(),
            )
            .await?;
        Ok(TokenPair {
            access_token,
            refresh_token,
            token_type: "Bearer",
            expires_in,
        })
    }
}

#[cfg(test)]
#[path = "application_tests.rs"]
mod tests;
