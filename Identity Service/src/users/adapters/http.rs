use std::sync::Arc;

use axum::{
    Extension, Json, Router,
    body::Body,
    extract::{Path, Query, State},
    http::{HeaderMap, Request, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{delete, get, post, put},
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::users::{
    application::UserUseCases,
    domain::{
        AccountStatus, AuditPage, AuditQuery, Authority, CreateAuthority, CreateCustomer, CreateRole, CustomerInput, CustomerPage, CustomerSummary, CustomerQuery, CreateStaff, CreateStaffProfile, CreateUser,
        Principal, Role, StaffAccount, StaffProfile, UpdateProfile, User, UserError, UserStatus,
    },
};

#[derive(Clone)]
struct AppState {
    use_cases: Arc<UserUseCases>,
}

#[derive(Serialize)]
struct ApiError {
    code: &'static str,
    message: std::borrow::Cow<'static, str>,
    #[serde(skip)]
    status: StatusCode,
}

#[derive(Deserialize)]
struct ListQuery {
    limit: Option<i64>,
    offset: Option<i64>,
}

#[derive(Deserialize)]
struct StatusInput {
    status: UserStatus,
}

#[derive(Serialize)]
struct Message {
    message: &'static str,
}

pub fn router(use_cases: Arc<UserUseCases>) -> Router {
    let state = AppState {
        use_cases: use_cases.clone(),
    };
    let public = Router::new()
        .route("/health", get(health))
        .with_state(state.clone());
    // Lời gọi giữa các service (khóa X-Internal-Service-Key); Gateway chặn /api/*/internal/*
    let internal = Router::new()
        .route("/internal/users/{user_id}/status", get(internal_account_status))
        .route("/internal/directory", get(internal_directory))
        .with_state(state.clone());
    let protected = Router::new()
        .route("/me", get(me))
        .route("/users", post(create_user).get(list_users))
        // Admin tạo nhân viên (đủ trường bắt buộc + chức danh)
        .route("/users/staff", post(create_staff_account))
        // Quản lý thông tin khách hàng
        .route("/customers", get(list_customers).post(create_customer))
        .route("/customers/{user_id}", put(update_customer))
        // Nhật ký thao tác quản trị (NFR-05)
        .route("/audit", get(list_audit))
        .route("/customers/{user_id}/status", put(set_customer_status))
        .route("/directory", get(directory))
        .route(
            "/users/{user_id}",
            get(get_user).patch(update_user).delete(delete_user),
        )
        .route("/users/{user_id}/status", put(set_status))
        .route(
            "/users/{user_id}/roles/{role_code}",
            put(assign_role).delete(remove_role),
        )
        .route(
            "/users/{user_id}/staff-profile",
            get(get_staff).post(create_staff),
        )
        .route("/roles", get(list_roles).post(create_role))
        .route("/roles/{role_code}", delete(delete_role))
        .route(
            "/roles/{role_code}/authorities/{authority_code}",
            put(assign_authority).delete(remove_authority),
        )
        .route("/authorities", post(create_authority).get(list_authorities))
        .route_layer(middleware::from_fn_with_state(state.clone(), authenticate))
        .with_state(state);
    Router::new().merge(public).merge(internal).merge(protected)
}

include!("http/profiles.inc");
include!("http/health.inc");
include!("http/authentication.inc");
include!("http/users.inc");
include!("http/authorization.inc");

fn map_error(error: UserError) -> ApiError {
    match error {
        UserError::Validation(message) => ApiError {
            code: "VALIDATION_ERROR",
            message: if message.is_empty() { "Dữ liệu không hợp lệ".into() } else { message.into() },
            status: StatusCode::UNPROCESSABLE_ENTITY,
        },
        UserError::NotFound => ApiError {
            code: "NOT_FOUND",
            message: "Không tìm thấy dữ liệu".into(),
            status: StatusCode::NOT_FOUND,
        },
        UserError::DuplicateEmail => ApiError {
            code: "EMAIL_ALREADY_EXISTS",
            message: "Email đã được đăng ký".into(),
            status: StatusCode::CONFLICT,
        },
        UserError::DuplicateIdNumber => ApiError {
            code: "DUPLICATE_ID_NUMBER",
            message: "Số CCCD đã được dùng cho nhân viên khác".into(),
            status: StatusCode::CONFLICT,
        },
        UserError::Conflict | UserError::RoleInUse => ApiError {
            code: "CONFLICT",
            message: "Dữ liệu vừa thay đổi, vui lòng tải lại trang".into(),
            status: StatusCode::CONFLICT,
        },
        UserError::Forbidden => ApiError {
            code: "FORBIDDEN",
            message: "Bạn không có quyền thực hiện thao tác này".into(),
            status: StatusCode::FORBIDDEN,
        },
        UserError::Unauthorized => ApiError {
            code: "UNAUTHORIZED",
            message: "Vui lòng đăng nhập".into(),
            status: StatusCode::UNAUTHORIZED,
        },
        UserError::Internal => ApiError {
            code: "INTERNAL_ERROR",
            message: "Lỗi hệ thống người dùng, vui lòng thử lại sau".into(),
            status: StatusCode::INTERNAL_SERVER_ERROR,
        },
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status, Json(self)).into_response()
    }
}
