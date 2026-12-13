//! File Service (T-300) – cổng 8084, database `event-file-service`, kho đối tượng S3 (MinIO khi dev/demo)

mod adapters;
mod application;
mod config;
mod domain;
mod office;
mod ports;

use std::{net::SocketAddr, sync::Arc, time::Duration};

use adapters::{
    event_access::{DenyAll, EventAccessClient},
    hardening::{self, HardeningConfig, RateRule},
    local::{LocalStorage, UrlSigner},
    postgres::PgFileRepository,
    s3::{S3Config, S3Storage},
    security::JwtAuthenticator,
    sigv4::Credentials,
};
use application::{FileUseCases, Settings};
use config::{Config, Driver};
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

    // Kho: local (mặc định dev/demo, không cần Docker) hoặc s3 (production) – Front-end không phân biệt
    let (storage, local): (Arc<dyn ports::Storage>, Option<Arc<LocalStorage>>) = match &config.driver {
        Driver::Local { root, public_base, url_secret } => {
            let local = Arc::new(LocalStorage::new(root.clone(), public_base, UrlSigner::new(url_secret).map_err(anyhow::Error::msg)?).map_err(anyhow::Error::msg)?);
            tracing::info!(root = %root.display(), "kho tệp: local");
            (local.clone() as Arc<dyn ports::Storage>, Some(local))
        }
        Driver::S3 => {
            let s3 = S3Storage::new(S3Config {
                endpoint: config.s3_endpoint.clone(),
                public_endpoint: config.s3_public_endpoint.clone(),
                bucket: config.s3_bucket.clone(),
                credentials: Credentials { access_key: config.s3_access_key.clone(), secret_key: config.s3_secret_key.clone(), region: config.s3_region.clone() },
                provider: config.s3_provider,
            })
            .map_err(anyhow::Error::msg)?;
            // Không có kho thì không phục vụ được gì – dừng ngay để người vận hành thấy lỗi
            s3.ensure_bucket().await.map_err(anyhow::Error::msg)?;
            tracing::info!(bucket = %config.s3_bucket, "kho tệp: s3");
            (Arc::new(s3) as Arc<dyn ports::Storage>, None)
        }
    };

    let access: Arc<dyn ports::AccessPolicy> = match (&config.event_internal_url, &config.internal_service_key) {
        (Some(url), Some(key)) if key.len() >= 32 => Arc::new(EventAccessClient::new(url.clone(), key.clone()).map_err(anyhow::Error::msg)?),
        _ => {
            tracing::warn!("EVENT_INTERNAL_URL / INTERNAL_SERVICE_KEY chưa cấu hình – từ chối mọi thao tác tệp");
            Arc::new(DenyAll)
        }
    };
    let settings = Settings { env: config.env.clone(), max_bytes: config.max_bytes, url_ttl: config.url_ttl, pending_ttl: config.pending_ttl };
    let cases = Arc::new(FileUseCases::new(Arc::new(PgFileRepository::new(pool)), storage, access, settings));

    // Job dọn tệp pending quá hạn: chạy ngay khi khởi động rồi mỗi giờ
    let cleanup = cases.clone();
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(3600));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            ticker.tick().await;
            match cleanup.cleanup_pending().await {
                Ok(0) => {}
                Ok(count) => tracing::info!(count, "đã dọn tệp tải lên quá hạn"),
                Err(error) => tracing::warn!(?error, "job dọn tệp lỗi – thử lại lần sau"),
            }
        }
    });

    let auth = Arc::new(JwtAuthenticator::new(config.access_token_secret));
    // Nội dung tệp không đi qua service (presigned URL) nên giữ giới hạn body JSON nhỏ như các service khác
    let rules = vec![RateRule::post("upload-intents", "/files/upload-intents", 60, 60)];
    let app = hardening::harden(adapters::http::router(cases, auth, local, config.internal_service_key.clone().filter(|k| k.len() >= 32)), HardeningConfig::from_env(), rules);

    let address: SocketAddr = config.bind_addr.parse()?;
    let listener = TcpListener::bind(address).await?;
    tracing::info!(%address, "file-service listening");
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
