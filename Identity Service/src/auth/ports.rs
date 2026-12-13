use async_trait::async_trait;
use chrono::{DateTime, Utc};
use uuid::Uuid;

use crate::auth::domain::{AccessClaims, Account, AuthError, SocialIdentity, NewAccount, OtpPurpose, PendingRegistration};

#[async_trait]
pub trait AuthRepository: Send + Sync {
    /// Tạo hồ sơ người dùng, tài khoản đăng nhập và gán vai trò trong cùng một giao dịch
    async fn create_account(&self, input: NewAccount) -> Result<Account, AuthError>;
    async fn find_account_by_email(&self, email: &str) -> Result<Option<Account>, AuthError>;
    async fn save_refresh_session(
        &self,
        user_id: Uuid,
        token_hash: &str,
        family_id: Uuid,
        expires_at: DateTime<Utc>,
    ) -> Result<(), AuthError>;
    /// Xoay vòng refresh token. Token đã xoay mà bị dùng lại thì thu hồi cả chuỗi và trả lỗi.
    async fn rotate_refresh_session_and_find_account(
        &self,
        old_hash: &str,
        new_hash: &str,
        expires_at: DateTime<Utc>,
    ) -> Result<Account, AuthError>;
    async fn revoke_refresh_session(&self, token_hash: &str) -> Result<(), AuthError>;

    /// Thời điểm hết khóa nếu tài khoản đang bị khóa tạm thời
    async fn locked_until(&self, _user_id: Uuid) -> Result<Option<DateTime<Utc>>, AuthError> {
        Ok(None)
    }
    /// Tăng bộ đếm đăng nhập sai, khóa tài khoản khi đạt ngưỡng
    async fn record_login_failure(&self, _user_id: Uuid, _max_attempts: i32, _lockout_minutes: i64) -> Result<(), AuthError> {
        Ok(())
    }
    /// Đặt lại bộ đếm sau khi đăng nhập thành công
    async fn record_login_success(&self, _user_id: Uuid) -> Result<(), AuthError> {
        Ok(())
    }
    /// Ghi nhật ký đăng nhập (thành công / thất bại) phục vụ kiểm tra an ninh
    async fn record_attempt(&self, _email: &str, _user_id: Option<Uuid>, _ip: Option<&str>, _success: bool, _reason: Option<&str>) -> Result<(), AuthError> {
        Ok(())
    }

    /// Lưu OTP đặt lại mật khẩu (chỉ lưu hash); các OTP cũ chưa dùng bị vô hiệu
    async fn save_reset_otp(&self, user_id: Uuid, otp_hash: &str, expires_at: DateTime<Utc>, ip: Option<&str>) -> Result<(), AuthError>;
    /// Kiểm tra OTP mới nhất và đổi mật khẩu trong một giao dịch: sai thì tăng số lần thử,
    /// đúng thì đánh dấu đã dùng, mở khóa tài khoản và thu hồi toàn bộ refresh token.
    async fn reset_password_with_otp(&self, user_id: Uuid, otp_hash: &str, new_password_hash: &str, max_attempts: i16) -> Result<(), AuthError>;

    /// Lưu (hoặc thay) thông tin đăng ký chờ xác thực; đăng ký lại cùng email thì mã cũ hết hiệu lực
    async fn save_pending_registration(&self, pending: &PendingRegistration, otp_hash: &str, expires_at: DateTime<Utc>, ip: Option<&str>) -> Result<(), AuthError>;
    /// Kiểm tra OTP đăng ký: sai thì tăng số lần thử; đúng thì xóa bản chờ và trả thông tin để tạo tài khoản
    async fn take_pending_registration(&self, email: &str, otp_hash: &str, max_attempts: i16) -> Result<PendingRegistration, AuthError>;

