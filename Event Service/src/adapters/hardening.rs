//! Lớp bảo vệ HTTP dùng chung cho các service (bản sao giống nhau ở Auth, User, Event Service).
//!
//! - CORS theo danh sách origin cho phép (`CORS_ALLOWED_ORIGINS`)
//! - Header bảo mật + `X-Request-Id`
//! - Giới hạn kích thước body (`MAX_BODY_BYTES`) và thời gian xử lý (`REQUEST_TIMEOUT_SECS`)
//! - Giới hạn tần suất theo IP và theo nhóm route (fixed window)
//! - Chuẩn hóa mọi lỗi 4xx/5xx không phải JSON thành `{ "code", "message" }`

use std::{
    collections::HashMap,
    env,
    net::{IpAddr, SocketAddr},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use axum::{
    Json, Router,
    extract::{ConnectInfo, DefaultBodyLimit, Request, State},
    http::{HeaderName, HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
};
use tower_http::cors::{AllowOrigin, CorsLayer};
use uuid::Uuid;

#[derive(Clone, Debug)]
pub struct HardeningConfig {
    pub allowed_origins: Vec<String>,
    pub max_body_bytes: usize,
    pub request_timeout: Duration,
    pub trust_proxy_headers: bool,
    pub global_limit_per_minute: u32,
}

impl HardeningConfig {
    pub fn from_env() -> Self {
        let allowed_origins = env::var("CORS_ALLOWED_ORIGINS")
            .unwrap_or_else(|_| "http://localhost:5173,http://127.0.0.1:5173".into())
            .split(',')
            .map(|origin| origin.trim().trim_end_matches('/').to_owned())
            .filter(|origin| !origin.is_empty() && origin != "*")
            .collect();
        Self {
            allowed_origins,
            max_body_bytes: number("MAX_BODY_BYTES", 64 * 1024),
            request_timeout: Duration::from_secs(number("REQUEST_TIMEOUT_SECS", 15) as u64),
            trust_proxy_headers: env::var("TRUST_PROXY_HEADERS").is_ok_and(|v| v == "true" || v == "1"),
            global_limit_per_minute: number("RATE_LIMIT_PER_MINUTE", 300) as u32,
        }
    }
}

fn number(name: &str, default: usize) -> usize {
    env::var(name).ok().and_then(|raw| raw.parse().ok()).filter(|v| *v > 0).unwrap_or(default)
}

/// Quy tắc giới hạn riêng cho một nhóm route (so khớp theo tiền tố đường dẫn và method).
#[derive(Clone, Debug)]
pub struct RateRule {
    pub name: &'static str,
    pub method: Option<Method>,
    pub path_prefix: &'static str,
    pub limit: u32,
    pub window: Duration,
    /// true: chỉ khớp đúng đường dẫn (không gồm các đường dẫn con)
    pub exact: bool,
    /// true: chỉ áp dụng cho lời gọi ẩn danh (không có Authorization) – vd. form công khai trên website
    pub anonymous_only: bool,
}

impl RateRule {
    pub fn post(name: &'static str, path_prefix: &'static str, limit: u32, window_secs: u64) -> Self {
        Self { name, method: Some(Method::POST), path_prefix, limit, window: Duration::from_secs(window_secs), exact: false, anonymous_only: false }
    }

    /// Chống spam form công khai: đúng đường dẫn, chỉ lời gọi chưa đăng nhập.
    /// Token giả không lách được vì handler vẫn xác thực token và từ chối trước khi lưu dữ liệu.
    pub fn public_post(name: &'static str, path: &'static str, limit: u32, window_secs: u64) -> Self {
        Self { exact: true, anonymous_only: true, ..Self::post(name, path, limit, window_secs) }
    }

    fn matches(&self, method: &Method, path: &str, authenticated: bool) -> bool {
        let path_ok = if self.exact { path.trim_end_matches('/') == self.path_prefix } else { path.starts_with(self.path_prefix) };
        self.method.as_ref().is_none_or(|m| m == method) && path_ok && !(self.anonymous_only && authenticated)
    }
}

/// Bộ đếm cửa sổ cố định trong bộ nhớ – đủ cho một instance; nhiều instance nên dùng Redis.
#[derive(Default)]
pub struct RateLimiter {
    buckets: Mutex<HashMap<(String, IpAddr), (u32, Instant)>>,
}

impl RateLimiter {
    /// Trả về `Err(retry_after)` khi vượt giới hạn
    pub fn check(&self, key: &str, ip: IpAddr, limit: u32, window: Duration) -> Result<(), Duration> {
        let now = Instant::now();
        let mut buckets = self.buckets.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if buckets.len() > 50_000 {
            buckets.retain(|_, (_, start)| now.duration_since(*start) < Duration::from_secs(3600));
        }
        let entry = buckets.entry((key.to_owned(), ip)).or_insert((0, now));
        if now.duration_since(entry.1) >= window {
            *entry = (0, now);
        }
        if entry.0 >= limit {
            return Err(window.saturating_sub(now.duration_since(entry.1)));
        }
        entry.0 += 1;
        Ok(())
    }
}

#[derive(Clone)]
struct GuardState {
    config: Arc<HardeningConfig>,
    rules: Arc<Vec<RateRule>>,
    limiter: Arc<RateLimiter>,
}

/// Gắn toàn bộ lớp bảo vệ vào router của service.
pub fn harden(router: Router, config: HardeningConfig, rules: Vec<RateRule>) -> Router {
    let origins: Vec<HeaderValue> = config.allowed_origins.iter().filter_map(|o| HeaderValue::from_str(o).ok()).collect();
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(origins))
        .allow_methods([Method::GET, Method::POST, Method::PUT, Method::PATCH, Method::DELETE, Method::OPTIONS])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE, header::ACCEPT, HeaderName::from_static("x-request-id")])
        .expose_headers([HeaderName::from_static("x-request-id"), header::RETRY_AFTER])
        .max_age(Duration::from_secs(600));
    let state = GuardState { config: Arc::new(config.clone()), rules: Arc::new(rules), limiter: Arc::new(RateLimiter::default()) };
    router
        .layer(DefaultBodyLimit::max(config.max_body_bytes))
        .layer(middleware::from_fn_with_state(state, guard))
        .layer(middleware::from_fn(normalize_errors))
        .layer(cors)
        .layer(middleware::from_fn(security_headers))
}

