use std::{net::SocketAddr, sync::Arc};

use axum::{
    Extension, Json, Router,
    extract::{ConnectInfo, State},
    http::{HeaderMap, StatusCode, header::AUTHORIZATION},
    response::{IntoResponse, Response},
    routing::post,
};
use serde::{Deserialize, Serialize};

use crate::auth::{
    application::AuthUseCases,
    domain::{AuthError, OTP_TTL_MINUTES, RegisterProfile},
};

#[derive(Clone)]
struct AppState {
    use_cases: Arc<AuthUseCases>,
}

#[derive(Deserialize)]
struct ChangePasswordRequest {
    current_password: String,
    new_password: String,
}

#[derive(Deserialize)]
struct ChangeEmailRequest {
    new_email: String,
    current_password: String,
}

#[derive(Serialize)]
struct EmailChangePending {
    new_email: String,
    expires_in_minutes: i64,
    delivery: &'static str,
}

#[derive(Serialize)]
struct OtpSent {
    expires_in_minutes: i64,
    delivery: &'static str,
}

#[derive(Deserialize)]
struct ConfirmEmailChangeRequest {
    otp: String,
}

/// Access token của người dùng đang đăng nhập (đổi mật khẩu / email)
fn bearer(headers: &HeaderMap) -> Result<&str, ApiError> {
    headers
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .ok_or_else(|| map_error(AuthError::InvalidAccessToken))
}

#[derive(Deserialize)]
struct Credentials {
    email: String,
    password: String,
}

#[derive(Deserialize)]
struct RegisterRequest {
    email: String,
    password: String,
    full_name: Option<String>,
    phone: Option<String>,
}

#[derive(Deserialize)]
struct RefreshRequest {
    refresh_token: String,
}

#[derive(Deserialize)]
struct VerifyRegistrationRequest {
    email: String,
    otp: String,
}

#[derive(Serialize)]
struct RegistrationPending {
    email: String,
    expires_in_minutes: i64,
    /// `email` hoặc `dev_file` – giao diện báo người dùng nơi lấy mã
    delivery: &'static str,
}

#[derive(Serialize)]
struct OtpRequested {
    delivery: &'static str,
}

#[derive(Deserialize)]
struct GoogleLoginRequest {
    access_token: String,
}

#[derive(Deserialize)]
struct ForgotPasswordRequest {
    email: String,
}

#[derive(Deserialize)]
struct ResetPasswordRequest {
    email: String,
    otp: String,
    new_password: String,
}

#[derive(Serialize)]
struct ApiError {
    code: &'static str,
    message: &'static str,
    #[serde(skip)]
    status: StatusCode,
}

pub fn router(use_cases: Arc<AuthUseCases>) -> Router {
    let state = AppState { use_cases };
    Router::new()
        .route("/auth/register", post(register))
        .route("/auth/verify-registration", post(verify_registration))
        .route("/auth/login", post(login))
        .route("/auth/google", post(google_login))
        .route("/auth/facebook", post(facebook_login))
        // Người dùng đã đăng nhập (Bearer token)
        .route("/auth/change-password", post(change_password))
        .route("/auth/change-password/confirm", post(confirm_password_change))
        .route("/auth/change-email", post(request_email_change))
        .route("/auth/change-email/confirm", post(confirm_email_change))
        .route("/auth/refresh-token", post(refresh))
        .route("/auth/logout", post(logout))
        .route("/auth/forgot-password", post(forgot_password))
        .route("/auth/reset-password", post(reset_password))
        .with_state(state)
}

fn client_ip(connect: Option<Extension<ConnectInfo<SocketAddr>>>) -> Option<String> {
    connect.map(|Extension(info)| info.0.ip().to_string())
}

/// Bước 1: gửi OTP về email. Tài khoản chỉ được tạo ở bước 2 (`/auth/verify-registration`).
async fn register(
    State(state): State<AppState>,
    connect: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(body): Json<RegisterRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let ip = client_ip(connect);
    let profile = RegisterProfile { full_name: body.full_name, phone: body.phone };
    state
        .use_cases
        .start_registration(&body.email, &body.password, profile, ip.as_deref())
        .await
        .map_err(map_error)?;
    Ok((
        StatusCode::ACCEPTED,
        Json(RegistrationPending {
            email: body.email.trim().to_ascii_lowercase(),
            expires_in_minutes: OTP_TTL_MINUTES,
            delivery: state.use_cases.otp_delivery(),
        }),
    ))
}

