pub struct Config {
    pub database_url: String,
    pub access_token_secret: String,
    pub bind_addr: String,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let value = |name: &str| std::env::var(name).map_err(|_| format!("{name} is required"));
        let config = Self {
            database_url: value("DATABASE_URL")?,
            access_token_secret: value("ACCESS_TOKEN_SECRET")?,
            bind_addr: std::env::var("BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:8083".into()),
        };
        if config.access_token_secret.len() < 32 {
            return Err("ACCESS_TOKEN_SECRET must contain at least 32 characters".into());
        }
        Ok(config)
    }
}