fn client_ip(request: &Request, trust_proxy: bool) -> IpAddr {
    if trust_proxy {
        // Lấy địa chỉ proxy (Gateway/Vite) gắn cuối cùng; các giá trị phía trước do client tự gửi nên có thể giả mạo
        let forwarded = request.headers().get("x-forwarded-for").and_then(|v| v.to_str().ok()).and_then(|v| v.rsplit(',').next()).and_then(|v| v.trim().parse().ok());
        if let Some(ip) = forwarded {
            return ip;
        }
    }
    request.extensions().get::<ConnectInfo<SocketAddr>>().map(|info| info.0.ip()).unwrap_or(IpAddr::from([127, 0, 0, 1]))
}

async fn guard(State(state): State<GuardState>, request: Request, next: Next) -> Response {
    if request.method() == Method::OPTIONS {
        return next.run(request).await;
    }
    let ip = client_ip(&request, state.config.trust_proxy_headers);
    let path = request.uri().path().to_owned();
    if let Err(retry) = state.limiter.check("global", ip, state.config.global_limit_per_minute, Duration::from_secs(60)) {
        return too_many(retry);
    }
    let authenticated = request.headers().contains_key(header::AUTHORIZATION);
    for rule in state.rules.iter() {
        if rule.matches(request.method(), &path, authenticated) {
            if let Err(retry) = state.limiter.check(rule.name, ip, rule.limit, rule.window) {
                tracing::warn!(rule = rule.name, %ip, "rate limit exceeded");
                return too_many(retry);
            }
        }
    }
    match tokio::time::timeout(state.config.request_timeout, next.run(request)).await {
        Ok(response) => response,
        Err(_) => error_response(StatusCode::GATEWAY_TIMEOUT, "REQUEST_TIMEOUT", "Yêu cầu xử lý quá lâu, vui lòng thử lại"),
    }
}

fn too_many(retry: Duration) -> Response {
    let mut response = error_response(StatusCode::TOO_MANY_REQUESTS, "RATE_LIMITED", "Bạn thao tác quá nhanh, vui lòng thử lại sau");
    let seconds = retry.as_secs().max(1).to_string();
    if let Ok(value) = HeaderValue::from_str(&seconds) {
        response.headers_mut().insert(header::RETRY_AFTER, value);
    }
    response
}

pub fn error_response(status: StatusCode, code: &'static str, message: &'static str) -> Response {
    (status, Json(serde_json::json!({ "code": code, "message": message }))).into_response()
}

