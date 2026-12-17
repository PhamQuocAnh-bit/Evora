use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{EventStatus, PlannedResource, QuotationStatus, RequestStatus, TaskStatus};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct EventRequest {
    pub id: Uuid,
    pub customer_id: Option<Uuid>,
    pub requester_user_id: Option<Uuid>,
    pub received_by: Option<Uuid>,
    pub assigned_manager_id: Option<Uuid>,
    pub requester_name: String,
    pub requester_email: String,
    pub requester_phone: String,
    pub event_type: String,
    pub expected_start_time: Option<DateTime<Utc>>,
    pub expected_location: Option<String>,
    pub guest_count: Option<i32>,
    pub expected_budget: Option<i64>,
    pub special_requirements: Option<String>,
    pub source: String,
    pub status: RequestStatus,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    // ---- Hồ sơ sự kiện chi tiết (UC-03), mức ưu tiên (UC-04)
    pub priority: Option<String>,
    pub customer_company: Option<String>,
    pub customer_address: Option<String>,
    /// Thông tin khách hàng bổ sung: CMND/CCCD, ngày sinh, giới tính (male | female | other), nghề nghiệp
    #[serde(default)]
    pub customer_id_number: Option<String>,
    #[serde(default)]
    pub customer_birth_date: Option<chrono::NaiveDate>,
    #[serde(default)]
    pub customer_gender: Option<String>,
    #[serde(default)]
    pub customer_occupation: Option<String>,
    /// Thông tin sự kiện: tên sự kiện (không bắt buộc), thời gian kéo dài dự kiến (giờ)
    #[serde(default)]
    pub event_name: Option<String>,
    #[serde(default)]
    pub expected_duration_hours: Option<i32>,
    /// Gói sự kiện cố định CSKH đã áp dụng cho hồ sơ (nếu có)
    #[serde(default)]
    pub package_id: Option<Uuid>,
    /// Loại hình yêu cầu (full = trọn gói | partial = từng mảng), các phần cần hỗ trợ, mục con chi tiết theo từng phần
    #[serde(default)]
    pub request_scope: Option<String>,
    #[serde(default)]
    pub support_areas: Vec<String>,
    #[serde(default)]
    pub area_details: std::collections::BTreeMap<String, Vec<String>>,
    pub objective: Option<String>,
    pub concept: Option<String>,
    pub organization_format: Option<String>,
    pub audience: Option<String>,
    pub program_outline: Option<String>,
    pub service_groups: Vec<String>,
    pub setup_requirements: Option<String>,
    pub constraints_note: Option<String>,
    /// Lý do hủy / từ chối – khách hàng xem được
    pub status_reason: Option<String>,
    /// Người hủy / từ chối hồ sơ
    pub closed_by: Option<Uuid>,
}

/// UC-03: CSKH cập nhật / bổ sung Hồ sơ sự kiện (mọi trường tùy chọn; chỉ ghi trường được gửi lên)
#[derive(Clone, Debug, Default, Deserialize)]
pub struct DossierUpdate {
    pub requester_name: Option<String>,
    pub requester_phone: Option<String>,
    pub requester_email: Option<String>,
    pub customer_company: Option<String>,
    pub customer_address: Option<String>,
    #[serde(default)]
    pub customer_id_number: Option<String>,
    #[serde(default)]
    pub customer_birth_date: Option<chrono::NaiveDate>,
    #[serde(default)]
    pub customer_gender: Option<String>,
    #[serde(default)]
    pub customer_occupation: Option<String>,
    #[serde(default)]
    pub event_name: Option<String>,
    #[serde(default)]
    pub expected_duration_hours: Option<i32>,
    /// Hồ sơ mục 3 + 4: loại hình yêu cầu (full | partial), các phần cần hỗ trợ, mục con chi tiết theo từng phần
    #[serde(default)]
    pub request_scope: Option<String>,
    #[serde(default)]
    pub support_areas: Option<Vec<String>>,
    #[serde(default)]
    pub area_details: Option<std::collections::BTreeMap<String, Vec<String>>>,
    pub event_type: Option<String>,
    pub expected_start_time: Option<DateTime<Utc>>,
    pub expected_location: Option<String>,
    pub guest_count: Option<i32>,
    pub expected_budget: Option<i64>,
    pub objective: Option<String>,
    pub concept: Option<String>,
    pub organization_format: Option<String>,
    pub audience: Option<String>,
    pub program_outline: Option<String>,
    pub service_groups: Option<Vec<String>>,
    pub setup_requirements: Option<String>,
    pub special_requirements: Option<String>,
    pub constraints_note: Option<String>,
}

