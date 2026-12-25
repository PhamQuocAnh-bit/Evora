use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum EventError {
    #[error("invalid input: {0}")]
    Validation(String),
    #[error("resource was not found")]
    NotFound,
    #[error("operation conflicts with current state")]
    Conflict,
    /// UC-02 6a: yêu cầu đã được nhân viên khác tiếp nhận
    #[error("request has already been received by another staff member")]
    AlreadyReceived,
    /// Hồ sơ đang được nhân viên khác giữ để xác minh
    #[error("request is being verified by another staff member")]
    RequestHeld,
    /// UC-06 7a: báo giá đã quá thời hạn hiệu lực
    #[error("quotation has expired")]
    QuotationExpired,
    /// UC-06 7b: báo giá không còn ở trạng thái chờ xác nhận
    #[error("quotation is no longer awaiting a response")]
    QuotationNotPending,
    #[error("operation is forbidden")]
    Forbidden,
    #[error("authentication is required")]
    Unauthorized,
    /// T-706: không tra được danh bạ nhân sự ở Identity (Identity tắt / lỗi) – vẫn từ chối thao tác (fail-closed)
    #[error("staff directory is unavailable")]
    DirectoryUnavailable,
    /// T-304: không hỏi được File Service khi kiểm minh chứng – từ chối gửi xác nhận (fail-closed)
    #[error("file service is unavailable")]
    FileServiceUnavailable,
    /// EV-S12: chưa cấu hình hoặc không gọi được AI gợi ý kế hoạch – báo rõ, người dùng làm tiếp theo gợi ý luật
    #[error("ai planning assistant is unavailable")]
    AiUnavailable,
    #[error("event service internal error")]
    Internal,
    /// T-308 / T-403: thao tác bị khóa theo trạng thái nghiệp vụ (công việc đã hoàn thành, sự kiện đã kết thúc…) – 409 kèm lý do
    #[error("locked: {0}")]
    Locked(String),
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RequestStatus {
    New,
    Received,
    Consulting,
    Qualified,
    /// Chờ đánh giá (CSKH đã chuyển hồ sơ đủ thông tin cho Quản lý)
    AssignedToManager,
    /// Đang đánh giá (Quản lý đã lưu nháp phiếu đánh giá)
    Evaluating,
    /// Chờ khách hàng xác nhận/cập nhật (kết quả đánh giá)
    AwaitingCustomerUpdate,
    /// Chờ lập báo giá (đánh giá "Đồng ý tiếp nhận")
    AwaitingQuotation,
    Quoted,
    AwaitingCustomer,
    /// Khách đồng ý (báo giá / gói) – chờ Quản lý duyệt hồ sơ
    Accepted,
    /// Quản lý đã duyệt hồ sơ – sẵn sàng tạo sự kiện (bước 6)
    Approved,
    EventCreated,
    RevisionRequested,
    Rejected,
    /// Khách hàng từ chối báo giá
    QuotationRejected,
    /// Đã hủy
    Closed,
}

impl RequestStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::New => "new",
            Self::Received => "received",
            Self::Consulting => "consulting",
            Self::Qualified => "qualified",
            Self::AssignedToManager => "assigned_to_manager",
            Self::Evaluating => "evaluating",
            Self::AwaitingCustomerUpdate => "awaiting_customer_update",
            Self::AwaitingQuotation => "awaiting_quotation",
            Self::Quoted => "quoted",
            Self::AwaitingCustomer => "awaiting_customer",
            Self::Accepted => "accepted",
            Self::Approved => "approved",
            Self::EventCreated => "event_created",
            Self::RevisionRequested => "revision_requested",
            Self::Rejected => "rejected",
            Self::QuotationRejected => "quotation_rejected",
            Self::Closed => "closed",
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum QuotationStatus {
    Draft,
    Sent,
    Accepted,
    RevisionRequested,
    Rejected,
    Expired,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EventStatus {
    New,
    Planning,
    Assigned,
    InProgress,
    /// Quản lý tạm dừng sự kiện đang triển khai (sự cố, khách đề nghị…); tiếp tục thì về Đang thực hiện
    Paused,
    Completed,
    Cancelled,
}
impl EventStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::New => "new",
            Self::Planning => "planning",
            Self::Assigned => "assigned",
            Self::InProgress => "in_progress",
            Self::Paused => "paused",
            Self::Completed => "completed",
            Self::Cancelled => "cancelled",
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TaskStatus {
    Todo,
    Assigned,
    InProgress,
    /// UC-11 bước 12: "Chờ xác nhận hoàn thành" – chờ QLSK xác nhận (UC-12)
    PendingReview,
    Issue,
    Done,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Principal {
    pub user_id: Uuid,
    pub email: String,
    pub roles: Vec<String>,
    pub authorities: Vec<String>,
}
/// Mã quyền Event Service kiểm tra. Admin gán quyền cho từng chức danh ở Identity Service;
/// access token mang danh sách quyền (`perms`) của người dùng.
pub mod perm {
    pub const REQUEST_VIEW_ALL: &str = "request.view_all";
    pub const REQUEST_CREATE: &str = "request.create";
    pub const REQUEST_PROCESS: &str = "request.process";
    pub const REQUEST_EVALUATE: &str = "request.evaluate";
    pub const QUOTATION_MANAGE: &str = "quotation.manage";
    pub const QUOTATION_RESPOND: &str = "quotation.respond";
    pub const EVENT_CREATE: &str = "event.create";
    pub const EVENT_MANAGE: &str = "event.manage";
    pub const EVENT_SUPERVISE: &str = "event.supervise";
    pub const EVENT_REVIEW: &str = "event.review";
    pub const TASK_UPDATE: &str = "task.update";
    /// T-402 / UC-14: Kế toán xác nhận / từ chối thanh toán của khách
    pub const PAYMENT_CONFIRM: &str = "payment.confirm";
    /// Admin quản lý danh mục loại sự kiện, dịch vụ, trạng thái
    pub const CATALOG_MANAGE: &str = "catalog.manage";
}

impl Principal {
    /// Chỉ dùng để xác định phạm vi dữ liệu (dữ liệu của chính khách hàng), không dùng để cấp quyền
    pub fn has_role(&self, role: &str) -> bool {
        self.roles.iter().any(|value| value == role)
    }
    pub fn has_permission(&self, code: &str) -> bool {
        self.authorities.iter().any(|value| value == code)
    }
    pub fn ensure_permission(&self, code: &str) -> Result<(), EventError> {
        if self.has_permission(code) { Ok(()) } else { Err(EventError::Forbidden) }
    }
    pub fn ensure_any_permission(&self, codes: &[&str]) -> Result<(), EventError> {
        if codes.iter().any(|code| self.has_permission(code)) { Ok(()) } else { Err(EventError::Forbidden) }
    }
    /// Giám sát mọi sự kiện/yêu cầu, không bị giới hạn "chỉ việc mình phụ trách"
    pub fn is_supervisor(&self) -> bool {
        self.has_permission(perm::EVENT_SUPERVISE)
    }
    /// GĐ6: nhân sự nội bộ (không phải khách hàng) – dùng cùng điều kiện thành viên sự kiện
    pub fn has_any_staff_permission(&self) -> bool {
        [perm::TASK_UPDATE, perm::EVENT_MANAGE, perm::EVENT_SUPERVISE, perm::REQUEST_VIEW_ALL].iter().any(|code| self.has_permission(code))
    }
}

/// Số tiền kiểu Việt Nam: 124.800.000 ₫ (MINOR-PM-5 – thông báo / lỗi không in số thô)
pub fn vnd(amount: i64) -> String {
    let digits = amount.unsigned_abs().to_string();
    let mut out = String::new();
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push('.');
        }
        out.push(ch);
    }
    format!("{}{out} ₫", if amount < 0 { "-" } else { "" })
}

mod models;
pub use models::*;
mod quotation_expiry;
pub use quotation_expiry::*;
mod plans;
pub use plans::*;
mod plan_suggestions;
mod work_breakdown;
pub use plan_suggestions::*;
mod packages;
pub use packages::*;
mod catalogs;
pub use catalogs::*;
mod reports;
pub use reports::*;
mod file_access;
pub use file_access::*;
mod outbox;
pub use outbox::*;
mod task_execution;
pub use task_execution::*;
mod task_tracking;
pub use task_tracking::*;
mod operations;
pub use operations::*;
mod issues;
pub use issues::*;
mod costs;
pub use costs::*;
mod payments;
pub use payments::*;
mod closure;
pub use closure::*;
mod event_reports;
pub use event_reports::*;
mod task_comments;
pub use task_comments::*;
mod schedule;
pub use schedule::*;
mod ai_plan;
pub use ai_plan::*;

/// Tên trường hiển thị trong thông báo lỗi (tiếng Việt); trường chưa có nhãn giữ nguyên tên kỹ thuật
pub fn field_label(field: &str) -> &str {
    match field {
        "title" => "Tiêu đề",
        "name" => "Tên",
        "content" => "Nội dung",
        "message" => "Lời nhắn",
        "note" => "Ghi chú",
        "cost_name" => "Tên chi phí",
        "item_name" => "Tên hạng mục",
        "event_type" => "Loại sự kiện",
        "requester_name" => "Tên người yêu cầu",
        "requester_phone" => "Số điện thoại người yêu cầu",
        "requester_email" => "Email người yêu cầu",
        "customer_address" => "Địa chỉ khách hàng",
        "customer_occupation" => "Nghề nghiệp",
        "event_name" => "Tên sự kiện",
        "customer_company" => "Tên công ty / tổ chức",
        "department" => "Phòng ban",
        "position" => "Chức vụ",
        "expected_location" => "Địa điểm dự kiến",
        "organization_format" => "Hình thức tổ chức",
        "full_name" => "Họ tên",
        "description" => "Mô tả",
        "location" => "Địa điểm",
        "reason" => "Lý do",
        "result" => "Kết quả",
        other => other,
    }
}

pub fn clean_required(value: &str, field: &str, max: usize) -> Result<String, EventError> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > max {
        return Err(EventError::Validation(format!(
            "{} phải từ 1 đến {max} ký tự", field_label(field)
        )));
    }
    Ok(value.to_owned())
}

