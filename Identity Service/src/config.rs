use std::env;

#[derive(Clone)]
pub struct Config {
    pub database_url: String,
    pub access_token_secret: String,
    pub access_token_ttl_minutes: i64,
    pub refresh_token_ttl_days: i64,
    pub bind_addr: String,
    /// Khóa cho lời gọi nội bộ từ Event / File Service (trạng thái tài khoản, danh bạ)
    pub internal_service_key: String,
    pub max_failed_logins: i32,
    pub lockout_minutes: i64,
    /// Email được tự gán vai trò admin khi đăng ký
    pub bootstrap_admin_emails: Vec<String>,
    /// Chỉ dùng ở môi trường dev: ghi OTP ra log / ra file (để thử giao diện và chạy test tự động)
    pub otp_dev_log: bool,
    pub otp_dev_file: Option<String>,
    /// Gửi OTP qua email; không cấu hình thì chỉ có OTP dev (nếu bật)
    pub smtp: Option<crate::auth::adapters::otp::SmtpConfig>,
    /// OAuth client ID loại Web (Google Cloud Console); trống thì tắt đăng nhập Google
    pub google_client_id: Option<String>,
    /// (App ID, App Secret) của ứng dụng Facebook (developers.facebook.com); trống thì tắt đăng nhập Facebook
    pub facebook_app: Option<(String, String)>,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let database_url = required("DATABASE_URL")?;
        let access_token_secret = required("AUTH_ACCESS_TOKEN_SECRET")?;
        if access_token_secret.len() < 32 {
            return Err("AUTH_ACCESS_TOKEN_SECRET must contain at least 32 bytes".into());
        }
        let internal_service_key = required("INTERNAL_SERVICE_KEY")?;
        if internal_service_key.len() < 32 {
            return Err("INTERNAL_SERVICE_KEY must contain at least 32 bytes".into());
        }
        Ok(Self {
            database_url,
            access_token_secret,
            access_token_ttl_minutes: positive("AUTH_ACCESS_TOKEN_TTL_MINUTES", 15)?,
            refresh_token_ttl_days: positive("AUTH_REFRESH_TOKEN_TTL_DAYS", 14)?,
            bind_addr: env::var("IDENTITY_BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:8081".into()),
            internal_service_key,
            max_failed_logins: positive("AUTH_MAX_FAILED_LOGINS", 5)? as i32,
            lockout_minutes: positive("AUTH_LOCKOUT_MINUTES", 15)?,
            bootstrap_admin_emails: env::var("BOOTSTRAP_ADMIN_EMAILS")
                .unwrap_or_default()
                .split(',')
                .map(|email| email.trim().to_ascii_lowercase())
                .filter(|email| !email.is_empty())
                .collect(),
            otp_dev_log: env::var("OTP_DEV_LOG").is_ok_and(|v| v == "true" || v == "1"),
            otp_dev_file: optional("OTP_DEV_FILE"),
            smtp: smtp_config()?,
            google_client_id: optional("GOOGLE_CLIENT_ID"),
            facebook_app: match (optional("FACEBOOK_APP_ID"), optional("FACEBOOK_APP_SECRET")) {
                (Some(id), Some(secret)) => Some((id, secret)),
                (None, None) => None,
                _ => return Err("FACEBOOK_APP_ID and FACEBOOK_APP_SECRET must be set together".into()),
            },
        })
    }
}

fn optional(name: &str) -> Option<String> {
    env::var(name).ok().map(|value| value.trim().to_owned()).filter(|value| !value.is_empty())
}

/// SMTP_HOST là công tắc: có thì phải đủ tài khoản gửi, thiếu thì báo lỗi ngay khi khởi động
fn smtp_config() -> Result<Option<crate::auth::adapters::otp::SmtpConfig>, String> {
    let Some(host) = optional("SMTP_HOST") else {
        return Ok(None);
    };
    let port = optional("SMTP_PORT").map(|p| p.parse::<u16>().map_err(|_| "SMTP_PORT must be a port number".to_owned())).transpose()?.unwrap_or(465);
    let username = optional("SMTP_USERNAME").ok_or("SMTP_USERNAME is required when SMTP_HOST is set")?;
    let password = optional("SMTP_PASSWORD").ok_or("SMTP_PASSWORD is required when SMTP_HOST is set")?;
    let from_email = optional("SMTP_FROM").unwrap_or_else(|| username.clone());
    if !from_email.contains('@') {
        return Err("SMTP_FROM must be an email address".into());
    }
    Ok(Some(crate::auth::adapters::otp::SmtpConfig {
        host,
        port,
        username,
        // Gmail hiển thị mật khẩu ứng dụng có dấu cách – bỏ đi
        password: password.replace(' ', ""),
        from_email,
        from_name: optional("SMTP_FROM_NAME").unwrap_or_else(|| "Evora".into()),
    }))
}

fn required(name: &str) -> Result<String, String> {
    env::var(name).map_err(|_| format!("missing required environment variable {name}"))
}

fn positive(name: &str, default: i64) -> Result<i64, String> {
    let value = env::var(name)
        .ok()
        .map(|raw| {
            raw.parse::<i64>()
                .map_err(|_| format!("{name} must be an integer"))
        })
        .transpose()?
        .unwrap_or(default);
    if value <= 0 {
        return Err(format!("{name} must be greater than zero"));
    }
    Ok(value)
}
