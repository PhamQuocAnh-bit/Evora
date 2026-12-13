use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum AuthError {
    #[error("invalid credentials")]
    InvalidCredentials,
    #[error("access token is invalid or expired")]
    InvalidAccessToken,
    #[error("account is inactive")]
    InactiveAccount,
    #[error("refresh token is invalid or expired")]
    InvalidRefreshToken,
    #[error("email is already registered")]
    DuplicateEmail,
    #[error("too many failed login attempts")]
    AccountLocked,
    #[error("verification code is invalid or expired")]
    InvalidOtp,
    #[error("verification email could not be sent")]
    EmailDeliveryFailed,
    #[error("google sign-in is not configured")]
    GoogleNotConfigured,
    #[error("google account could not be verified")]
    GoogleAuthFailed,
    #[error("facebook sign-in is not configured")]
    FacebookNotConfigured,
    #[error("facebook account could not be verified")]
    FacebookAuthFailed,
    /// Tài khoản Facebook không có email hoặc người dùng không cho phép chia sẻ email
    #[error("social account has no email address")]
    SocialEmailMissing,
    /// Sai mật khẩu hiện tại khi đổi mật khẩu/email – khác InvalidCredentials (401) để client không tưởng hết phiên
    #[error("current password is incorrect")]
    WrongPassword,
    #[error("invalid input: {0}")]
    Validation(String),
    #[error("authentication service failure")]
    Internal,
}

#[derive(Clone, Debug)]
pub struct Account {
    pub user_id: Uuid,
    pub email: String,
    pub password_hash: String,
    pub active: bool,
    /// Mã vai trò hiện tại – được ghi vào access token để service khác không phải hỏi lại Identity
    pub roles: Vec<String>,
    /// Mã quyền của các chức danh – Event Service kiểm tra quyền theo danh sách này
    pub permissions: Vec<String>,
}

/// Tài khoản mới cùng hồ sơ người dùng, tạo trong một giao dịch
#[derive(Clone, Debug)]
pub struct NewAccount {
    pub email: String,
    pub password_hash: String,
    pub full_name: String,
    pub phone: Option<String>,
    pub roles: Vec<String>,
    /// `password` hoặc `google`
    pub provider: &'static str,
}

/// Thông tin đăng ký đang chờ người dùng nhập OTP gửi qua email
#[derive(Clone, Debug)]
pub struct PendingRegistration {
    pub email: String,
    pub full_name: String,
    pub phone: Option<String>,
    pub password_hash: String,
}

/// Mục đích của mã OTP – quyết định nội dung email
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OtpPurpose {
    Register,
    ResetPassword,
    ChangeEmail,
    ChangePassword,
}

impl OtpPurpose {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Register => "register",
            Self::ResetPassword => "reset_password",
            Self::ChangeEmail => "change_email",
            Self::ChangePassword => "change_password",
        }
    }
}

/// Danh tính Google/Facebook đã được máy chủ xác minh (không tin dữ liệu trình duyệt gửi lên)
#[derive(Clone, Debug)]
pub struct SocialIdentity {
    pub email: String,
    pub name: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct TokenPair {
    pub access_token: String,
    pub refresh_token: String,
    pub token_type: &'static str,
    pub expires_in: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct AccessClaims {
    pub sub: Uuid,
    pub email: String,
    /// Vai trò tại thời điểm phát token (tối đa 15 phút); đổi vai trò sẽ thu hồi refresh token
    #[serde(default)]
    pub roles: Vec<String>,
    /// Quyền của các chức danh; đổi quyền chức danh sẽ thu hồi refresh token nên quyền cũ sống tối đa 15 phút
    #[serde(default)]
    pub perms: Vec<String>,
    pub exp: usize,
    pub iat: usize,
    pub iss: String,
    /// Đối tượng sử dụng token – các service chỉ chấp nhận `TOKEN_AUDIENCE`
    pub aud: String,
    /// Loại token, luôn là `access` – ngăn dùng nhầm loại token khác
    pub typ: String,
}

pub const TOKEN_ISSUER: &str = "event-management-auth";
pub const TOKEN_AUDIENCE: &str = "event-management-api";

/// Thông tin hồ sơ đi kèm khi đăng ký
#[derive(Clone, Debug, Default)]
pub struct RegisterProfile {
    pub full_name: Option<String>,
    pub phone: Option<String>,
}

/// Chính sách khóa tài khoản tạm thời khi đăng nhập sai nhiều lần
#[derive(Clone, Copy, Debug)]
pub struct LoginPolicy {
    pub max_failed_attempts: i32,
    pub lockout_minutes: i64,
}

impl Default for LoginPolicy {
    fn default() -> Self {
        Self { max_failed_attempts: 5, lockout_minutes: 15 }
    }
}

/// OTP đăng ký và đặt lại mật khẩu (FR-04)
pub const OTP_TTL_MINUTES: i64 = 10;
pub const OTP_MAX_ATTEMPTS: i16 = 5;

pub fn validate_full_name(name: &str) -> Result<String, AuthError> {
    let name = name.trim();
    if name.chars().count() < 2 || name.chars().count() > 160 {
        return Err(AuthError::Validation("Họ tên phải từ 2 đến 160 ký tự".into()));
    }
    Ok(name.to_owned())
}

pub fn validate_email(email: &str) -> Result<String, AuthError> {
    let normalized = email.trim().to_ascii_lowercase();
    // Không cho khoảng trắng / ký tự điều khiển: email còn được dùng làm người nhận SMTP
    let valid = normalized.len() <= 254
        && !normalized.chars().any(|c| c.is_whitespace() || c.is_control() || matches!(c, '<' | '>' | ','))
        && normalized.split_once('@').is_some_and(|(local, domain)| {
            !local.is_empty()
                && domain.contains('.')
                && !domain.starts_with('.')
                && !domain.ends_with('.')
        });
    if valid {
        Ok(normalized)
    } else {
        Err(AuthError::Validation("Email không đúng định dạng".into()))
    }
}

pub fn validate_password(password: &str) -> Result<(), AuthError> {
    if password.chars().count() < 8 || password.len() > 128 {
        return Err(AuthError::Validation(
            "Mật khẩu phải từ 8 đến 128 ký tự".into(),
        ));
    }
    Ok(())
}

pub fn validate_otp(otp: &str) -> Result<&str, AuthError> {
    let otp = otp.trim();
    if otp.len() == 6 && otp.chars().all(|c| c.is_ascii_digit()) {
        Ok(otp)
    } else {
        Err(AuthError::InvalidOtp)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_email() {
        assert_eq!(
            validate_email("  USER@Example.COM ").unwrap(),
            "user@example.com"
        );
    }

    #[test]
    fn rejects_malformed_email() {
        assert!(matches!(
            validate_email("bad-email"),
            Err(AuthError::Validation(_))
        ));
        assert!(validate_email("a@b.co\r\nbcc:x@y.z").is_err(), "header injection");
        assert!(validate_email("a b@c.de").is_err());
    }

    #[test]
    fn enforces_password_length() {
        assert!(validate_password("short").is_err());
        assert!(validate_password("correct-horse").is_ok());
    }

    #[test]
    fn otp_must_be_six_digits() {
        assert_eq!(validate_otp(" 012345 ").unwrap(), "012345");
        assert!(validate_otp("12345").is_err());
        assert!(validate_otp("12a456").is_err());
    }
}