pub fn valid_transition(from: &RequestStatus, to: &RequestStatus) -> bool {
    use RequestStatus::*;
    matches!(
        (from, to),
        (New, Received)
            | (New, Consulting)
            | (Received, Consulting)
            // UC-03: Chuyển đánh giá (từ Đã tiếp nhận / Đang cập nhật / sau khi khách cập nhật)
            | (Received | Consulting | AwaitingCustomerUpdate, AssignedToManager)
            | (AwaitingCustomerUpdate, Consulting)
            // Luồng rút gọn (06/12/2026): CSKH chuyển hồ sơ ⇒ Quản lý lập báo giá ngay (không qua đánh giá);
            // Quản lý trả về CSKH hoặc từ chối khi chưa lập báo giá
            | (Received | Consulting | AwaitingCustomerUpdate, AwaitingQuotation)
            | (AwaitingQuotation, AwaitingCustomerUpdate | Rejected)
            // Khách đồng ý gói lúc tư vấn ⇒ "Chờ duyệt" ngay
            | (Consulting | AwaitingCustomerUpdate, Accepted)
            // Quản lý duyệt hồ sơ (→ tạo sự kiện) / trả về CSKH / từ chối
            | (Accepted, Approved | AwaitingCustomerUpdate | Rejected)
            // UC-04: lưu nháp đánh giá, kết quả đánh giá
            | (AssignedToManager, Evaluating)
            | (AssignedToManager | Evaluating, AwaitingQuotation | AwaitingCustomerUpdate | Rejected)
            // Luồng cũ (dữ liệu trước v2.0)
            | (Consulting, Qualified)
            | (Consulting, Rejected)
            | (Qualified, AssignedToManager)
            | (Qualified, Consulting)
            | (AssignedToManager, Quoted)
            | (AwaitingQuotation, Quoted)
            | (Quoted, AwaitingCustomer)
            | (AwaitingCustomer, Accepted)
            | (AwaitingCustomer, RevisionRequested)
            | (AwaitingCustomer, Rejected)
            | (RevisionRequested, Quoted)
            | (Rejected, Closed)
            // Khách hủy yêu cầu / CSKH đóng hồ sơ trước khi chuyển Quản lý
            | (New | Received | Consulting | AwaitingCustomerUpdate, Closed)
            | (Approved, EventCreated)
    )
}