/// UC-03: Ghi nhận liên hệ với khách hàng
#[derive(Clone, Debug, Deserialize)]
pub struct ContactLogInput {
    pub contacted_at: DateTime<Utc>,
    /// phone | email | zalo | meeting | other
    pub channel: String,
    /// reached | unreachable
    pub result: String,
    pub note: Option<String>,
}

/// Quản lý trả hồ sơ về CSKH / từ chối: nội dung bắt buộc
#[derive(Clone, Debug, Default, Deserialize)]
pub struct ManagerDecision {
    pub note: Option<String>,
}

/// UC-03: CSKH chuyển hồ sơ – chọn Quản lý nhận hồ sơ (lập báo giá / duyệt gói)
#[derive(Clone, Debug, Deserialize)]
pub struct SubmitForEvaluation {
    pub manager_id: Uuid,
    pub note: Option<String>,
}

/// UC-04: Phiếu đánh giá (lưu nháp hoặc xác nhận)
#[derive(Clone, Debug, Default, Deserialize)]
pub struct EvaluationInput {
    /// low | medium | high
    pub priority: Option<String>,
    /// accept | need_customer | reject
    pub result: Option<String>,
    /// Phạm vi dịch vụ / hạng mục có thể đáp ứng
    pub scope_note: Option<String>,
    pub conditions: Option<String>,
    pub notes: Option<String>,
    pub risk_note: Option<String>,
    /// Thông tin cần khách hàng xác nhận / cập nhật (kết quả need_customer)
    pub customer_requests: Option<String>,
    pub estimated_cost: Option<i64>,
    #[serde(default)]
    pub draft: bool,
    /// Tương thích API cũ: feasible | need_more_info | not_feasible
    pub feasibility: Option<String>,
    pub conclusion: Option<String>,
    pub resource_note: Option<String>,
}

