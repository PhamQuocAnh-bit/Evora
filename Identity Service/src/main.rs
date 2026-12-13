//! Identity Service: gộp Auth Service và User Service – trả lời “ai là ai, được làm gì”.
mod adapters;
mod auth;
mod config;
mod users;

use std::{net::SocketAddr, sync::Arc};

use adapters::hardening::{self, HardeningConfig, RateRule};
use auth::{
    adapters::{
        facebook::HttpFacebookVerifier,
        google::HttpGoogleVerifier,
        otp::{OtpMailer, SmtpMailer},
        postgres::PgAuthRepository,
        security,
    },
    application::AuthUseCases,
    domain::LoginPolicy,
};
use config::Config;
use sqlx::{Postgres, migrate::MigrateDatabase, postgres::PgPoolOptions};
use tokio::net::TcpListener;
use users::{adapters::postgres::PgUserRepository, application::UserUseCases};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt().init();

    let config = Config::from_env().map_err(anyhow::Error::msg)?;
    // `identity-service send-test-email <địa chỉ>`: kiểm tra cấu hình SMTP rồi thoát, không chạy server
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("send-test-email") {
        return send_test_email(&config, args.get(2).map(String::as_str)).await;
    }
    if !Postgres::database_exists(&config.database_url).await? {
        tracing::info!("database does not exist, creating it");
        Postgres::create_database(&config.database_url).await?;
    }
    let pool = PgPoolOptions::new()
        .max_connections(10)
        .connect(&config.database_url)
        .await?;
    sqlx::migrate!("./migrations").run(&pool).await?;

    let hasher = Arc::new(security::Argon2PasswordHasher);
    let tokens = Arc::new(security::JwtTokenService::new(
        config.access_token_secret.clone(),
        config.access_token_ttl_minutes,
        config.refresh_token_ttl_days,
    ));
    let smtp = match config.smtp.clone() {
        Some(smtp) => {
            tracing::info!(host = %smtp.host, port = smtp.port, "OTP emails are sent via SMTP");
            Some(SmtpMailer::new(smtp).map_err(anyhow::Error::msg)?)
        }
        None => {
            tracing::warn!("SMTP_HOST not set: OTP emails are not delivered (only dev log/file if enabled)");
            None
        }
    };
    // Bản sao cho API gửi email nội bộ (Event Service gửi báo giá / thông báo)
    let mailer = OtpMailer {
        smtp,
        dev_log: config.otp_dev_log,
        dev_file: config.otp_dev_file.clone().map(std::path::PathBuf::from),
    };
    let mut auth = AuthUseCases::new(Arc::new(PgAuthRepository::new(pool.clone())), hasher.clone(), tokens)
        .with_policy(LoginPolicy {
            max_failed_attempts: config.max_failed_logins,
            lockout_minutes: config.lockout_minutes,
        })
        .with_bootstrap_admins(config.bootstrap_admin_emails.clone())
        .with_otp_sender(Arc::new(mailer));
    match &config.google_client_id {
        Some(client_id) => {
            auth = auth.with_google(Arc::new(HttpGoogleVerifier::new(client_id.clone()).map_err(anyhow::Error::msg)?));
            tracing::info!("Google sign-in enabled");
        }
        None => tracing::warn!("GOOGLE_CLIENT_ID not set: Google sign-in is disabled"),
    }
    match &config.facebook_app {
        Some((app_id, app_secret)) => {
            auth = auth.with_facebook(Arc::new(HttpFacebookVerifier::new(app_id.clone(), app_secret.clone()).map_err(anyhow::Error::msg)?));
            tracing::info!("Facebook sign-in enabled");
        }
        None => tracing::warn!("FACEBOOK_APP_ID not set: Facebook sign-in is disabled"),
    }
    let users = UserUseCases::new(
        Arc::new(PgUserRepository::new(pool)),
        hasher,
        config.access_token_secret.clone(),
        config.internal_service_key.clone(),
    );

    // Ngưỡng mặc định dành cho production; môi trường dev có thể nới qua biến môi trường
    let limit = |name: &str, default: u32| std::env::var(name).ok().and_then(|v| v.parse().ok()).filter(|v| *v > 0).unwrap_or(default);
    let rules = vec![
        RateRule::post("login", "/auth/login", limit("RATE_LIMIT_LOGIN_PER_MINUTE", 10), 60),
        RateRule::post("register", "/auth/register", limit("RATE_LIMIT_REGISTER_PER_10_MINUTES", 5), 600),
        RateRule::post("register-verify", "/auth/verify-registration", limit("RATE_LIMIT_VERIFY_PER_10_MINUTES", 20), 600),
        RateRule::post("google", "/auth/google", limit("RATE_LIMIT_LOGIN_PER_MINUTE", 10), 60),
        RateRule::post("facebook", "/auth/facebook", limit("RATE_LIMIT_LOGIN_PER_MINUTE", 10), 60),
        // Đổi mật khẩu / đổi email (gửi mã + xác nhận): chặn dò mật khẩu hiện tại
        RateRule::post("account-change", "/auth/change-", limit("RATE_LIMIT_ACCOUNT_CHANGE_PER_10_MINUTES", 10), 600),
        RateRule::post("refresh", "/auth/refresh-token", 30, 60),
        RateRule::post("forgot-password", "/auth/forgot-password", limit("RATE_LIMIT_FORGOT_PER_10_MINUTES", 5), 600),
        RateRule::post("reset-password", "/auth/reset-password", 10, 600),
    ];
    let router = auth::adapters::http::router(Arc::new(auth))
        .merge(users::adapters::http::router(Arc::new(users)));
    // T-311: bỏ `/internal/notifications/email` – email nghiệp vụ đi qua outbox → Notification Service (T-310); OTP vẫn gửi từ Identity
    let app = hardening::harden(router, HardeningConfig::from_env(), rules);

    let address: SocketAddr = config.bind_addr.parse()?;
    let listener = TcpListener::bind(address).await?;
    tracing::info!(%address, "identity-service listening");
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    Ok(())
}

