//! Notification Service (T-310) – cổng 8085, database `event-notification-service`.
//! Nhận sự kiện nghiệp vụ từ outbox của Event Service, tạo thông báo trong hệ thống và nhật ký email.

mod adapters;
mod application;
mod config;
mod domain;
mod ports;

use std::{net::SocketAddr, sync::Arc, time::Duration};

use adapters::{
    hardening::{self, HardeningConfig, RateRule},
    mailer::LogMailer,
    postgres::PgNotificationRepository,
    security::JwtAuthenticator,
};
use application::NotificationUseCases;
use config::Config;
use sqlx::{Postgres, migrate::MigrateDatabase, postgres::PgPoolOptions};
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt().init();
    let config = Config::from_env().map_err(anyhow::Error::msg)?;
    if !Postgres::database_exists(&config.database_url).await? {
        tracing::info!("database does not exist, creating it");
        Postgres::create_database(&config.database_url).await?;
    }
    let pool = PgPoolOptions::new().max_connections(10).connect(&config.database_url).await?;
    sqlx::migrate!("./migrations").run(&pool).await?;
    if config.internal_service_key.is_none() {
        tracing::warn!("INTERNAL_SERVICE_KEY chưa cấu hình (≥ 32 ký tự) – từ chối mọi sự kiện từ Event Service");
    }

    let cases = Arc::new(NotificationUseCases::new(Arc::new(PgNotificationRepository::new(pool)), Arc::new(LogMailer)));

    // Tiến trình gửi email: mỗi 30 giây lấy một lô đến hạn
    let worker = cases.clone();
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(30));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            ticker.tick().await;
            if let Err(error) = worker.deliver_emails().await {
                tracing::warn!(?error, "tiến trình gửi email lỗi – thử lại lần sau");
            }
        }
    });

    let auth = Arc::new(JwtAuthenticator::new(config.access_token_secret));
    let rules = vec![RateRule::post("read", "/notifications/read", 120, 60)];
    let app = hardening::harden(adapters::http::router(cases, auth, config.internal_service_key), HardeningConfig::from_env(), rules);

    let address: SocketAddr = config.bind_addr.parse()?;
    let listener = TcpListener::bind(address).await?;
    tracing::info!(%address, "notification-service listening");
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(shutdown_signal()).await?;
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        tokio::signal::ctrl_c().await.expect("install Ctrl+C handler");
    };
    #[cfg(unix)]
    let terminate = async {
        tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("install terminate handler").recv().await;
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! { _ = ctrl_c => {}, _ = terminate => {} }
}
