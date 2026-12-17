//! HTTP API của File Service. Qua proxy: `/api/files/...` → `http://file-service:8084/files/...`

use std::sync::Arc;

use axum::{
    Json, Router,
    body::Body,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    application::{FileUseCases, UploadIntentInput},
    adapters::local::LocalStorage,
    domain::{FileError, Principal, attachment_disposition},
    ports::Authenticator,
};

#[derive(Clone)]
struct AppState {
    cases: Arc<FileUseCases>,
    auth: Arc<dyn Authenticator>,
    /// Có khi dùng kho local: phục vụ URL nội dung đã ký `/files/{id}/content`; dùng S3 thì route trả 404
    local: Option<Arc<LocalStorage>>,
    internal_key: Option<Arc<str>>,
}

/// `internal_key`: khóa dùng chung với Event (GET /internal/attachments/count); None ⇒ từ chối mọi lời gọi nội bộ
pub fn router(cases: Arc<FileUseCases>, auth: Arc<dyn Authenticator>, local: Option<Arc<LocalStorage>>, internal_key: Option<String>) -> Router {
    Router::new()
        .route("/health", get(|| async { Json(serde_json::json!({ "status": "ok", "service": "file-service" })) }))
        .route("/files", get(list_files))
        .route("/files/upload-intents", post(create_intent))
        .route("/files/{id}/complete", post(complete))
        .route("/files/{id}/download-url", get(download_url))
        .route("/files/{id}/sharing", axum::routing::put(share_file))
        .route("/files/{id}", axum::routing::delete(delete_file))
        // URL ký ngắn hạn (kho local) – bản thân URL là giấy phép nên không cần JWT, giống presigned URL của S3
        .route("/files/{id}/content", get(download_content).put(upload_content))
        // T-304: Event kiểm minh chứng công việc – chỉ gọi nội bộ, bắt buộc khóa nội bộ
        .route("/internal/attachments/count", get(count_attachments))
        // T-401: Event kiểm tệp minh chứng khoản chi thuộc báo cáo công việc nào
        .route("/internal/files/{id}/attachments", get(file_links))
        .with_state(AppState { cases, auth, local, internal_key: internal_key.map(Arc::from) })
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
impl From<FileError> for ApiError {
    fn from(error: FileError) -> Self {
        let (status, code, message) = match error {
            FileError::Validation(message) => (StatusCode::BAD_REQUEST, "VALIDATION_ERROR", message),
            FileError::UnsupportedType => (StatusCode::UNPROCESSABLE_ENTITY, "FILE_TYPE_NOT_ALLOWED", "Chỉ nhận tệp JPG, PNG, WEBP, PDF, DOCX, XLSX"),
            FileError::TooLarge => (StatusCode::PAYLOAD_TOO_LARGE, "FILE_TOO_LARGE", "Tệp vượt quá dung lượng cho phép (tối đa 20 MB)"),
            FileError::Rejected(message) => (StatusCode::UNPROCESSABLE_ENTITY, "FILE_REJECTED", message),
            FileError::NotFound => (StatusCode::NOT_FOUND, "NOT_FOUND", "Không tìm thấy tệp"),
            FileError::Forbidden => (StatusCode::FORBIDDEN, "FORBIDDEN", "Bạn không có quyền thực hiện thao tác này"),
            FileError::Unauthorized => (StatusCode::UNAUTHORIZED, "UNAUTHORIZED", "Vui lòng đăng nhập"),
            FileError::Conflict => (StatusCode::CONFLICT, "FILE_STATE_CONFLICT", "Tệp không còn ở trạng thái cho phép thao tác này"),
            FileError::Unavailable => (StatusCode::SERVICE_UNAVAILABLE, "SERVICE_UNAVAILABLE", "Dịch vụ lưu trữ tạm thời không sẵn sàng, vui lòng thử lại sau"),
            FileError::Internal => (StatusCode::INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "Lỗi hệ thống lưu trữ tệp, vui lòng thử lại sau"),
        };
        Self { code, message, status }
    }
}

type ApiResult<T> = Result<T, ApiError>;

/// Đọc Bearer token, xác thực, trả về người dùng + token gốc (chuyển tiếp cho Event khi hỏi quyền)
async fn signed_in(state: &AppState, headers: &HeaderMap) -> ApiResult<(Principal, String)> {
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .ok_or(FileError::Unauthorized)?;
    let principal = state.auth.authenticate(token).await?;
    Ok((principal, token.to_owned()))
}

async fn create_intent(State(state): State<AppState>, headers: HeaderMap, Json(input): Json<UploadIntentInput>) -> ApiResult<impl IntoResponse> {
    let (principal, token) = signed_in(&state, &headers).await?;
    let intent = state.cases.create_upload_intent(&principal, &token, input).await?;
    Ok((StatusCode::CREATED, Json(intent)))
}

async fn complete(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<impl IntoResponse> {
    let (principal, _) = signed_in(&state, &headers).await?;
    Ok(Json(state.cases.complete(&principal, id).await?))
}

async fn download_url(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<impl IntoResponse> {
    let (principal, token) = signed_in(&state, &headers).await?;
    let url = state.cases.download_url(&principal, &token, id).await?;
    // URL ký sẵn là bí mật ngắn hạn – không cho trình duyệt / proxy lưu đệm
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(url)))
}

async fn delete_file(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    let (principal, token) = signed_in(&state, &headers).await?;
    state.cases.delete(&principal, &token, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct Sharing {
    customer_visible: bool,
}

async fn share_file(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>, Json(input): Json<Sharing>) -> ApiResult<StatusCode> {
    let (_, token) = signed_in(&state, &headers).await?;
    state.cases.set_customer_visible(&token, id, input.customer_visible).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct ListQuery {
    entity_type: String,
    entity_id: Uuid,
}

async fn list_files(State(state): State<AppState>, headers: HeaderMap, Query(query): Query<ListQuery>) -> ApiResult<impl IntoResponse> {
    let (_, token) = signed_in(&state, &headers).await?;
    Ok(Json(state.cases.list(&token, &query.entity_type, query.entity_id).await?))
}

#[derive(Deserialize)]
struct Signed {
    exp: i64,
    sig: String,
}

fn verify(state: &AppState, id: Uuid, method: &str, signed: &Signed) -> ApiResult<()> {
    let local = state.local.as_ref().ok_or(FileError::NotFound)?;
    local.signer().verify(id, method, signed.exp, &signed.sig, chrono::Utc::now().timestamp())?;
    Ok(())
}

async fn upload_content(State(state): State<AppState>, Path(id): Path<Uuid>, Query(signed): Query<Signed>, headers: HeaderMap, body: Body) -> ApiResult<StatusCode> {
    verify(&state, id, "PUT", &signed)?;
    // Đọc body với trần riêng 20 MB (giới hạn 64 KB chung chỉ áp cho JSON); vượt trần → 413
    let limit = state.cases.max_bytes() as usize;
    if headers.get(header::CONTENT_LENGTH).and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<u64>().ok()).is_some_and(|len| len > limit as u64) {
        return Err(FileError::TooLarge.into());
    }
    let bytes = axum::body::to_bytes(body, limit).await.map_err(|_| FileError::TooLarge)?;
    let content_type = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok());
    state.cases.put_content(id, content_type, bytes.to_vec()).await?;
    Ok(StatusCode::OK)
}

async fn download_content(State(state): State<AppState>, Path(id): Path<Uuid>, Query(signed): Query<Signed>) -> ApiResult<Response> {
    verify(&state, id, "GET", &signed)?;
    let (bytes, mime, name) = state.cases.get_content(id).await?;
    let headers = [
        (header::CONTENT_TYPE, mime),
        // Luôn tải về, không hiển thị trong trình duyệt (chống chạy nội dung độc hại cùng origin)
        (header::CONTENT_DISPOSITION, attachment_disposition(&name)),
        (header::CACHE_CONTROL, "private, no-store".to_owned()),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_owned()),
    ];
    Ok((headers, bytes).into_response())
}

#[derive(Deserialize)]
struct CountQuery {
    entity_type: String,
    entity_id: Uuid,
}

fn internal_only(state: &AppState, headers: &HeaderMap) -> ApiResult<()> {
    let given = headers.get("x-internal-service-key").and_then(|v| v.to_str().ok()).unwrap_or_default();
    match &state.internal_key {
        Some(key) if !given.is_empty() && crate::adapters::hardening::secure_eq(given, key) => Ok(()),
        _ => Err(FileError::Forbidden.into()),
    }
}

/// Chỉ Event Service (giữ khóa nội bộ) được hỏi; sai/thiếu khóa ⇒ 403
async fn count_attachments(State(state): State<AppState>, headers: HeaderMap, Query(query): Query<CountQuery>) -> ApiResult<impl IntoResponse> {
    internal_only(&state, &headers)?;
    Ok(Json(state.cases.count_active(&query.entity_type, query.entity_id).await?))
}

async fn file_links(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<impl IntoResponse> {
    internal_only(&state, &headers)?;
    Ok(Json(state.cases.file_links(id).await?))
}
