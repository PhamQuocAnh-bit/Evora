mod adapters;
mod application;
mod config;
mod domain;
mod ports;

use std::{net::SocketAddr, sync::Arc};

use adapters::{http, postgres::PgEventRepository, security::JwtAuthenticator};
use application::EventUseCases;
use config::Config;
use adapters::hardening::{self, HardeningConfig, RateRule};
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
    let pool = PgPoolOptions::new()
        .max_connections(15)
        .connect(&config.database_url)
        .await?;
    sqlx::migrate!("./migrations").run(&pool).await?;

    let repository = Arc::new(PgEventRepository::new(pool));
    // Giữ xác minh hồ sơ + cập nhật tức thì: Redis riêng của Evora (REDIS_URL); không cấu hình / lỗi thì dùng bộ nhớ
    let number = |name: &str, default: u64| std::env::var(name).ok().and_then(|v| v.parse().ok()).unwrap_or(default);
    let hold_config = application::HoldConfig { seconds: number("HOLD_SECONDS", 120).clamp(30, 900), max_extensions: number("HOLD_MAX_EXTENSIONS", 20).min(60) as u32 };
    let redis = std::env::var("REDIS_URL").ok().filter(|url| !url.trim().is_empty()).and_then(|url| match redis::Client::open(url) {
        Ok(client) => Some(client),
        Err(error) => {
            tracing::warn!(%error, "REDIS_URL is invalid – holds use in-memory store");
            None
        }
    });
    let holds: Arc<dyn ports::HoldStore> = match redis.clone() {
        Some(client) => {
            tracing::info!(seconds = hold_config.seconds, "request holds use Redis");
            Arc::new(adapters::realtime::RedisHoldStore::new(client))
        }
        None => {
            tracing::warn!("REDIS_URL not set – request holds use in-memory store (single instance)");
            Arc::new(adapters::realtime::MemoryHoldStore::default())
        }
    };
    let live = adapters::realtime::Live::new(redis);
    // Identity nội bộ: danh bạ nhân viên (kiểm tra Quản lý sự kiện, email CSKH/Sales cho email yêu cầu mới)
    let company: Arc<dyn ports::Company> = match (std::env::var("IDENTITY_INTERNAL_URL"), std::env::var("INTERNAL_SERVICE_KEY")) {
        (Ok(url), Ok(key)) if !url.trim().is_empty() && key.len() >= 32 => Arc::new(adapters::identity_client::IdentityClient::new(url, key).map_err(anyhow::Error::msg)?),
        _ => {
            tracing::warn!("IDENTITY_INTERNAL_URL / INTERNAL_SERVICE_KEY chưa cấu hình – không tra được danh bạ: tạo sự kiện / phân công sẽ bị từ chối, không có email yêu cầu mới");
            Arc::new(adapters::identity_client::NoCompany)
        }
    };
    // T-310: outbox → Notification Service (POST /internal/events). Chưa cấu hình ⇒ sự kiện nằm chờ trong outbox_events.
    let notifier: Arc<dyn ports::NotificationSender> = match (std::env::var("NOTIFICATION_INTERNAL_URL"), std::env::var("INTERNAL_SERVICE_KEY")) {
        (Ok(url), Ok(key)) if !url.trim().is_empty() && key.len() >= 32 => Arc::new(adapters::notification_client::NotificationClient::new(url, key).map_err(anyhow::Error::msg)?),
        _ => {
            tracing::warn!("NOTIFICATION_INTERNAL_URL / INTERNAL_SERVICE_KEY chưa cấu hình – thông báo/email nằm chờ trong outbox_events");
            Arc::new(adapters::notification_client::NoNotification)
        }
    };
    let dispatcher = application::OutboxDispatcher::new(repository.clone(), notifier);
    let outbox_every = number("OUTBOX_INTERVAL_MS", 2000).clamp(200, 60_000);
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(std::time::Duration::from_millis(outbox_every));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            ticker.tick().await;
            match dispatcher.dispatch_once(50).await {
                Ok(report) if report.sent + report.retried + report.failed > 0 => tracing::debug!(?report, "outbox"),
                Ok(_) => {}
                Err(error) => tracing::warn!(?error, "tiến trình outbox lỗi – thử lại lượt sau"),
            }
        }
    });
    // T-304: File Service nội bộ – đếm minh chứng khi nhân viên "Gửi xác nhận hoàn thành" (không hỏi được ⇒ 503)
    let evidence: Arc<dyn ports::EvidenceCounter> = match (std::env::var("FILE_INTERNAL_URL"), std::env::var("INTERNAL_SERVICE_KEY")) {
        (Ok(url), Ok(key)) if !url.trim().is_empty() && key.len() >= 32 => Arc::new(adapters::file_client::FileClient::new(url, key).map_err(anyhow::Error::msg)?),
        _ => {
            tracing::warn!("FILE_INTERNAL_URL / INTERNAL_SERVICE_KEY chưa cấu hình – không kiểm được minh chứng, gửi xác nhận hoàn thành sẽ bị từ chối");
            Arc::new(adapters::file_client::NoFiles)
        }
    };
    // EV-S12: AI gợi ý kế hoạch – có GEMINI_API_KEY thì dùng Gemini, không thì ANTHROPIC_API_KEY dùng Claude;
    // không có khóa nào thì tắt, nút AI báo "chưa sẵn sàng"
    let has_key = |name: &str| std::env::var(name).map(|v| !v.trim().is_empty()).unwrap_or(false);
    let plan_advisor: Option<Arc<dyn ports::PlanAdvisor>> = if has_key("GEMINI_API_KEY") {
        match adapters::gemini::GeminiPlanAdvisor::from_env() {
            Ok(advisor) => {
                tracing::info!(model = advisor.model(), "EV-S12: AI gợi ý kế hoạch dùng Gemini");
                Some(Arc::new(advisor))
            }
            Err(e) => {
                tracing::warn!("EV-S12: không khởi tạo được Gemini ({e}) – tắt AI gợi ý kế hoạch");
                None
            }
        }
    } else if has_key("ANTHROPIC_API_KEY") {
        match adapters::claude::ClaudePlanAdvisor::from_env() {
            Ok(advisor) => {
                tracing::info!("EV-S12: AI gợi ý kế hoạch dùng Claude");
                Some(Arc::new(advisor))
            }
            Err(e) => {
                tracing::warn!("EV-S12: không khởi tạo được Claude ({e}) – tắt AI gợi ý kế hoạch");
                None
            }
        }
    } else {
        tracing::info!("Chưa cấu hình GEMINI_API_KEY hay ANTHROPIC_API_KEY – tắt AI gợi ý kế hoạch (EV-S12)");
        None
    };
    let mut use_cases = EventUseCases::new(repository).with_realtime(holds, live, hold_config).with_evidence(evidence).with_company(company, std::env::var("APP_PUBLIC_URL").ok().filter(|v| !v.trim().is_empty()).unwrap_or_else(|| "http://localhost:5173".into()));
    if let Some(advisor) = plan_advisor {
        use_cases = use_cases.with_plan_advisor(advisor);
    }
    let use_cases = Arc::new(use_cases);
    // UC-06 7a (T-004): job nền đánh dấu báo giá hết hiệu lực; chạy ngay khi khởi động rồi lặp theo chu kỳ
    let expiry_every = number("QUOTATION_EXPIRY_INTERVAL_SECS", 300).clamp(60, 3600);
    let expiry_cases = use_cases.clone();
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(std::time::Duration::from_secs(expiry_every));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            ticker.tick().await;
            if let Err(error) = expiry_cases.expire_due_quotations(domain::ExpireScope::All { limit: 200 }).await {
                tracing::warn!(?error, "quotation expiry job failed – will retry next round");
            }
        }
    });
    // UC-12 7b (T-305): job báo QLSK công việc trễ hạn – 1 lần cho mỗi hạn; chu kỳ OVERDUE_SCAN_SECONDS (mặc định 300)
    let overdue_every = number("OVERDUE_SCAN_SECONDS", 300).clamp(10, 3600);
    let overdue_cases = use_cases.clone();
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(std::time::Duration::from_secs(overdue_every));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            ticker.tick().await;
            match overdue_cases.notify_overdue_tasks().await {
                Ok(0) => {}
                Ok(count) => tracing::info!(count, "đã báo QLSK công việc trễ hạn"),
                Err(error) => tracing::warn!(?error, "job trễ hạn lỗi – thử lại lượt sau"),
            }
            // T-402 (UC-14 3a): đợt thanh toán quá hạn – báo QLSK, Kế toán, khách đúng 1 lần mỗi hạn
            match overdue_cases.notify_overdue_payments().await {
                Ok(0) => {}
                Ok(count) => tracing::info!(count, "đã báo đợt thanh toán quá hạn"),
                Err(error) => tracing::warn!(?error, "job thanh toán quá hạn lỗi – thử lại lượt sau"),
            }
        }
    });
    // Vai trò đọc từ access token do Identity Service phát – không gọi Identity ở mỗi request
    let user_directory = Arc::new(JwtAuthenticator::new(config.access_token_secret));
    // Form yêu cầu công khai dễ bị spam nên giới hạn chặt hơn
    // Chống spam form gửi yêu cầu công khai; không chặn thao tác nghiệp vụ /requests/{id}/... của người đã đăng nhập
    let rules = vec![RateRule::public_post("public-request", "/requests", 20, 600)];
    // Khóa nội bộ cho /internal/access (File Service hỏi quyền); dưới 32 ký tự coi như chưa cấu hình
    let internal_key = std::env::var("INTERNAL_SERVICE_KEY").ok().filter(|key| key.len() >= 32);
    let app = hardening::harden(http::router(use_cases, user_directory, internal_key), HardeningConfig::from_env(), rules);

    let address: SocketAddr = config.bind_addr.parse()?;
    let listener = TcpListener::bind(address).await?;
    tracing::info!(%address, "event-service listening");
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
        .with_graceful_shutdown(shutdown_signal())
        .await?;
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