/// Lỗi do axum tự sinh (JSON sai, thiếu field, body quá lớn...) trả text/plain – đổi về JSON thống nhất.
async fn normalize_errors(request: Request, next: Next) -> Response {
    let response = next.run(request).await;
    let status = response.status();
    if !(status.is_client_error() || status.is_server_error()) {
        return response;
    }
    let is_json = response.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).is_some_and(|v| v.starts_with("application/json"));
    if is_json {
        return response;
    }
    let (code, message) = match status {
        StatusCode::BAD_REQUEST => ("BAD_REQUEST", "Yêu cầu không đúng định dạng"),
        StatusCode::UNAUTHORIZED => ("UNAUTHORIZED", "Vui lòng đăng nhập"),
        StatusCode::FORBIDDEN => ("FORBIDDEN", "Bạn không có quyền thực hiện thao tác này"),
        StatusCode::NOT_FOUND => ("NOT_FOUND", "Không tìm thấy dữ liệu"),
        StatusCode::METHOD_NOT_ALLOWED => ("METHOD_NOT_ALLOWED", "Phương thức không được hỗ trợ"),
        StatusCode::PAYLOAD_TOO_LARGE => ("PAYLOAD_TOO_LARGE", "Dữ liệu gửi lên quá lớn"),
        StatusCode::UNSUPPORTED_MEDIA_TYPE => ("UNSUPPORTED_MEDIA_TYPE", "Content-Type phải là application/json"),
        StatusCode::UNPROCESSABLE_ENTITY => ("VALIDATION_ERROR", "Dữ liệu không hợp lệ"),
        s if s.is_server_error() => ("INTERNAL_ERROR", "Lỗi máy chủ, vui lòng thử lại sau"),
        _ => ("REQUEST_ERROR", "Không xử lý được yêu cầu"),
    };
    let mut normalized = error_response(status, code, message);
    for name in [header::RETRY_AFTER, header::ALLOW] {
        if let Some(value) = response.headers().get(&name) {
            normalized.headers_mut().insert(name, value.clone());
        }
    }
    normalized
}

