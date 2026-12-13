//! Cấu hình Notification Service từ biến môi trường (.env sinh bởi scripts/setup-env.mjs)

pub struct Config {
    pub database_url: String,
    pub access_token_secret: String,
    pub bind_addr: String,
    /// Khóa nội bộ dùng chung với Event Service (POST /internal/events); thiếu ⇒ không nhận sự kiện nào
    pub internal_service_key: Option<String>,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let value = |name: &str| std::env::var(name).map_err(|_| format!("{name} is required"));
        let optional = |name: &str| std::env::var(name).ok().map(|v| v.trim().to_owned()).filter(|v| !v.is_empty());
        let config = Self {
            database_url: value("DATABASE_URL")?,
            access_token_secret: value("ACCESS_TOKEN_SECRET")?,
            bind_addr: optional("BIND_ADDR").unwrap_or_else(|| "127.0.0.1:8085".into()),
            internal_service_key: optional("INTERNAL_SERVICE_KEY").filter(|k| k.len() >= 32),
        };
        if config.access_token_secret.len() < 32 {
            return Err("ACCESS_TOKEN_SECRET must contain at least 32 characters".into());
        }
        if optional("SMTP_HOST").is_some() {
            // Chưa có SMTP thật trong Notification (T-311) – nói rõ để người vận hành không tưởng mail đã gửi
            tracing::warn!("SMTP_HOST được đặt nhưng Notification Service chưa hỗ trợ SMTP (T-311) – email chỉ ghi log");
        }
        Ok(config)
    }
}
