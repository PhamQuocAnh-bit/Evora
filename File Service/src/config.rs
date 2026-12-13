//! Cấu hình File Service từ biến môi trường (.env sinh bởi scripts/setup-env.mjs)

use std::time::Duration;

use crate::domain::HARD_MAX_BYTES;

pub enum Driver {
    /// Thư mục gốc, tiền tố URL công khai, secret ký URL nội dung
    Local { root: std::path::PathBuf, public_base: String, url_secret: String },
    S3,
}

pub struct Config {
    pub database_url: String,
    pub access_token_secret: String,
    pub bind_addr: String,
    pub env: String,
    pub max_bytes: u64,
    pub url_ttl: Duration,
    pub pending_ttl: Duration,
    /// local (mặc định dev/demo) | s3 (production: AWS S3 / R2 / MinIO)
    pub driver: Driver,
    pub s3_endpoint: String,
    pub s3_public_endpoint: String,
    pub s3_bucket: String,
    pub s3_region: String,
    pub s3_access_key: String,
    pub s3_secret_key: String,
    pub s3_provider: &'static str,
    pub event_internal_url: Option<String>,
    pub internal_service_key: Option<String>,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let value = |name: &str| std::env::var(name).map_err(|_| format!("{name} is required"));
        let optional = |name: &str| std::env::var(name).ok().map(|v| v.trim().to_owned()).filter(|v| !v.is_empty());
        let number = |name: &str, default: u64| std::env::var(name).ok().and_then(|v| v.parse().ok()).unwrap_or(default);
        let env = optional("FILE_STORAGE_ENV").unwrap_or_else(|| "dev".into());
        if env.is_empty() || env.len() > 20 || !env.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') {
            return Err("FILE_STORAGE_ENV chỉ gồm a-z 0-9 - (tối đa 20 ký tự)".into());
        }
        let s3_endpoint = optional("S3_ENDPOINT").unwrap_or_else(|| "http://127.0.0.1:9000".into());
        let driver = match optional("STORAGE_DRIVER").as_deref().unwrap_or("local") {
            "local" => Driver::Local {
                root: optional("FILE_STORAGE_ROOT").unwrap_or_else(|| "../.build/file-storage".into()).into(),
                public_base: optional("FILE_PUBLIC_BASE").unwrap_or_else(|| "/api/files".into()),
                url_secret: value("FILE_URL_SECRET")?,
            },
            "s3" => Driver::S3,
            other => return Err(format!("STORAGE_DRIVER không hợp lệ: {other} (local | s3)")),
        };
        let is_s3 = matches!(driver, Driver::S3);
        // Khóa S3 chỉ bắt buộc khi dùng kho S3
        let s3_value = |name: &str| if is_s3 { value(name) } else { Ok(optional(name).unwrap_or_default()) };
        let s3_provider = match optional("S3_PROVIDER").as_deref().unwrap_or("minio") {
            "minio" => "minio",
            "s3" => "s3",
            other => return Err(format!("S3_PROVIDER không hợp lệ: {other} (minio | s3)")),
        };
        let config = Self {
            database_url: value("DATABASE_URL")?,
            access_token_secret: value("ACCESS_TOKEN_SECRET")?,
            bind_addr: optional("BIND_ADDR").unwrap_or_else(|| "127.0.0.1:8084".into()),
            env,
            driver,
            max_bytes: number("FILE_MAX_BYTES", HARD_MAX_BYTES).clamp(1, HARD_MAX_BYTES),
            url_ttl: Duration::from_secs(number("FILE_URL_TTL_SECS", 300).clamp(5, 900)),
            pending_ttl: Duration::from_secs(number("FILE_PENDING_TTL_SECS", 86_400).clamp(3600, 7 * 86_400)),
            s3_public_endpoint: optional("S3_PUBLIC_ENDPOINT").unwrap_or_else(|| s3_endpoint.clone()),
            s3_endpoint,
            s3_bucket: optional("S3_BUCKET").unwrap_or_else(|| "evora-files".into()),
            s3_region: optional("S3_REGION").unwrap_or_else(|| "us-east-1".into()),
            s3_access_key: s3_value("S3_ACCESS_KEY")?,
            s3_secret_key: s3_value("S3_SECRET_KEY")?,
            s3_provider,
            event_internal_url: optional("EVENT_INTERNAL_URL"),
            internal_service_key: optional("INTERNAL_SERVICE_KEY"),
        };
        if config.access_token_secret.len() < 32 {
            return Err("ACCESS_TOKEN_SECRET must contain at least 32 characters".into());
        }
        if is_s3 && config.s3_secret_key.len() < 8 {
            return Err("S3_SECRET_KEY phải có ít nhất 8 ký tự".into());
        }
        Ok(config)
    }
}