/// Thông báo cần gửi (qua outbox → Notification Service, T-310): cho 1 người hoặc cho mọi người có 1 quyền
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NewNotification {
    pub recipient_id: Option<Uuid>,
    pub recipient_permission: Option<&'static str>,
    pub title: String,
    pub body: Option<String>,
    pub link: Option<String>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct CreateRequest {
    pub customer_id: Option<Uuid>,
    pub requester_name: String,
    pub requester_email: String,
    pub requester_phone: String,
    pub event_type: String,
    pub expected_start_time: Option<DateTime<Utc>>,
    pub expected_location: Option<String>,
    pub guest_count: Option<i32>,
    pub expected_budget: Option<i64>,
    pub special_requirements: Option<String>,
    pub source: Option<String>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct RequestTransition {
    pub status: RequestStatus,
    pub note: Option<String>,
    pub assigned_manager_id: Option<Uuid>,
    pub customer_id: Option<Uuid>,
    /// Trạng thái hiện tại mà use case đã kiểm tra; repository chỉ cập nhật nếu DB vẫn đúng trạng thái này
    #[serde(skip)]
    pub expected: Option<RequestStatus>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct CreateConsultation {
    pub content: String,
    pub customer_feedback: Option<String>,
    pub next_action: Option<String>,
    pub next_follow_up_at: Option<DateTime<Utc>>,
    pub status_after: Option<RequestStatus>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Consultation {
    pub id: Uuid,
    pub event_request_id: Uuid,
    pub staff_id: Uuid,
    pub content: Option<String>,
    pub contacted_at: Option<DateTime<Utc>>,
    pub channel: Option<String>,
    pub result: Option<String>,
    pub customer_feedback: Option<String>,
    pub next_action: Option<String>,
    pub next_follow_up_at: Option<DateTime<Utc>>,
    pub status_after: Option<RequestStatus>,
    pub created_at: DateTime<Utc>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RequestEvaluation {
    pub id: Uuid,
    pub event_request_id: Uuid,
    pub evaluated_by: Uuid,
    pub feasibility: String,
    pub scope_note: Option<String>,
    pub resource_note: Option<String>,
    pub risk_note: Option<String>,
    pub estimated_cost: Option<i64>,
    pub conclusion: Option<String>,
    pub created_at: DateTime<Utc>,
    pub priority: Option<String>,
    pub result: Option<String>,
    pub conditions: Option<String>,
    pub notes: Option<String>,
    pub customer_requests: Option<String>,
    pub is_draft: bool,
    pub updated_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct CreateQuotation {
    pub valid_until: Option<chrono::NaiveDate>,
    pub payment_terms: Option<String>,
    pub note: Option<String>,
    /// UC-05: phương thức thanh toán, các giai đoạn / thời hạn thanh toán, điều kiện cung cấp, nội dung KH cần lưu ý
    #[serde(default)]
    pub payment_method: Option<String>,
    #[serde(default)]
    pub payment_schedule: Option<String>,
    #[serde(default)]
    pub service_conditions: Option<String>,
    #[serde(default)]
    pub customer_notes: Option<String>,
    pub discount_amount: Option<i64>,
    pub vat_rate: Option<i16>,
    pub items: Vec<CreateQuotationItem>,
    /// GĐ6: báo giá lập từ mẫu theo loại sự kiện (event_templates.code)
    #[serde(default)]
    pub template_code: Option<String>,
    /// Chi phí tổng hợp (phí quản lý, dự phòng…): số tiền hoặc % trên tổng các nhóm – chịu VAT
    #[serde(default)]
    pub extra_charges: Vec<QuoteCharge>,
    /// Các khoản điều chỉnh khác (+/−), cộng sau VAT
    #[serde(default)]
    pub adjustments: Vec<QuoteAdjustment>,
    #[serde(default)]
    pub included_costs: Option<String>,
    #[serde(default)]
    pub excluded_costs: Option<String>,
}
/// Chi phí tổng hợp: `mode` = "amount" (value = số tiền) | "percent" (value = % trên tổng các nhóm, 0–100).
/// `amount` do máy chủ tính, giá trị client gửi bị bỏ qua.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct QuoteCharge {
    pub name: String,
    pub mode: String,
    pub value: i64,
    #[serde(default)]
    pub amount: i64,
}
/// Khoản điều chỉnh khác: số tiền có dấu (âm = giảm trừ)
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct QuoteAdjustment {
    pub name: String,
    pub amount: i64,
}
fn one() -> i32 {
    1
}
#[derive(Clone, Debug, Deserialize)]
pub struct CreateQuotationItem {
    pub item_name: String,
    pub description: Option<String>,
    pub quantity: i32,
    pub unit_price: i64,
    pub note: Option<String>,
    pub unit: Option<String>,
    /// GĐ6: nhóm hạng mục, số ngày (thành tiền = SL × số ngày × đơn giá), đơn giá vốn NỘI BỘ, chi tiết setup / nhân sự / vật tư
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default = "one")]
    pub days: i32,
    #[serde(default)]
    pub unit_cost: i64,
    #[serde(default)]
    pub details: Vec<super::ItemDetail>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct QuotationItem {
    pub id: Uuid,
    pub quotation_id: Uuid,
    pub item_name: String,
    pub description: Option<String>,
    pub quantity: i32,
    pub unit_price: i64,
    pub total_price: i64,
    pub note: Option<String>,
    pub unit: Option<String>,
    pub category: Option<String>,
    pub days: i32,
    /// Giá vốn NỘI BỘ – None (không gửi) khi khách hàng xem
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit_cost: Option<i64>,
    #[serde(default)]
    pub details: Vec<super::ItemDetail>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Quotation {
    pub id: Uuid,
    pub event_request_id: Uuid,
    pub customer_id: Option<Uuid>,
    pub created_by: Uuid,
    pub quotation_code: String,
    pub version: i32,
    pub total_amount: i64,
    pub discount_amount: i64,
    pub vat_rate: i16,
    pub valid_until: Option<chrono::NaiveDate>,
    pub payment_terms: Option<String>,
    pub note: Option<String>,
    pub status: QuotationStatus,
    pub items: Vec<QuotationItem>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub payment_method: Option<String>,
    pub payment_schedule: Option<String>,
    pub service_conditions: Option<String>,
    pub customer_notes: Option<String>,
    pub sent_at: Option<DateTime<Utc>>,
    pub responded_at: Option<DateTime<Utc>>,
    /// Yêu cầu điều chỉnh của khách theo từng hạng mục (UC-06 11a)
    pub revision_requests: Vec<RevisionRequest>,
    /// Lời nhắn / lý do từ chối của khách ở lần phản hồi gần nhất
    pub response_message: Option<String>,
    pub template_code: Option<String>,
    #[serde(default)]
    pub extra_charges: Vec<QuoteCharge>,
    #[serde(default)]
    pub charges_total: i64,
    #[serde(default)]
    pub adjustments: Vec<QuoteAdjustment>,
    #[serde(default)]
    pub adjustments_total: i64,
    pub included_costs: Option<String>,
    pub excluded_costs: Option<String>,
    /// Tổng giá vốn NỘI BỘ – None (không gửi) khi khách hàng xem
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cost_total: Option<i64>,
}

impl Quotation {
    /// Bản khách hàng: không có giá vốn; dòng chi tiết cách làm chỉ hiện khi được đánh dấu cho khách xem
    pub fn hide_costs(mut self) -> Self {
        self.cost_total = None;
        for item in &mut self.items {
            item.unit_cost = None;
            item.details.retain(|d| d.customer_visible);
        }
        self
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RevisionRequest {
    pub id: Uuid,
    pub quotation_item_id: Option<Uuid>,
    pub item_name: String,
    pub request: String,
    pub created_at: DateTime<Utc>,
}

/// Khách chọn hạng mục muốn điều chỉnh và nội dung điều chỉnh
#[derive(Clone, Debug, Deserialize)]
pub struct RevisionItemInput {
    pub quotation_item_id: Option<Uuid>,
    pub request: String,
}
#[derive(Clone, Debug, Deserialize)]
pub struct QuotationResponseInput {
    pub response_type: String,
    pub message: Option<String>,
    /// Bắt buộc khi yêu cầu điều chỉnh: các hạng mục và nội dung điều chỉnh
    #[serde(default)]
    pub revisions: Vec<RevisionItemInput>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct QuotationResponse {
    pub id: Uuid,
    pub quotation_id: Uuid,
    pub customer_id: Option<Uuid>,
    pub response_type: String,
    pub message: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct CreateEvent {
    pub name: String,
    pub event_manager_id: Option<Uuid>,
    pub start_time: Option<DateTime<Utc>>,
    pub end_time: Option<DateTime<Utc>>,
    pub location: Option<String>,
    pub guest_count: Option<i32>,
    pub budget: Option<i64>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct UpdateEvent {
    pub name: Option<String>,
    pub start_time: Option<DateTime<Utc>>,
    pub end_time: Option<DateTime<Utc>>,
    pub location: Option<String>,
    pub guest_count: Option<i32>,
    pub budget: Option<i64>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Event {
    pub id: Uuid,
    pub customer_id: Option<Uuid>,
    pub customer_user_id: Option<Uuid>,
    pub event_request_id: Uuid,
    pub quotation_id: Uuid,
    pub event_manager_id: Uuid,
    pub event_code: String,
    pub name: String,
    pub event_type: String,
    pub start_time: Option<DateTime<Utc>>,
    pub end_time: Option<DateTime<Utc>>,
    pub location: Option<String>,
    pub guest_count: Option<i32>,
    pub budget: Option<i64>,
    pub status: EventStatus,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// Lý do hủy / tạm dừng sự kiện (khách hàng xem được)
    pub status_reason: Option<String>,
    /// Người hủy / tạm dừng sự kiện
    pub closed_by: Option<Uuid>,
    /// UC-10: thời điểm / người "Hoàn tất phân công" – `assigned` + None = Chờ phân công, có giá trị = Đã phân công
    #[serde(default)]
    pub staffing_completed_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub staffing_completed_by: Option<Uuid>,
    /// Thành viên dự án (chỉ có khi đọc danh sách sự kiện; khách hàng luôn nhận rỗng)
    #[serde(default)]
    pub member_ids: Vec<Uuid>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct CreateTask {
    pub title: String,
    pub description: Option<String>,
    pub phase: String,
    pub priority: String,
    pub due_date: Option<DateTime<Utc>>,
    pub is_customer_visible: Option<bool>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct AssignTask {
    pub user_id: Uuid,
    pub note: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct EventTask {
    pub id: Uuid,
    pub event_id: Uuid,
    pub title: String,
    pub description: Option<String>,
    pub phase: String,
    pub priority: String,
    pub due_date: Option<DateTime<Utc>>,
    pub progress_percent: i16,
    pub status: TaskStatus,
    pub is_customer_visible: bool,
    /// Kết quả quản lý đã công bố cho khách (None = chưa công bố)
    #[serde(default)]
    pub customer_output: Option<String>,
    #[serde(default)]
    pub assignee_ids: Vec<Uuid>,
    pub created_by: Uuid,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// UC-08: giai đoạn của kế hoạch, thời gian bắt đầu dự kiến, nguồn lực dự kiến
    #[serde(default)]
    pub phase_id: Option<Uuid>,
    /// Tên + thứ tự giai đoạn (06/12/2026: tab "Tiến độ công việc" nhóm theo giai đoạn = mục báo giá)
    #[serde(default)]
    pub phase_name: Option<String>,
    #[serde(default)]
    pub phase_order: Option<i32>,
    /// Việc con (checklist của người được giao): tổng / đã xong – chỉ số đếm, không lộ nội dung
    #[serde(default)]
    pub checklist_total: i64,
    /// Số góp ý trao đổi với khách hàng
    #[serde(default)]
    pub comment_count: i64,
    #[serde(default)]
    pub checklist_done: i64,
    #[serde(default)]
    pub planned_start_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub planned_resources: Vec<PlannedResource>,
    /// Thời lượng ước tính (giờ), kết quả cần bàn giao, ghi chú kế hoạch, công việc tiền nhiệm
    #[serde(default)]
    pub estimated_hours: Option<i32>,
    #[serde(default)]
    pub deliverable: Option<String>,
    #[serde(default)]
    pub plan_note: Option<String>,
    #[serde(default)]
    pub predecessor_ids: Vec<Uuid>,
    /// Người chịu trách nhiệm chính (một trong `assignee_ids`); còn lại là người phối hợp
    #[serde(default)]
    pub lead_id: Option<Uuid>,
    /// Hạng mục báo giá mà công việc thực hiện (None = việc nội bộ)
    #[serde(default)]
    pub quotation_item_id: Option<Uuid>,
    /// Phải có tệp minh chứng mới gửi / xác nhận hoàn thành được (QLSK chọn khi lập kế hoạch)
    #[serde(default = "super::evidence_by_default")]
    pub requires_evidence: bool,
    /// UC-12 7b (T-305): quá hạn, chưa done / chưa chờ xác nhận – tính khi đọc
    #[serde(default)]
    pub is_overdue: bool,
    /// Trạng thái hiển thị: "overdue" khi trễ hạn, ngược lại = status (FE hiện nhãn "Trễ hạn")
    #[serde(default)]
    pub display_status: String,
}
impl EventTask {
    /// Bản khách hàng xem: chỉ kết quả – bỏ mô tả cách làm, người thực hiện, ghi chú kế hoạch, nguồn lực, ước tính giờ, phụ thuộc và số việc con (thông tin nội bộ)
    pub fn customer_view(mut self) -> Self {
        self.plan_note = None;
        self.description = None;
        self.deliverable = None;
        self.assignee_ids = Vec::new();
        self.lead_id = None;
        self.planned_resources = Vec::new();
        self.estimated_hours = None;
        self.predecessor_ids = Vec::new();
        (self.checklist_total, self.checklist_done) = (0, 0);
        self
    }
}
#[derive(Clone, Debug, Deserialize)]
pub struct RecordCost {
    pub cost_name: String,
    pub cost_type: String,
    pub amount: i64,
    pub note: Option<String>,
    /// T-401 (PM Q-T401-2): actual / extra bắt buộc công việc + đủ thông tin như `POST /tasks/{id}/costs`
    #[serde(default)]
    pub task_id: Option<Uuid>,
    #[serde(flatten)]
    pub detail: super::CostDetail,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct EventCost {
    pub id: Uuid,
    pub event_id: Uuid,
    pub recorded_by: Uuid,
    pub cost_name: String,
    pub cost_type: String,
    pub amount: i64,
    pub note: Option<String>,
    pub created_at: DateTime<Utc>,
    /// GĐ6: chi phí thực tế gắn gói công việc
    #[serde(default)]
    pub task_id: Option<Uuid>,
    /// T-401 / UC-13: hạng mục dự toán, ngày chi, phương thức thanh toán, người nhận, minh chứng, duyệt
    #[serde(default)]
    pub cost_estimate_item_id: Option<Uuid>,
    #[serde(default)]
    pub paid_at: Option<chrono::NaiveDate>,
    #[serde(default)]
    pub payment_method: Option<String>,
    #[serde(default)]
    pub payee: Option<String>,
    #[serde(default)]
    pub evidence_report_id: Option<Uuid>,
    #[serde(default)]
    pub evidence_file_id: Option<Uuid>,
    /// pending (nhân viên ghi, chờ QLSK duyệt) · approved (tính vào thực chi) · rejected (kèm lý do)
    #[serde(default = "approved")]
    pub status: String,
    #[serde(default)]
    pub reviewed_by: Option<Uuid>,
    #[serde(default)]
    pub reviewed_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub reject_reason: Option<String>,
}
fn approved() -> String {
    "approved".into()
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct EventSummary {
    pub event_id: Uuid,
    pub task_total: i64,
    pub task_done: i64,
    pub task_in_progress: i64,
    pub task_overdue: i64,
    pub task_issue: i64,
    pub estimated_cost: i64,
    pub actual_cost: i64,
    pub extra_cost: i64,
    pub revenue: i64,
    pub profit: i64,
}
#[derive(Clone, Debug, Deserialize)]
pub struct CreateEventReview {
    pub rating: i16,
    pub comment: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct EventReview {
    pub id: Uuid,
    pub event_id: Uuid,
    pub customer_user_id: Uuid,
    pub rating: i16,
    pub comment: Option<String>,
    pub created_at: DateTime<Utc>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct EventTransition {
    pub status: EventStatus,
    pub note: Option<String>,
    #[serde(skip)]
    pub expected: Option<EventStatus>,
}

/// Một lần đổi trạng thái của yêu cầu hoặc sự kiện
#[derive(Clone, Debug, Serialize)]
pub struct StatusHistory {
    pub id: Uuid,
    pub old_status: Option<String>,
    pub new_status: String,
    pub actor_id: Option<Uuid>,
    pub note: Option<String>,
    pub created_at: DateTime<Utc>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct AddMember {
    pub user_id: Uuid,
    pub role_in_event: Option<String>,
    /// Vai trò trong Team dự án (VD: Trưởng nhóm hậu cần) – hiện trong kế hoạch
    #[serde(default)]
    pub project_role: Option<String>,
}

/// Tìm kiếm danh sách yêu cầu: mọi điều kiện lọc, sắp xếp và phân trang chạy trong database
#[derive(Clone, Debug, Default, Deserialize)]
pub struct RequestSearch {
    /// Tìm theo tên, email, SĐT người gửi hoặc loại sự kiện
    pub q: Option<String>,
    /// Danh sách trạng thái, phân tách bằng dấu phẩy (vd. `new,received`)
    pub status: Option<String>,
    /// Giai đoạn trong vòng đời (xem `LIFECYCLE_STAGES`); `all` = mọi giai đoạn. Có tham số này thì kết quả kèm `stages`
    pub stage: Option<String>,
    /// `newest` (mặc định) | `oldest` | `event_date` | `budget_desc` | `budget_asc` | `amount_desc` | `amount_asc`
    pub sort: Option<String>,
    /// Khoảng thời gian gửi yêu cầu
    pub from: Option<DateTime<Utc>>,
    pub to: Option<DateTime<Utc>>,
    /// Khoảng số tiền: báo giá gần nhất đã gửi khách, chưa có thì ngân sách dự kiến
    pub min_amount: Option<i64>,
    pub max_amount: Option<i64>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
pub struct RequestListItem {
    #[serde(flatten)]
    pub request: EventRequest,
    /// Tổng tiền báo giá gần nhất (không tính bản nháp)
    pub quoted_amount: Option<i64>,
    /// Giai đoạn hiện tại trong vòng đời, một trong `LIFECYCLE_STAGES`
    pub stage: String,
    /// Sự kiện đã tạo từ hồ sơ (chưa tạo = null)
    pub event: Option<LifecycleEvent>,
}

/// Vòng đời một sự kiện từ lúc khách gửi yêu cầu tới khi kết thúc – bộ lọc của danh sách "Sự kiện"
pub const LIFECYCLE_STAGES: [&str; 7] = ["requested", "contacting", "quoting", "approving", "running", "completed", "closed"];

/// Phần thông tin sự kiện cần cho một dòng của danh sách
#[derive(Clone, Debug, Serialize)]
pub struct LifecycleEvent {
    pub id: Uuid,
    pub event_code: String,
    pub name: String,
    pub status: String,
    pub staffing_completed_at: Option<DateTime<Utc>>,
    pub event_manager_id: Uuid,
    pub start_time: Option<DateTime<Utc>>,
    pub location: Option<String>,
    pub guest_count: Option<i32>,
    /// Trung bình tiến độ các công việc (%)
    pub progress: i32,
}

/// Phạm vi danh sách hồ sơ người xem được
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RequestScope {
    /// Quản lý / Admin (giám sát): mọi hồ sơ
    All,
    /// Khách hàng: hồ sơ của chính mình
    Customer(Uuid),
    /// CSKH / Sales / QLSK: hồ sơ "Chờ tiếp nhận" + hồ sơ mình tiếp nhận / được giao / sự kiện mình phụ trách
    Handler(Uuid),
}

#[derive(Clone, Debug, Serialize)]
pub struct RequestPage {
    pub items: Vec<RequestListItem>,
    /// Tổng số yêu cầu khớp bộ lọc
    pub total: i64,
    /// Số hồ sơ theo từng giai đoạn (cùng từ khóa / ngày / số tiền, bỏ qua giai đoạn đang chọn); chỉ có khi lọc theo `stage`
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stages: Option<std::collections::BTreeMap<String, i64>>,
}

/// Giữ xác minh hồ sơ "Chờ tiếp nhận" (như giữ ghế khi đặt vé): một nhân viên giữ trong thời hạn ngắn
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Hold {
    pub request_id: Uuid,
    pub user_id: Uuid,
    pub until: DateTime<Utc>,
    /// Số lần đã gia hạn
    pub extensions: u32,
}

/// Trạng thái giữ trả cho giao diện
#[derive(Clone, Debug, Serialize)]
pub struct HoldStatus {
    pub hold: Option<Hold>,
    /// Người gọi đang giữ hồ sơ này
    pub mine: bool,
    pub hold_seconds: u64,
    pub max_extensions: u32,
}

/// Kết quả thao tác giữ
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HoldOutcome {
    Held(Hold),
    HeldByOther(Hold),
    /// Đã gia hạn hết số lần cho phép
    MaxExtended(Hold),
    NotHeld,
}

/// Tin cập nhật tức thì gửi tới các màn hình đang mở (SSE)
#[derive(Clone, Debug, Serialize)]
pub struct LiveMessage {
    /// request | hold
    pub kind: &'static str,
    pub id: Uuid,
    pub status: Option<String>,
    pub held_by: Option<Uuid>,
    pub held_until: Option<DateTime<Utc>>,
}
