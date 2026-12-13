//! HTTP API của Notification Service. Qua Gateway / proxy Vite: `/api/notifications/...` → `http://127.0.0.1:8085/notifications/...`
//! Nội bộ: `POST /internal/events` (Event Service gửi sự kiện outbox, khóa `x-internal-service-key`).

use std::sync::Arc;

use axum::{
    Json, Router,
    extract::{Query, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    adapters::hardening::secure_eq,
    application::NotificationUseCases,
    domain::{IncomingEvent, NotifyError, Principal},
    ports::Authenticator,
};

#[derive(Clone)]
struct AppState {
    cases: Arc<NotificationUseCases>,
    auth: Arc<dyn Authenticator>,
    /// Khóa nội bộ dùng chung với Event; None ⇒ từ chối mọi lời gọi nội bộ
    internal_key: Option<Arc<str>>,
}

pub fn router(cases: Arc<NotificationUseCases>, auth: Arc<dyn Authenticator>, internal_key: Option<String>) -> Router {
    Router::new()
        .route("/health", get(|| async { Json(serde_json::json!({ "status": "ok", "service": "notification-service" })) }))
        .route("/internal/events", post(ingest))
        .route("/notifications", get(list))
        .route("/notifications/unread-count", get(unread_count))
        .route("/notifications/read", post(mark_read))
        .with_state(AppState { cases, auth, internal_key: internal_key.map(Arc::from) })
}

#[derive(Serialize)]
struct ApiError {
    code: &'static str,
    message: &'static str,
    #[serde(skip)]
    status: StatusCode,
}
impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status, Json(self)).into_response()
    }
}
impl From<NotifyError> for ApiError {
    fn from(error: NotifyError) -> Self {
        let (status, code, message) = match error {
            NotifyError::Unauthorized => (StatusCode::UNAUTHORIZED, "UNAUTHORIZED", "Vui lòng đăng nhập"),
            NotifyError::Forbidden => (StatusCode::FORBIDDEN, "FORBIDDEN", "Bạn không có quyền thực hiện thao tác này"),
            NotifyError::Invalid(message) => (StatusCode::UNPROCESSABLE_ENTITY, "VALIDATION_ERROR", message),
            NotifyError::Internal => (StatusCode::INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "Lỗi hệ thống thông báo, vui lòng thử lại sau"),
        };
        Self { code, message, status }
    }
}

type ApiResult<T> = Result<T, ApiError>;

async fn signed_in(state: &AppState, headers: &HeaderMap) -> ApiResult<Principal> {
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .ok_or(NotifyError::Unauthorized)?;
    Ok(state.auth.authenticate(token).await?)
}

/// Chỉ Event Service (giữ khóa nội bộ) được gửi sự kiện; sai/thiếu khóa ⇒ 403 như các service khác
fn internal_caller(state: &AppState, headers: &HeaderMap) -> ApiResult<()> {
    let given = headers.get("x-internal-service-key").and_then(|v| v.to_str().ok()).unwrap_or_default();
    match &state.internal_key {
        Some(key) if !given.is_empty() && secure_eq(given, key) => Ok(()),
        _ => Err(NotifyError::Forbidden.into()),
    }
}

async fn ingest(State(state): State<AppState>, headers: HeaderMap, Json(event): Json<IncomingEvent>) -> ApiResult<impl IntoResponse> {
    internal_caller(&state, &headers)?;
    let outcome = state.cases.ingest(event).await?;
    // 201: vừa tạo; 200: đã xử lý trước đó (gửi lại) – cả hai Event đều coi là đã giao
    Ok((if outcome.created { StatusCode::CREATED } else { StatusCode::OK }, Json(outcome)))
}

#[derive(Deserialize)]
struct ListQuery {
    limit: Option<i64>,
}

async fn list(State(state): State<AppState>, headers: HeaderMap, Query(query): Query<ListQuery>) -> ApiResult<impl IntoResponse> {
    let principal = signed_in(&state, &headers).await?;
    Ok(Json(state.cases.list(&principal, query.limit).await?))
}

async fn unread_count(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<impl IntoResponse> {
    let principal = signed_in(&state, &headers).await?;
    Ok(Json(serde_json::json!({ "unread": state.cases.unread_count(&principal).await? })))
}

#[derive(Deserialize, Default)]
struct ReadInput {
    #[serde(default)]
    ids: Vec<Uuid>,
}

async fn mark_read(State(state): State<AppState>, headers: HeaderMap, Json(input): Json<ReadInput>) -> ApiResult<StatusCode> {
    let principal = signed_in(&state, &headers).await?;
    state.cases.mark_read(&principal, input.ids).await?;
    Ok(StatusCode::NO_CONTENT)
}