async fn verify_registration(
    State(state): State<AppState>,
    Json(body): Json<VerifyRegistrationRequest>,
) -> Result<impl IntoResponse, ApiError> {
    state
        .use_cases
        .verify_registration(&body.email, &body.otp)
        .await
        .map(|tokens| (StatusCode::CREATED, Json(tokens)))
        .map_err(map_error)
}

async fn google_login(
    State(state): State<AppState>,
    connect: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(body): Json<GoogleLoginRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let ip = client_ip(connect);
    state
        .use_cases
        .login_with_google(&body.access_token, ip.as_deref())
        .await
        .map(|tokens| (StatusCode::OK, Json(tokens)))
        .map_err(map_error)
}

/// Đổi mật khẩu bước 1: kiểm tra mật khẩu hiện tại, gửi OTP về email tài khoản
async fn change_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<ChangePasswordRequest>,
) -> Result<impl IntoResponse, ApiError> {
    state
        .use_cases
        .request_password_change(bearer(&headers)?, &body.current_password, &body.new_password)
        .await
        .map_err(map_error)?;
    Ok((
        StatusCode::ACCEPTED,
        Json(OtpSent { expires_in_minutes: OTP_TTL_MINUTES, delivery: state.use_cases.otp_delivery() }),
    ))
}

/// Đổi mật khẩu bước 2: nhập OTP để áp dụng mật khẩu mới
async fn confirm_password_change(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<ConfirmEmailChangeRequest>,
) -> Result<impl IntoResponse, ApiError> {
    state
        .use_cases
        .confirm_password_change(bearer(&headers)?, &body.otp)
        .await
        .map(|tokens| (StatusCode::OK, Json(tokens)))
        .map_err(map_error)
}

async fn request_email_change(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<ChangeEmailRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let new_email = state
        .use_cases
        .request_email_change(bearer(&headers)?, &body.new_email, &body.current_password)
        .await
        .map_err(map_error)?;
    Ok((
        StatusCode::ACCEPTED,
        Json(EmailChangePending { new_email, expires_in_minutes: OTP_TTL_MINUTES, delivery: state.use_cases.otp_delivery() }),
    ))
}

async fn confirm_email_change(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<ConfirmEmailChangeRequest>,
) -> Result<impl IntoResponse, ApiError> {
    state
        .use_cases
        .confirm_email_change(bearer(&headers)?, &body.otp)
        .await
        .map(|tokens| (StatusCode::OK, Json(tokens)))
        .map_err(map_error)
}

async fn facebook_login(
    State(state): State<AppState>,
    connect: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(body): Json<GoogleLoginRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let ip = client_ip(connect);
    state
        .use_cases
        .login_with_facebook(&body.access_token, ip.as_deref())
        .await
        .map(|tokens| (StatusCode::OK, Json(tokens)))
        .map_err(map_error)
}

async fn login(
    State(state): State<AppState>,
    connect: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(body): Json<Credentials>,
) -> Result<impl IntoResponse, ApiError> {
    let ip = client_ip(connect);
    state
        .use_cases
        .login_from(&body.email, &body.password, ip.as_deref())
        .await
        .map(|tokens| (StatusCode::OK, Json(tokens)))
        .map_err(map_error)
}

async fn refresh(
    State(state): State<AppState>,
    Json(body): Json<RefreshRequest>,
) -> Result<impl IntoResponse, ApiError> {
    state
        .use_cases
        .refresh(&body.refresh_token)
        .await
        .map(|tokens| (StatusCode::OK, Json(tokens)))
        .map_err(map_error)
}

async fn logout(
    State(state): State<AppState>,
    Json(body): Json<RefreshRequest>,
) -> Result<impl IntoResponse, ApiError> {
    state
        .use_cases
        .logout(&body.refresh_token)
        .await
        .map(|_| StatusCode::NO_CONTENT)
        .map_err(map_error)
}

/// Luôn trả 202 dù email có tồn tại hay không – không cho dò tài khoản
async fn forgot_password(
    State(state): State<AppState>,
    connect: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(body): Json<ForgotPasswordRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let ip = client_ip(connect);
    state
        .use_cases
        .request_password_reset(&body.email, ip.as_deref())
        .await
        .map(|_| (StatusCode::ACCEPTED, Json(OtpRequested { delivery: state.use_cases.otp_delivery() })))
        .map_err(map_error)
}

async fn reset_password(
    State(state): State<AppState>,
    Json(body): Json<ResetPasswordRequest>,
) -> Result<impl IntoResponse, ApiError> {
    state
        .use_cases
        .reset_password(&body.email, &body.otp, &body.new_password)
        .await
        .map(|_| StatusCode::NO_CONTENT)
        .map_err(map_error)
}