/// Vòng đời sự kiện:
/// new (chờ lập kế hoạch) → planning (kế hoạch chờ duyệt) → assigned (đã duyệt, đã phân công) → in_progress ⇄ paused → completed.
/// Kế hoạch bị trả lại: planning → new. Hủy được ở mọi giai đoạn chưa kết thúc.
pub fn valid_event_transition(from: &EventStatus, to: &EventStatus) -> bool {
    use EventStatus::*;
    matches!(
        (from, to),
        (New, Planning)
            | (Planning, Assigned)
            | (Planning, New)
            | (Assigned, InProgress)
            | (InProgress, Paused)
            | (Paused, InProgress)
            | (InProgress, Completed)
            | (New | Planning | Assigned | InProgress | Paused, Cancelled)
    )
}

pub fn calculate_quotation_total(items: &[CreateQuotationItem]) -> Result<i64, EventError> {
    if items.is_empty() {
        return Err(EventError::Validation(
            "Báo giá phải có ít nhất một hạng mục".into(),
        ));
    }
    items.iter().try_fold(0_i64, |sum, item| {
        if item.quantity <= 0 || item.unit_price < 0 || item.days <= 0 || item.unit_cost < 0 {
            return Err(EventError::Validation(
                "Số lượng, số ngày của hạng mục phải lớn hơn 0; đơn giá và giá vốn không được âm".into(),
            ));
        }
        // GĐ6: thành tiền = SL × số ngày × đơn giá
        let line = line_amount(item.quantity, item.days, item.unit_price)?;
        sum.checked_add(line)
            .ok_or_else(|| EventError::Validation("Tổng tiền báo giá vượt giới hạn cho phép".into()))
    })
}

