use std::sync::Arc;

use axum::{
    Json, Router,
    body::Body,
    extract::{Extension, Path, Query, State},
    http::{HeaderMap, Request, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, patch, post, put},
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{application::EventUseCases, domain::*, ports::IdentityProvider};

#[derive(Clone)]
struct StateData {
    cases: Arc<EventUseCases>,
    identity: Arc<dyn IdentityProvider>,
    /// INTERNAL_SERVICE_KEY – None thì /internal/access luôn 404
    internal_key: Option<Arc<str>>,
}
#[derive(Serialize)]
struct ApiError {
    code: &'static str,
    message: &'static str,
    #[serde(skip)]
    status: StatusCode,
    /// Chi tiết lỗi dữ liệu (vd. danh sách nội dung còn thiếu) để giao diện hiển thị cho người dùng
    #[serde(skip_serializing_if = "Option::is_none")]
    details: Option<String>,
}
#[derive(Deserialize)]
struct Page {
    limit: Option<i64>,
    offset: Option<i64>,
}
#[derive(Deserialize)]
struct CreateEventInput {
    quotation_id: Uuid,
    #[serde(flatten)]
    event: CreateEvent,
}

pub fn router(cases: Arc<EventUseCases>, identity: Arc<dyn IdentityProvider>, internal_key: Option<String>) -> Router {
    let state = StateData { cases, identity, internal_key: internal_key.map(Arc::from) };
    let public = Router::new()
        .route("/health", get(health))
        .route("/requests", post(create_request_optional))
        .route("/live", get(live_stream))
        // T-300: File Service hỏi quyền (tự kiểm khóa nội bộ + token người dùng)
        .route("/internal/access", get(internal_access))
        .with_state(state.clone());
    let protected = Router::new()
        .route("/requests", get(list_requests))
        .route("/requests/search", get(search_requests))
        // T-705: báo giá / tư vấn / đánh giá của mọi hồ sơ trong phạm vi – 1 lời gọi
        .route("/requests/related", get(request_related))
        .route("/requests/holds", get(list_holds))
        .route("/requests/{id}/hold", get(hold_status).post(hold_request).delete(release_hold))
        .route("/requests/{id}/hold/extend", post(extend_hold))
        .route("/requests/{id}", get(get_request))
        .route("/requests/{id}/status", put(transition_request))
        .route("/requests/{id}/receive", post(receive_request))
        .route("/requests/{id}/history", get(request_history))
        .route("/requests/{id}/dossier", patch(update_dossier))
        .route("/requests/{id}/contacts", post(add_contact))
        .route("/requests/{id}/submit-evaluation", post(submit_for_evaluation))
        .route("/requests/{id}/evaluation-draft", get(evaluation_draft))
        .route(
            "/requests/{id}/consultations",
            get(list_consultations).post(add_consultation),
        )
        .route(
            "/requests/{id}/evaluations",
            get(list_evaluations).post(add_evaluation),
        )
        .route(
            "/requests/{id}/quotations",
            get(list_quotations).post(create_quotation),
        )
        .route("/quotations/{id}", put(update_quotation))
        .route("/quotations/{id}/send", post(send_quotation))
        .route("/quotations/{id}/responses", post(respond_quotation))
        .route("/requests/{id}/events", post(create_event))
        .route("/events", get(list_events))
        // T-705: công việc / chi phí của mọi sự kiện trong phạm vi – 1 lời gọi
        .route("/events/related", get(event_related))
        .route("/events/{id}", get(get_event).patch(update_event))
        .route("/events/{id}/status", put(transition_event))
        .route("/events/{id}/history", get(event_history))
        .route("/events/{id}/members", post(add_member))
        .route("/events/{id}/team", get(event_team))
        .route("/events/{id}/tasks", get(list_tasks).post(create_task))
        .route("/events/{id}/plan", get(get_plan).put(save_plan))
        .route("/events/{id}/plan/submit", post(submit_plan))
        .route("/events/{id}/plan/suggestions", get(plan_suggestions))
        .route("/events/{id}/plan/ai-suggestions", post(ai_plan_suggestions))
        .route("/events/{id}/plan/review", post(review_plan))
        .route("/events/{id}/assignments/complete", post(complete_staffing))
        .route("/events/{id}/costs", get(list_costs).post(record_cost))
        .route("/events/{id}/summary", get(event_summary))
        .route("/reports/overview", get(report_overview))
        .route("/reports/activity", get(recent_activity))
        .route(
            "/events/{id}/review",
            get(get_event_review).post(review_event),
        )
        .route("/tasks/{id}/assignees", post(assign_task))
        .route("/schedule-conflicts", post(schedule_conflicts))
        .route("/tasks/{id}/progress", put(update_task_progress))
        // UC-11 (T-304): nhân viên thực hiện công việc
        .route("/tasks/mine", get(my_tasks))
        .route("/tasks/{id}", get(task_detail))
        .route("/tasks/{id}/updates", get(task_updates))
        .route("/tasks/{id}/start", post(start_task))
        .route("/tasks/{id}/checklist", get(my_checklist).post(add_checklist_item))
        .route("/checklist/{id}", patch(update_checklist_item).delete(delete_checklist_item))
        .route("/tasks/{id}/issues", post(report_task_issue))
        .route("/tasks/{id}/reports", post(create_task_report))
        .route("/tasks/{id}/submit-completion", post(submit_task))
        // UC-12 (T-305): QLSK theo dõi & xác nhận
        .route("/events/{id}/progress", get(event_progress))
        .route("/tasks/{id}/review", post(review_task))
        .route("/tasks/{id}/reminders", post(remind_task))
        .route("/tasks/{id}/due-date", put(change_task_due))
        .route("/tasks/{id}/reassign", post(reassign_task))
        // GĐ6 (góp ý GVHD 16/11/2026)
        .route("/templates", get(list_templates))
        .route("/catalogs", get(list_catalogs).post(create_catalog))
        .route("/catalogs/{id}", put(update_catalog).delete(delete_catalog))
        .route("/packages", get(list_packages).post(create_package))
        .route("/packages/{id}", get(get_package).put(update_package))
        .route("/requests/{id}/package", put(apply_package))
        .route("/requests/{id}/package/accept", post(accept_package))
        .route("/requests/{id}/approve", post(approve_request))
        .route("/requests/{id}/return", post(return_request))
        .route("/requests/{id}/reject", post(reject_request))
        .route("/schedule", get(schedule))
        .route("/events/{id}/milestones", get(list_milestones).post(create_milestone))
        .route("/events/{id}/milestones/defaults", post(default_milestones))
        .route("/milestones/{id}", patch(update_milestone).delete(delete_milestone))
        .route("/events/{id}/change-requests", get(list_change_requests).post(create_change_request))
        .route("/change-requests/{id}/messages", get(change_messages).post(add_change_message))
        .route("/change-requests/{id}/decision", post(decide_change_request))
        .route("/tasks/{id}/comments", get(task_comments).post(add_task_comment))
        .route("/tasks/{id}/notes", get(list_task_notes).post(add_task_note))
        .route("/task-notes/{id}/resolve", post(resolve_task_note))
        .route("/events/{id}/budget", get(budget_view).put(set_budgets))
        .route("/tasks/{id}/costs", get(task_costs).post(record_task_cost))
        .route("/events/{id}/issues", get(list_issues).post(create_issue))
        .route("/issues/{id}", get(issue_detail).patch(update_issue))
        .route("/issues/{id}/resolutions", post(add_issue_resolution))
        .route("/task-notes/{id}/promote", post(promote_task_note))
        .route("/events/{id}/cost-estimate", get(cost_estimate))
        .route("/events/{id}/cost-estimate/generate", post(generate_estimate))
        .route("/events/{id}/cost-estimate/items", post(add_estimate_item))
        .route("/cost-estimate-items/{id}", patch(update_estimate_item))
        .route("/change-requests/{id}/cost-item", post(extra_from_change))
        .route("/costs/{id}", put(resubmit_cost))
        .route("/costs/{id}/review", post(review_cost))
        .route("/costs/{id}/item", patch(assign_cost_item))
        .route("/events/{id}/payments", get(payment_view))
        .route("/events/{id}/payment-plan", put(set_payment_plan))
        .route("/installments/{id}/payments", post(record_payment))
        .route("/installments/{id}/notes", post(add_installment_note))
        .route("/installments/{id}/customer-proof", post(customer_proof))
        .route("/payments/pending", get(pending_payments))
        .route("/payments/{id}/confirm", post(confirm_payment))
        .route("/payments/{id}/reject", post(reject_payment))
        .route("/events/{id}/updates", get(list_event_updates).post(post_event_update))
        .route("/events/{id}/tracking", get(event_tracking))
        .route("/events/{id}/closure-check", get(closure_check))
        // Đóng sự kiện = quản lý chung duyệt báo cáo tổng kết
        .route("/events/{id}/report", get(event_report).put(save_event_report))
        .route("/events/{id}/report/submit", post(submit_event_report))
        .route("/events/{id}/report/review", post(review_event_report))
        .route("/events/{id}/customer-report", get(customer_report))
        .route("/events/{id}/task-estimates", get(event_estimates))
        .route("/tasks/{id}/estimates", get(task_estimates).post(propose_estimate))
        .route("/task-estimates/{id}/review", post(review_estimate))
        .route("/tasks/{id}/output", get(task_output).put(share_task))
        .route_layer(middleware::from_fn_with_state(state.clone(), authenticate))
        .with_state(state);
    Router::new().merge(public).merge(protected)
}

include!("http/quotations.inc");
include!("http/health.inc");
include!("http/tasks.inc");
include!("http/task_execution.inc");
include!("http/task_tracking.inc");
include!("http/plans.inc");
include!("http/packages.inc");
include!("http/catalogs.inc");
include!("http/authentication.inc");
include!("http/events.inc");
include!("http/reporting.inc");
include!("http/requests.inc");
include!("http/internal.inc");
include!("http/bulk.inc");
include!("http/operations.inc");
include!("http/issues.inc");
include!("http/costs.inc");
include!("http/payments.inc");
include!("http/closure.inc");
include!("http/task_comments.inc");
include!("http/event_reports.inc");

fn map_error(e: EventError) -> ApiError {
    let details = match &e {
        EventError::Validation(message) | EventError::Locked(message) => Some(message.clone()),
        _ => None,
    };
    let mut error = match e {
        EventError::Validation(_) => ApiError {
            code: "VALIDATION_ERROR",
            message: "Dữ liệu không hợp lệ",
            status: StatusCode::UNPROCESSABLE_ENTITY,
            details: None,
        },
        EventError::NotFound => ApiError {
            code: "NOT_FOUND",
            message: "Không tìm thấy dữ liệu",
            status: StatusCode::NOT_FOUND,
            details: None,
        },
        // UC-02 6a: hai nhân viên cùng tiếp nhận – người sau nhận thông báo rõ ràng
        EventError::AlreadyReceived => ApiError {
            code: "ALREADY_RECEIVED",
            message: "Yêu cầu đã được nhân viên khác tiếp nhận",
            status: StatusCode::CONFLICT,
            details: None,
        },
        EventError::QuotationExpired => ApiError {
            code: "QUOTATION_EXPIRED",
            message: "Báo giá đã hết hiệu lực",
            status: StatusCode::CONFLICT,
            details: None,
        },
        EventError::QuotationNotPending => ApiError {
            code: "QUOTATION_NOT_PENDING",
            message: "Báo giá không còn hiệu lực để phản hồi",
            status: StatusCode::CONFLICT,
            details: None,
        },
        EventError::RequestHeld => ApiError {
            code: "REQUEST_HELD",
            message: "Hồ sơ đang được nhân viên khác xác minh",
            status: StatusCode::CONFLICT,
            details: None,
        },
        EventError::Conflict => ApiError {
            code: "CONFLICT",
            message: "Dữ liệu vừa thay đổi, vui lòng tải lại trang",
            status: StatusCode::CONFLICT,
            details: None,
        },
        EventError::Forbidden => ApiError {
            code: "FORBIDDEN",
            message: "Bạn không có quyền thực hiện thao tác này",
            status: StatusCode::FORBIDDEN,
            details: None,
        },
        EventError::Unauthorized => ApiError {
            code: "UNAUTHORIZED",
            message: "Vui lòng đăng nhập",
            status: StatusCode::UNAUTHORIZED,
            details: None,
        },
        EventError::FileServiceUnavailable => ApiError {
            code: "FILE_SERVICE_UNAVAILABLE",
            message: "Chưa kiểm tra được tài liệu minh chứng, vui lòng thử lại sau",
            status: StatusCode::SERVICE_UNAVAILABLE,
            details: None,
        },
        EventError::AiUnavailable => ApiError {
            code: "AI_UNAVAILABLE",
            message: "Chưa gọi được trợ lý AI, vui lòng dùng gợi ý thường hoặc thử lại sau",
            status: StatusCode::SERVICE_UNAVAILABLE,
            details: None,
        },
        EventError::DirectoryUnavailable => ApiError {
            code: "DIRECTORY_UNAVAILABLE",
            message: "Không tra được danh bạ nhân sự, vui lòng thử lại sau",
            status: StatusCode::SERVICE_UNAVAILABLE,
            details: None,
        },
        EventError::Locked(_) => ApiError {
            code: "LOCKED",
            message: "Không thực hiện được ở trạng thái hiện tại",
            status: StatusCode::CONFLICT,
            details: None,
        },
        EventError::Internal => ApiError {
            code: "INTERNAL_ERROR",
            message: "Lỗi hệ thống sự kiện, vui lòng thử lại sau",
            status: StatusCode::INTERNAL_SERVER_ERROR,
            details: None,
        },
    };
    error.details = details;
    error
}
/// T-304 (Tester code-d8 15/11): 422 "…còn thiếu: A; B" kèm mảng `missing: ["A", "B"]` để giao diện liệt kê
fn missing_items(details: Option<&str>) -> Option<Vec<String>> {
    let details = details?;
    const MARKERS: [&str; 2] = ["Còn thiếu: ", "còn thiếu: "];
    let (index, marker) = MARKERS.iter().find_map(|m| details.find(m).map(|i| (i, *m)))?;
    let rest = &details[index + marker.len()..];
    // Mọi thông điệp "…còn thiếu: A; B" nối bằng "; " (Tester T-309 MINOR 1); hậu tố "(và N mục khác)" của kế hoạch tách thành phần tử riêng
    let (rest, more) = match rest.rfind(" (và ") {
        Some(i) if rest.ends_with(" mục khác)") => (&rest[..i], Some(rest[i + 1..].to_owned())),
        _ => (rest, None),
    };
    let mut items: Vec<String> = rest.split("; ").map(str::trim).filter(|item| !item.is_empty()).map(str::to_owned).collect();
    items.extend(more);
    (!items.is_empty()).then_some(items)
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status = self.status;
        match missing_items(self.details.as_deref()) {
            Some(missing) => {
                let mut body = serde_json::to_value(&self).unwrap_or_default();
                body["missing"] = serde_json::json!(missing);
                (status, Json(body)).into_response()
            }
            None => (status, Json(self)).into_response(),
        }
    }
}

#[cfg(test)]
mod missing_tests {
    use super::missing_items;
    #[test]
    fn validation_details_listing_missing_items_become_an_array() {
        assert_eq!(missing_items(Some("Còn thiếu: Kết quả công việc; Ít nhất 1 tệp minh chứng")).unwrap(), vec!["Kết quả công việc", "Ít nhất 1 tệp minh chứng"]);
        assert_eq!(missing_items(Some("Kế hoạch còn thiếu: Giai đoạn")).unwrap(), vec!["Giai đoạn"]);
        assert_eq!(missing_items(Some("Kế hoạch còn thiếu: A; B (và 3 mục khác)")).unwrap(), vec!["A", "B", "(và 3 mục khác)"]);
        assert!(missing_items(Some("Tên công việc không hợp lệ")).is_none());
        assert!(missing_items(None).is_none());
    }
}