fn map_error(error: AuthError) -> ApiError {
    match error {
        AuthError::InvalidCredentials => ApiError {
            code: "INVALID_CREDENTIALS",
            message: "Email hoặc mật khẩu không đúng",
            status: StatusCode::UNAUTHORIZED,
        },
        AuthError::InvalidAccessToken => ApiError {
            code: "INVALID_ACCESS_TOKEN",
            message: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn",
            status: StatusCode::UNAUTHORIZED,
        },
        AuthError::InactiveAccount => ApiError {
            code: "ACCOUNT_INACTIVE",
            message: "Tài khoản đã bị khóa hoặc ngừng hoạt động",
            status: StatusCode::FORBIDDEN,
        },
        AuthError::InvalidRefreshToken => ApiError {
            code: "INVALID_REFRESH_TOKEN",
            message: "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại",
            status: StatusCode::UNAUTHORIZED,
        },
        AuthError::DuplicateEmail => ApiError {
            code: "EMAIL_ALREADY_EXISTS",
            message: "Email đã được đăng ký",
            status: StatusCode::CONFLICT,
        },
        AuthError::AccountLocked => ApiError {
            code: "ACCOUNT_TEMPORARILY_LOCKED",
            message: "Đăng nhập sai quá nhiều lần, vui lòng thử lại sau",
            status: StatusCode::TOO_MANY_REQUESTS,
        },
        AuthError::InvalidOtp => ApiError {
            code: "INVALID_OTP",
            message: "Mã xác thực không đúng hoặc đã hết hạn",
            status: StatusCode::BAD_REQUEST,
        },
        AuthError::EmailDeliveryFailed => ApiError {
            code: "EMAIL_DELIVERY_FAILED",
            message: "Không gửi được email xác thực, vui lòng thử lại",
            status: StatusCode::SERVICE_UNAVAILABLE,
        },
        AuthError::GoogleNotConfigured => ApiError {
            code: "GOOGLE_NOT_CONFIGURED",
            message: "Máy chủ chưa bật đăng nhập Google",
            status: StatusCode::SERVICE_UNAVAILABLE,
        },
        AuthError::GoogleAuthFailed => ApiError {
            code: "GOOGLE_AUTH_FAILED",
            message: "Không xác minh được tài khoản Google",
            status: StatusCode::UNAUTHORIZED,
        },
        AuthError::FacebookNotConfigured => ApiError {
            code: "FACEBOOK_NOT_CONFIGURED",
            message: "Máy chủ chưa bật đăng nhập Facebook",
            status: StatusCode::SERVICE_UNAVAILABLE,
        },
        AuthError::FacebookAuthFailed => ApiError {
            code: "FACEBOOK_AUTH_FAILED",
            message: "Không xác minh được tài khoản Facebook",
            status: StatusCode::UNAUTHORIZED,
        },
        AuthError::WrongPassword => ApiError {
            code: "WRONG_PASSWORD",
            message: "Mật khẩu hiện tại không đúng",
            status: StatusCode::BAD_REQUEST,
        },
        AuthError::SocialEmailMissing => ApiError {
            code: "SOCIAL_EMAIL_MISSING",
            message: "Tài khoản mạng xã hội không cung cấp địa chỉ email",
            status: StatusCode::UNPROCESSABLE_ENTITY,
        },
        AuthError::Validation(_) => ApiError {
            code: "VALIDATION_ERROR",
            message: "Dữ liệu không hợp lệ",
            status: StatusCode::UNPROCESSABLE_ENTITY,
        },
        AuthError::Internal => ApiError {
            code: "INTERNAL_ERROR",
            message: "Lỗi hệ thống xác thực, vui lòng thử lại sau",
            status: StatusCode::INTERNAL_SERVER_ERROR,
        },
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status, Json(self)).into_response()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::{
        domain::{AccessClaims, Account, AuthError, NewAccount, PendingRegistration},
        ports::{AuthRepository, PasswordHasher, TokenService},
    };
    use async_trait::async_trait;
    use chrono::{DateTime, Utc};
    use tower::ServiceExt;
    use uuid::Uuid;

    struct EmptyRepo;
    #[async_trait]
    impl AuthRepository for EmptyRepo {
        async fn create_account(&self, _: NewAccount) -> Result<Account, AuthError> {
            unreachable!()
        }
        async fn find_account_by_email(&self, _: &str) -> Result<Option<Account>, AuthError> {
            Ok(None)
        }
        async fn save_refresh_session(&self, _: Uuid, _: &str, _: Uuid, _: DateTime<Utc>) -> Result<(), AuthError> {
            unreachable!()
        }
        async fn rotate_refresh_session_and_find_account(&self, _: &str, _: &str, _: DateTime<Utc>) -> Result<Account, AuthError> {
            Err(AuthError::InvalidRefreshToken)
        }
        async fn revoke_refresh_session(&self, _: &str) -> Result<(), AuthError> {
            Ok(())
        }
        async fn save_reset_otp(&self, _: Uuid, _: &str, _: DateTime<Utc>, _: Option<&str>) -> Result<(), AuthError> {
            unreachable!()
        }
        async fn reset_password_with_otp(&self, _: Uuid, _: &str, _: &str, _: i16) -> Result<(), AuthError> {
            unreachable!()
        }
        async fn save_pending_registration(&self, _: &PendingRegistration, _: &str, _: DateTime<Utc>, _: Option<&str>) -> Result<(), AuthError> {
            unreachable!()
        }
        async fn take_pending_registration(&self, _: &str, _: &str, _: i16) -> Result<PendingRegistration, AuthError> {
            Err(AuthError::InvalidOtp)
        }
    }
    struct DummyHasher;
    impl PasswordHasher for DummyHasher {
        fn hash(&self, _: &str) -> Result<String, AuthError> {
            Ok(String::new())
        }
        fn verify(&self, _: &str, _: &str) -> Result<bool, AuthError> {
            Ok(false)
        }
    }
    struct DummyTokens;
    impl TokenService for DummyTokens {
        fn issue(&self, _: Uuid, _: &str, _: &[String], _: &[String]) -> Result<(String, i64), AuthError> {
            unreachable!()
        }
        fn new_refresh_token(&self) -> String {
            String::new()
        }
        fn hash_refresh_token(&self, _: &str) -> String {
            String::new()
        }
        fn refresh_expiry(&self) -> DateTime<Utc> {
            Utc::now()
        }
        fn verify_access_token(&self, _: &str) -> Result<AccessClaims, AuthError> {
            Err(AuthError::InvalidAccessToken)
        }
        fn new_otp(&self) -> String {
            unreachable!()
        }
    }

    fn app() -> Router {
        router(Arc::new(AuthUseCases::new(Arc::new(EmptyRepo), Arc::new(DummyHasher), Arc::new(DummyTokens))))
    }

    fn post(uri: &str, body: &'static str) -> axum::http::Request<axum::body::Body> {
        axum::http::Request::builder()
            .method("POST")
            .uri(uri)
            .header("content-type", "application/json")
            .body(axum::body::Body::from(body))
            .unwrap()
    }

    #[tokio::test]
    async fn login_returns_401_for_invalid_credentials() {
        let response = app().oneshot(post("/auth/login", r#"{"email":"none@example.com","password":"password-123"}"#)).await.unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn forgot_password_answers_202_for_unknown_email() {
        let response = app().oneshot(post("/auth/forgot-password", r#"{"email":"none@example.com"}"#)).await.unwrap();
        assert_eq!(response.status(), StatusCode::ACCEPTED);
    }

    #[tokio::test]
    async fn reset_password_rejects_unknown_account_with_invalid_otp() {
        let response = app()
            .oneshot(post("/auth/reset-password", r#"{"email":"none@example.com","otp":"123456","new_password":"new-secret-pass"}"#))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn verify_registration_with_unknown_code_returns_400() {
        let response = app().oneshot(post("/auth/verify-registration", r#"{"email":"none@example.com","otp":"123456"}"#)).await.unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn register_without_mail_delivery_returns_503_and_creates_nothing() {
        // EmptyRepo: create_account / save_pending_registration là unreachable!() – không được gọi tới
        let response = app()
            .oneshot(post("/auth/register", r#"{"email":"new@example.com","password":"long-enough-1","full_name":"Khach Moi"}"#))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    }

    #[tokio::test]
    async fn google_login_is_rejected_when_not_configured() {
        let response = app().oneshot(post("/auth/google", r#"{"access_token":"ya29.fake"}"#)).await.unwrap();
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    }

    #[tokio::test]
    async fn facebook_login_is_rejected_when_not_configured() {
        let response = app().oneshot(post("/auth/facebook", r#"{"access_token":"EAAB.fake"}"#)).await.unwrap();
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    }

    #[tokio::test]
    async fn introspection_endpoint_is_no_longer_exposed() {
        let response = app().oneshot(post("/auth/introspect", r#"{"access_token":"x"}"#)).await.unwrap();
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }

    #[test]
    fn internal_errors_map_to_500() {
        let response = map_error(AuthError::Internal).into_response();
        assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
    }
}