/// Lập báo giá chỉ khi hồ sơ "Chờ lập báo giá"; "Chờ điều chỉnh báo giá" = lập phiên bản mới theo yêu cầu của khách
pub fn quotation_creation_allowed(status: &RequestStatus) -> bool {
    matches!(status, RequestStatus::AwaitingQuotation | RequestStatus::RevisionRequested)
}

/// Tổng thanh toán khi không có chi phí tổng hợp / điều chỉnh = (tạm tính − chiết khấu) × (1 + VAT%)
pub fn quotation_grand_total(subtotal: i64, discount: i64, vat_rate: i16) -> Result<i64, EventError> {
    quotation_totals(subtotal, &mut [], discount, vat_rate, &[]).map(|t| t.total)
}

/// Các con số tổng hợp của báo giá (tài liệu "Làm rõ lập báo giá")
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct QuoteTotals {
    /// Tổng các nhóm hạng mục
    pub subtotal: i64,
    pub charges_total: i64,
    /// Doanh thu trước VAT = tổng các nhóm + chi phí tổng hợp − chiết khấu
    pub taxable: i64,
    pub vat_amount: i64,
    pub adjustments_total: i64,
    pub total: i64,
}

const MONEY_LIMIT: i64 = 1_000_000_000_000_000;

/// Tổng báo giá = (Tổng các nhóm + Chi phí tổng hợp − Chiết khấu) × (1 + VAT%) + Các khoản điều chỉnh.
/// Điền `amount` cho từng chi phí tổng hợp (% tính trên tổng các nhóm, làm tròn về đồng).
pub fn quotation_totals(subtotal: i64, charges: &mut [QuoteCharge], discount: i64, vat_rate: i16, adjustments: &[QuoteAdjustment]) -> Result<QuoteTotals, EventError> {
    let too_big = || EventError::Validation("Tổng tiền báo giá vượt giới hạn cho phép".into());
    if !(0..=20).contains(&vat_rate) {
        return Err(EventError::Validation("Thuế VAT phải từ 0 đến 20%".into()));
    }
    let mut charges_total: i64 = 0;
    for charge in charges.iter_mut() {
        charge.amount = match charge.mode.as_str() {
            "percent" if (0..=100).contains(&charge.value) => i64::try_from((subtotal as i128 * charge.value as i128 + 50) / 100).map_err(|_| too_big())?,
            "percent" => return Err(EventError::Validation(format!("Chi phí \"{}\": tỷ lệ phải từ 0 đến 100%", charge.name))),
            "amount" if (0..=MONEY_LIMIT).contains(&charge.value) => charge.value,
            "amount" => return Err(EventError::Validation(format!("Chi phí \"{}\": số tiền không hợp lệ", charge.name))),
            _ => return Err(EventError::Validation("Cách tính chi phí tổng hợp phải là số tiền hoặc phần trăm".into())),
        };
        charges_total = charges_total.checked_add(charge.amount).ok_or_else(too_big)?;
    }
    let base = subtotal.checked_add(charges_total).ok_or_else(too_big)?;
    if discount < 0 || discount > base {
        return Err(EventError::Validation("Chiết khấu phải từ 0 đến tổng các nhóm cộng chi phí tổng hợp".into()));
    }
    let taxable = base - discount;
    let vat_amount = i64::try_from((taxable as i128 * vat_rate as i128 + 50) / 100).map_err(|_| too_big())?;
    let mut adjustments_total: i64 = 0;
    for adjustment in adjustments {
        if adjustment.amount.abs() > MONEY_LIMIT {
            return Err(EventError::Validation(format!("Khoản điều chỉnh \"{}\" không hợp lệ", adjustment.name)));
        }
        adjustments_total = adjustments_total.checked_add(adjustment.amount).ok_or_else(too_big)?;
    }
    let total = taxable.checked_add(vat_amount).and_then(|t| t.checked_add(adjustments_total)).ok_or_else(too_big)?;
    if total < 0 {
        return Err(EventError::Validation("Tổng báo giá sau điều chỉnh không được âm".into()));
    }
    Ok(QuoteTotals { subtotal, charges_total, taxable, vat_amount, adjustments_total, total })
}