async fn send_test_email(config: &Config, to: Option<&str>) -> anyhow::Result<()> {
    let Some(smtp) = config.smtp.clone() else {
        anyhow::bail!("SMTP_HOST chưa được cấu hình trong Identity Service/.env (chạy scripts/setup-env.mjs với --smtp-*)");
    };
    // Không ghi địa chỉ nhận thì gửi về chính tài khoản gửi
    let to = auth::domain::validate_email(to.unwrap_or(smtp.username.as_str()))
        .map_err(|_| anyhow::anyhow!("Địa chỉ nhận không hợp lệ. Dùng: identity-service send-test-email <email>"))?;
    println!("Gửi thư thử tới {to} qua {}:{} (tài khoản {}) ...", smtp.host, smtp.port, smtp.username);
    SmtpMailer::new(smtp)
        .map_err(anyhow::Error::msg)?
        .send(&to, "Evora – thư kiểm tra cấu hình email", "Cấu hình gửi email của Identity Service hoạt động bình thường.\nMã OTP đăng ký và quên mật khẩu sẽ được gửi qua địa chỉ này.")
        .await
        .map_err(|error| anyhow::anyhow!("Gửi thất bại: {error}\nGmail: SMTP_PASSWORD phải là App Password 16 ký tự (myaccount.google.com/apppasswords), không phải mật khẩu đăng nhập."))?;
    println!("OK – đã gửi. Kiểm tra hộp thư {to} (cả thư mục Spam).");
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        tokio::signal::ctrl_c()
            .await
            .expect("install Ctrl+C handler");
    };
    #[cfg(unix)]
    let terminate = async {
        tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("install terminate handler")
            .recv()
            .await;
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! { _ = ctrl_c => {}, _ = terminate => {} }
}