async fn security_headers(request: Request, next: Next) -> Response {
    let request_id = request
        .headers()
        .get("x-request-id")
        .and_then(|v| v.to_str().ok())
        .filter(|v| v.len() <= 64 && v.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'))
        .map(str::to_owned)
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let method = request.method().clone();
    let path = request.uri().path().to_owned();
    let started = Instant::now();
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    let pairs: [(&str, &str); 7] = [
        ("x-content-type-options", "nosniff"),
        ("x-frame-options", "DENY"),
        ("referrer-policy", "no-referrer"),
        ("content-security-policy", "default-src 'none'; frame-ancestors 'none'"),
        ("cache-control", "no-store"),
        ("permissions-policy", "camera=(), microphone=(), geolocation=()"),
        ("strict-transport-security", "max-age=31536000; includeSubDomains"),
    ];
    for (name, value) in pairs {
        headers.insert(HeaderName::from_static(name), HeaderValue::from_static(value));
    }
    if let Ok(value) = HeaderValue::from_str(&request_id) {
        headers.insert(HeaderName::from_static("x-request-id"), value);
    }
    // Chỉ ghi method, đường dẫn, mã trạng thái – không ghi header Authorization hay body
    tracing::info!(%method, %path, status = response.status().as_u16(), elapsed_ms = started.elapsed().as_millis() as u64, %request_id, "request");
    response
}

/// So sánh chuỗi bí mật theo thời gian hằng, tránh lộ thông tin qua thời gian phản hồi.
/// File này là bản sao giống nhau ở các service; Identity dùng cho khóa nội bộ, OTP; Event dùng kiểm
/// `x-internal-service-key` của `GET /internal/access` (File Service hỏi quyền – T-300).
pub fn secure_eq(left: &str, right: &str) -> bool {
    let (a, b) = (left.as_bytes(), right.as_bytes());
    let mut diff = a.len() ^ b.len();
    for index in 0..a.len().max(b.len()) {
        diff |= (*a.get(index).unwrap_or(&0) ^ *b.get(index).unwrap_or(&0)) as usize;
    }
    diff == 0
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::Body,
        routing::{get, post},
    };
    use tower::ServiceExt;

    fn app(rules: Vec<RateRule>) -> Router {
        let config = HardeningConfig {
            allowed_origins: vec!["http://localhost:5173".into()],
            max_body_bytes: 64,
            request_timeout: Duration::from_secs(5),
            trust_proxy_headers: false,
            global_limit_per_minute: 1000,
        };
        let router = Router::new()
            .route("/ok", get(|| async { "ok" }))
            .route("/echo", post(|Json(v): Json<serde_json::Value>| async move { Json(v) }));
        harden(router, config, rules)
    }

    fn req(method: &str, uri: &str, body: &str) -> Request {
        Request::builder().method(method).uri(uri).header("content-type", "application/json").body(Body::from(body.to_owned())).unwrap()
    }

    #[test]
    fn secure_eq_compares_whole_strings() {
        assert!(secure_eq("internal-key-123", "internal-key-123"));
        assert!(!secure_eq("internal-key-123", "internal-key-124"));
        assert!(!secure_eq("short", "short-but-longer"));
        assert!(!secure_eq("", "x"));
    }

    #[test]
    fn limiter_blocks_after_limit_and_is_per_ip() {
        let limiter = RateLimiter::default();
        let a: IpAddr = "10.0.0.1".parse().unwrap();
        let b: IpAddr = "10.0.0.2".parse().unwrap();
        for _ in 0..3 {
            assert!(limiter.check("login", a, 3, Duration::from_secs(60)).is_ok());
        }
        assert!(limiter.check("login", a, 3, Duration::from_secs(60)).is_err());
        assert!(limiter.check("login", b, 3, Duration::from_secs(60)).is_ok());
    }

    #[test]
    fn client_ip_ignores_spoofed_forwarded_entries() {
        let request = Request::builder().header("x-forwarded-for", "1.2.3.4, 10.0.0.9").body(Body::empty()).unwrap();
        assert_eq!(client_ip(&request, true), "10.0.0.9".parse::<IpAddr>().unwrap());
        assert_eq!(client_ip(&request, false), IpAddr::from([127, 0, 0, 1]));
    }

    #[tokio::test]
    async fn responses_carry_security_headers_and_request_id() {
        let response = app(vec![]).oneshot(req("GET", "/ok", "")).await.unwrap();
        assert_eq!(response.headers()["x-content-type-options"], "nosniff");
        assert_eq!(response.headers()["x-frame-options"], "DENY");
        assert!(response.headers().contains_key("x-request-id"));
    }

    #[tokio::test]
    async fn cors_allows_only_configured_origin() {
        let preflight = |origin: &str| {
            Request::builder().method("OPTIONS").uri("/echo").header("origin", origin).header("access-control-request-method", "POST").body(Body::empty()).unwrap()
        };
        let allowed = app(vec![]).oneshot(preflight("http://localhost:5173")).await.unwrap();
        assert_eq!(allowed.headers()["access-control-allow-origin"], "http://localhost:5173");
        let denied = app(vec![]).oneshot(preflight("https://evil.example")).await.unwrap();
        assert!(!denied.headers().contains_key("access-control-allow-origin"));
    }

    #[tokio::test]
    async fn oversized_and_malformed_bodies_return_json_errors() {
        let big = format!("{{\"v\":\"{}\"}}", "x".repeat(200));
        let response = app(vec![]).oneshot(req("POST", "/echo", &big)).await.unwrap();
        assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(response.headers()[header::CONTENT_TYPE], "application/json");
        let response = app(vec![]).oneshot(req("POST", "/echo", "{not json")).await.unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        assert_eq!(response.headers()[header::CONTENT_TYPE], "application/json");
    }

    #[tokio::test]
    async fn route_rule_returns_429_with_retry_after() {
        let router = app(vec![RateRule::post("echo", "/echo", 2, 60)]);
        for _ in 0..2 {
            assert_eq!(router.clone().oneshot(req("POST", "/echo", "{}")).await.unwrap().status(), StatusCode::OK);
        }
        let blocked = router.oneshot(req("POST", "/echo", "{}")).await.unwrap();
        assert_eq!(blocked.status(), StatusCode::TOO_MANY_REQUESTS);
        assert!(blocked.headers().contains_key(header::RETRY_AFTER));
    }
}

#[cfg(test)]
mod public_rule_tests {
    use super::*;

    #[test]
    fn public_rule_only_limits_anonymous_submissions_of_the_exact_path() {
        let rule = RateRule::public_post("public-request", "/requests", 20, 600);
        assert!(rule.matches(&Method::POST, "/requests", false), "form công khai");
        assert!(rule.matches(&Method::POST, "/requests/", false));
        assert!(!rule.matches(&Method::POST, "/requests", true), "đã đăng nhập: không áp dụng");
        assert!(!rule.matches(&Method::POST, "/requests/abc/receive", false), "thao tác nghiệp vụ không bị chặn");
        assert!(!rule.matches(&Method::GET, "/requests", false));
        let prefix = RateRule::post("login", "/auth/", 10, 60);
        assert!(prefix.matches(&Method::POST, "/auth/login", true), "luật theo tiền tố giữ nguyên hành vi");
    }
}