// Luật đổi trạng thái công việc của nhân viên: domain/task_execution.rs (T-304, UC-11) – không còn đổi trạng thái tự do

#[cfg(test)]
#[path = "domain/tests.rs"]
mod tests;

/// Thông tin khách hàng bổ sung trong Hồ sơ sự kiện: CMND 9 số hoặc CCCD 12 số; ngày sinh trong quá khứ (khách từ 16 tuổi);
/// giới tính male | female | other; nghề nghiệp tối đa 150 ký tự. Chuỗi rỗng = không đổi.
pub fn validate_customer_profile(u: &mut DossierUpdate, today: chrono::NaiveDate) -> Result<(), EventError> {
    use chrono::Datelike;
    u.customer_id_number = u.customer_id_number.as_deref().map(|v| v.chars().filter(|c| !c.is_whitespace()).collect::<String>()).filter(|v| !v.is_empty());
    if u.customer_id_number.as_deref().is_some_and(|v| !v.chars().all(|c| c.is_ascii_digit()) || !(v.len() == 9 || v.len() == 12)) {
        return Err(EventError::Validation("Số CMND/CCCD phải gồm 9 hoặc 12 chữ số".into()));
    }
    if let Some(birth) = u.customer_birth_date {
        let sixteen = today.with_year(today.year() - 16).unwrap_or(today);
        if birth > sixteen || birth.year() < 1900 {
            return Err(EventError::Validation("Ngày sinh không hợp lệ (khách hàng từ 16 tuổi trở lên)".into()));
        }
    }
    u.customer_gender = u.customer_gender.as_deref().map(str::trim).filter(|g| !g.is_empty()).map(str::to_owned);
    if u.customer_gender.as_deref().is_some_and(|g| !matches!(g, "male" | "female" | "other")) {
        return Err(EventError::Validation("Giới tính không hợp lệ".into()));
    }
    u.customer_occupation = u.customer_occupation.as_deref().map(str::trim).filter(|o| !o.is_empty()).map(str::to_owned);
    if u.customer_occupation.as_ref().is_some_and(|o| o.chars().count() > 150) {
        return Err(EventError::Validation("Nghề nghiệp tối đa 150 ký tự".into()));
    }
    Ok(())
}