    // ---- Đổi mật khẩu / đổi email (người dùng đã đăng nhập) ----
    async fn find_account_by_id(&self, _user_id: Uuid) -> Result<Option<Account>, AuthError> {
        Err(AuthError::Internal)
    }
    /// Đặt mật khẩu mới và thu hồi mọi refresh token (đăng xuất các thiết bị khác) trong một giao dịch
    async fn change_password(&self, _user_id: Uuid, _new_password_hash: &str) -> Result<(), AuthError> {
        Err(AuthError::Internal)
    }
    /// Lưu (hoặc thay) yêu cầu đổi mật khẩu đang chờ OTP – mật khẩu mới đã được băm
    async fn save_password_change(&self, _user_id: Uuid, _new_password_hash: &str, _otp_hash: &str, _expires_at: DateTime<Utc>) -> Result<(), AuthError> {
        Err(AuthError::Internal)
    }
    /// Kiểm tra OTP đổi mật khẩu: sai thì tăng số lần thử; đúng thì xóa yêu cầu và trả hash mật khẩu mới
    async fn take_password_change(&self, _user_id: Uuid, _otp_hash: &str, _max_attempts: i16) -> Result<String, AuthError> {
        Err(AuthError::Internal)
    }
    /// Lưu (hoặc thay) yêu cầu đổi email đang chờ OTP
    async fn save_email_change(&self, _user_id: Uuid, _new_email: &str, _otp_hash: &str, _expires_at: DateTime<Utc>) -> Result<(), AuthError> {
        Err(AuthError::Internal)
    }
    /// Kiểm tra OTP đổi email: sai thì tăng số lần thử; đúng thì xóa yêu cầu và trả email mới
    async fn take_email_change(&self, _user_id: Uuid, _otp_hash: &str, _max_attempts: i16) -> Result<String, AuthError> {
        Err(AuthError::Internal)
    }
    /// Đổi email ở cả hồ sơ (users) lẫn tài khoản đăng nhập và thu hồi mọi refresh token, trong một giao dịch
    async fn change_email(&self, _user_id: Uuid, _new_email: &str) -> Result<(), AuthError> {
        Err(AuthError::Internal)
    }
}

pub trait PasswordHasher: Send + Sync {
    fn hash(&self, password: &str) -> Result<String, AuthError>;
    fn verify(&self, password: &str, hash: &str) -> Result<bool, AuthError>;
}

pub trait TokenService: Send + Sync {
    fn issue(&self, user_id: Uuid, email: &str, roles: &[String], perms: &[String]) -> Result<(String, i64), AuthError>;
    fn new_refresh_token(&self) -> String;
    /// SHA-256 dùng cho refresh token và OTP – server không lưu giá trị gốc
    fn hash_refresh_token(&self, raw: &str) -> String;
    fn refresh_expiry(&self) -> DateTime<Utc>;
    fn verify_access_token(&self, token: &str) -> Result<AccessClaims, AuthError>;
    /// Mã OTP 6 chữ số ngẫu nhiên
    fn new_otp(&self) -> String;
}

/// Gửi OTP qua email (SMTP); môi trường dev ghi thêm ra log/file
#[async_trait]
pub trait OtpSender: Send + Sync {
    async fn send_otp(&self, email: &str, otp: &str, purpose: OtpPurpose) -> Result<(), AuthError>;
    /// true khi mã thực sự được gửi qua email (đã cấu hình SMTP); false khi chỉ ghi log/file dev
    fn delivers_email(&self) -> bool {
        false
    }
    /// Thư thông báo (không chứa mã), vd. báo email cũ rằng email tài khoản vừa được đổi
    async fn send_notice(&self, _email: &str, _subject: &str, _body: &str) -> Result<(), AuthError> {
        Ok(())
    }
}

/// Xác minh access token Google với máy chủ Google (đúng ứng dụng, email đã xác thực)
#[async_trait]
pub trait GoogleVerifier: Send + Sync {
    async fn verify(&self, access_token: &str) -> Result<SocialIdentity, AuthError>;
}

/// Xác minh access token Facebook với Graph API (token cấp cho đúng ứng dụng, lấy email)
#[async_trait]
pub trait FacebookVerifier: Send + Sync {
    async fn verify(&self, access_token: &str) -> Result<SocialIdentity, AuthError>;
}