/// Loại hình yêu cầu (Hồ sơ mục 3): "full" = Hỗ trợ trọn gói, "partial" = Hỗ trợ từng mảng – kèm các phần được phép chọn
pub const FULL_SUPPORT_PARTS: [&str; 6] = ["concept_plan", "sourcing_booking", "production", "staffing", "media_coverage", "onsite_ops"];
pub const PARTIAL_SUPPORT_AREAS: [&str; 6] = ["design_build", "equipment", "personnel", "concept_script", "venue_catering", "media"];

/// Kiểm tra / chuẩn hóa loại hình yêu cầu, các phần hỗ trợ và chi tiết từng phần (Hồ sơ mục 3 + 4).
/// `current_scope` = loại hình đang lưu (dùng khi lần lưu này không gửi loại hình).
/// Dịch vụ khách cần (service_groups) – lấy từ các hạng mục đã tích ở mục "Chi tiết sự kiện":
/// cắt khoảng trắng, bỏ rỗng, khử trùng lặp (giữ thứ tự); tối đa 200 mục (5 phần × 40), mỗi mục ≤ 150 ký tự.
pub fn normalize_service_groups(groups: Vec<String>) -> Result<Vec<String>, EventError> {
    let mut out: Vec<String> = Vec::new();
    for g in groups {
        let g = g.trim();
        if g.is_empty() || out.iter().any(|x| x == g) { continue; }
        if g.chars().count() > 150 {
            return Err(EventError::Validation("Mỗi dịch vụ khách cần tối đa 150 ký tự".into()));
        }
        out.push(g.to_owned());
    }
    if out.len() > 200 {
        return Err(EventError::Validation("Dịch vụ khách cần: tối đa 200 mục".into()));
    }
    Ok(out)
}

pub fn validate_request_scope(u: &mut DossierUpdate, current_scope: Option<&str>) -> Result<(), EventError> {
    u.request_scope = u.request_scope.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned);
    if u.request_scope.as_deref().is_some_and(|s| !matches!(s, "full" | "partial")) {
        return Err(EventError::Validation("Loại hình yêu cầu phải là Hỗ trợ trọn gói hoặc Hỗ trợ từng mảng".into()));
    }
    let scope = u.request_scope.as_deref().or(current_scope);
    if let Some(areas) = &mut u.support_areas {
        let mut seen = Vec::new();
        for area in areas.iter().map(|a| a.trim()) {
            if !area.is_empty() && !seen.iter().any(|s: &String| s == area) {
                seen.push(area.to_owned());
            }
        }
        let allowed: &[&str] = match scope {
            Some("full") => &FULL_SUPPORT_PARTS,
            Some("partial") => &PARTIAL_SUPPORT_AREAS,
            _ if seen.is_empty() => &[],
            _ => return Err(EventError::Validation("Chọn loại hình yêu cầu trước khi chọn các phần cần hỗ trợ".into())),
        };
        if seen.iter().any(|a| !allowed.contains(&a.as_str())) {
            return Err(EventError::Validation("Phần hỗ trợ không thuộc loại hình yêu cầu đã chọn".into()));
        }
        *areas = seen;
    }
    if let Some(details) = &mut u.area_details {
        let areas = u.support_areas.clone().unwrap_or_default();
        for (area, items) in details.iter_mut() {
            if !areas.contains(area) {
                return Err(EventError::Validation("Chi tiết thuộc phần chưa được chọn ở mục Loại hình yêu cầu".into()));
            }
            let mut clean: Vec<String> = Vec::new();
            for item in items.iter().map(|i| i.trim()) {
                if item.chars().count() > 150 {
                    return Err(EventError::Validation("Mỗi mục chi tiết tối đa 150 ký tự".into()));
                }
                if !item.is_empty() && !clean.iter().any(|c| c == item) {
                    clean.push(item.to_owned());
                }
            }
            if clean.len() > 40 {
                return Err(EventError::Validation("Mỗi phần tối đa 40 mục chi tiết".into()));
            }
            *items = clean;
        }
        details.retain(|_, items| !items.is_empty());
    }
    Ok(())
}
