//! GĐ6 – góp ý GVHD 16/11/2026 (T-801..T-806): mẫu báo giá theo loại sự kiện, giá vốn & biên lợi nhuận,
//! ngân sách gói công việc, milestone, yêu cầu thay đổi khách ↔ đội, ghi chú lưu vết trên công việc, lịch / Gantt.
//! Chỉ chứa luật thuần (không I/O) để kiểm thử đơn vị.
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::EventError;

/// Biên lợi nhuận gộp (trên giá trị hợp đồng trước VAT) tối thiểu / mục tiêu tối đa: chi phí thực tế các gói công việc
/// phải thấp hơn giá trị hợp đồng 20–30% – một phần dự phòng rủi ro, một phần lợi nhuận.
pub const MARGIN_MIN_PERCENT: i64 = 20;
pub const MARGIN_MAX_PERCENT: i64 = 30;
/// Phần dự phòng rủi ro trích từ biên (theo % giá trị hợp đồng); phần còn lại là lợi nhuận
pub const RESERVE_PERCENT: i64 = 10;

// ------------------------------------------------------------------ Chi tiết hạng mục (setup / nhân sự / vật tư)

pub const DETAIL_KINDS: [&str; 4] = ["setup", "staff", "material", "equipment"];

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct ItemDetail {
    /// setup | staff (nhân sự) | material (vật tư) | equipment (thiết bị)
    pub kind: String,
    pub name: String,
    #[serde(default)]
    pub quantity: Option<i32>,
    #[serde(default)]
    pub unit: Option<String>,
    /// Đánh dấu "cho khách xem"; mặc định ẩn để không lộ cách làm
    #[serde(default)]
    pub customer_visible: bool,
}

/// Chuẩn hóa danh sách chi tiết: bỏ dòng trống, kiểm loại, độ dài, số lượng > 0, tối đa 40 dòng
pub fn clean_details(details: &mut Vec<ItemDetail>) -> Result<(), EventError> {
    details.retain(|d| !d.name.trim().is_empty());
    if details.len() > 40 {
        return Err(EventError::Validation("Mỗi hạng mục tối đa 40 dòng chi tiết".into()));
    }
    for d in details.iter_mut() {
        if !DETAIL_KINDS.contains(&d.kind.as_str()) {
            return Err(EventError::Validation("Loại chi tiết phải là setup, nhân sự, vật tư hoặc thiết bị".into()));
        }
        d.name = d.name.trim().chars().take(200).collect();
        d.unit = d.unit.as_ref().map(|u| u.trim().chars().take(30).collect::<String>()).filter(|u| !u.is_empty());
        if d.quantity.is_some_and(|q| q <= 0) {
            return Err(EventError::Validation("Số lượng chi tiết phải lớn hơn 0".into()));
        }
    }
    Ok(())
}

/// Thành tiền một dòng = số lượng × số ngày × đơn giá (như báo giá thực tế: SL | Số ngày | Đơn giá)
pub fn line_amount(quantity: i32, days: i32, unit_price: i64) -> Result<i64, EventError> {
    if quantity <= 0 || days <= 0 || unit_price < 0 {
        return Err(EventError::Validation("Số lượng, số ngày phải lớn hơn 0 và đơn giá không được âm".into()));
    }
    (quantity as i64)
        .checked_mul(days as i64)
        .and_then(|units| units.checked_mul(unit_price))
        .ok_or_else(|| EventError::Validation("Tổng tiền báo giá vượt giới hạn cho phép".into()))
}

// ------------------------------------------------------------------ Biên lợi nhuận

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MarginLevel {
    /// Chưa nhập giá vốn
    NoCost,
    /// Giá vốn ≥ doanh thu
    Loss,
    /// Biên < 20% – không đủ dự phòng + lợi nhuận
    Low,
    /// 20–30%
    Target,
    /// > 30% – có thể kém cạnh tranh
    High,
}

/// Kết quả kiểm tra tài chính: doanh thu trước VAT so với giá vốn / chi phí
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct FinanceCheck {
    pub net_revenue: i64,
    pub cost_total: i64,
    /// Biên lợi nhuận gộp theo phần vạn (2534 = 25,34%); None khi doanh thu = 0
    pub margin_bp: Option<i64>,
    pub level: MarginLevel,
    /// Trần chi phí = 80% doanh thu
    pub cost_cap: i64,
    /// Dự phòng rủi ro = 10% doanh thu
    pub reserve: i64,
    /// Lợi nhuận sau dự phòng = doanh thu − chi phí − dự phòng
    pub expected_profit: i64,
}

pub fn package_budget_cap(net_revenue: i64) -> i64 {
    ((net_revenue.max(0) as i128 * (100 - MARGIN_MIN_PERCENT) as i128) / 100) as i64
}

pub fn finance_check(net_revenue: i64, cost_total: i64) -> FinanceCheck {
    let margin_bp = (net_revenue > 0).then(|| (((net_revenue - cost_total) as i128 * 10_000) / net_revenue as i128) as i64);
    let level = match margin_bp {
        _ if cost_total <= 0 => MarginLevel::NoCost,
        None => MarginLevel::Loss,
        Some(bp) if bp <= 0 => MarginLevel::Loss,
        Some(bp) if bp < MARGIN_MIN_PERCENT * 100 => MarginLevel::Low,
        Some(bp) if bp <= MARGIN_MAX_PERCENT * 100 => MarginLevel::Target,
        Some(_) => MarginLevel::High,
    };
    let reserve = ((net_revenue.max(0) as i128 * RESERVE_PERCENT as i128) / 100) as i64;
    FinanceCheck {
        net_revenue,
        cost_total,
        margin_bp,
        level,
        cost_cap: package_budget_cap(net_revenue),
        reserve,
        expected_profit: net_revenue - cost_total - reserve,
    }
}

/// Điều kiện gửi báo giá: nếu đã nhập giá vốn thì biên phải ≥ 20% (giá vốn ≤ 80% giá trị trước VAT)
pub fn quotation_margin_error(check: &FinanceCheck) -> Option<String> {
    match check.level {
        MarginLevel::Loss | MarginLevel::Low => Some(format!(
            "Biên lợi nhuận {:.1}% thấp hơn {MARGIN_MIN_PERCENT}%: tổng giá vốn phải ≤ {}% giá trị trước VAT (để dự phòng rủi ro và lợi nhuận)",
            check.margin_bp.unwrap_or(0) as f64 / 100.0,
            100 - MARGIN_MIN_PERCENT
        )),
        _ => None,
    }
}

/// T-800 (review): báo giá lập từ mẫu, hoặc đã nhập giá vốn cho ít nhất 1 hạng mục, thì MỌI hạng mục phải có đơn giá vốn > 0 –
/// tránh lách kiểm tra biên 20% bằng cách bỏ trống giá vốn một số dòng. Báo giá cũ không dùng mẫu, không nhập giá vốn nào: giữ nguyên.
/// `items`: (tên hạng mục, đơn giá vốn).
pub fn quotation_cost_error(from_template: bool, items: &[(&str, i64)]) -> Option<String> {
    let costed = from_template || items.iter().any(|(_, cost)| *cost > 0);
    let missing: Vec<&str> = items.iter().filter(|(_, cost)| *cost <= 0).map(|(name, _)| *name).collect();
    if !costed || missing.is_empty() {
        return None;
    }
    let shown = missing.iter().take(5).copied().collect::<Vec<_>>().join("; ");
    let more = if missing.len() > 5 { format!(" (và {} mục khác)", missing.len() - 5) } else { String::new() };
    Some(format!(
        "{} – mọi hạng mục phải có đơn giá vốn để kiểm tra biên lợi nhuận {MARGIN_MIN_PERCENT}–{MARGIN_MAX_PERCENT}%. Chưa nhập: {shown}{more}",
        if from_template { "Báo giá lập từ mẫu" } else { "Báo giá đã nhập giá vốn" }
    ))
}

/// Chi phí phát sinh của yêu cầu thay đổi (có thể âm khi giảm phạm vi) – giới hạn để tránh nhập nhầm
pub const CHANGE_COST_LIMIT: i64 = 100_000_000_000;

pub fn change_is_terminal(status: &str) -> bool {
    matches!(status, "rejected" | "done" | "cancelled")
}

// ------------------------------------------------------------------ Mẫu báo giá

/// Số lượng theo quy mô khách (đồng bộ scripts/templates/event_templates.py).
/// Công thức chuẩn để test; FE tính lại cùng công thức (`templateQuantity`) khi soạn báo giá từ mẫu.
#[cfg_attr(not(test), allow(dead_code))]
pub fn template_quantity(mode: &str, quantity: i32, guests: i32) -> i32 {
    let guests = guests.max(1);
    let blocks = |size: i32| (guests + size - 1) / size;
    match mode {
        "per_guest" => quantity.saturating_mul(guests),
        "per_10_guests" => quantity.saturating_mul(blocks(10)),
        "per_50_guests" => quantity.saturating_mul(blocks(50)),
        _ => quantity,
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TemplateItem {
    pub id: Uuid,
    pub line_no: i32,
    pub category: String,
    pub item_name: String,
    pub description: Option<String>,
    pub unit: String,
    pub quantity_mode: String,
    pub quantity: i32,
    pub days: i32,
    pub unit_price: i64,
    pub unit_cost: i64,
    pub details: Vec<ItemDetail>,
    pub note: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct TemplateMilestone {
    /// Số ngày so với ngày tổ chức (âm = trước)
    pub offset_days: i32,
    pub title: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct EventTemplate {
    pub code: String,
    pub name: String,
    pub event_type: String,
    pub description: Option<String>,
    pub base_guests: i32,
    pub min_prep_days: i32,
    pub staff_per_100_guests: i32,
    pub milestones: Vec<TemplateMilestone>,
    pub items: Vec<TemplateItem>,
    /// Mẫu kế hoạch: giai đoạn mặc định theo loại hình sự kiện
    #[serde(default)]
    pub plan_phases: Vec<super::TemplatePhase>,
}

/// Mẫu phù hợp loại sự kiện theo từ khóa (tên loại sự kiện trong hồ sơ do người dùng chọn / nhập tự do)
pub fn template_code_for(event_type: &str) -> Option<&'static str> {
    let t = event_type.to_lowercase();
    const RULES: [(&str, &[&str]); 6] = [
        ("KHAI_TRUONG", &["khai trương", "khánh thành", "động thổ"]),
        ("RA_MAT", &["ra mắt", "launch"]),
        ("TRIEN_LAM", &["triển lãm", "hội chợ", "expo"]),
        ("TEAM_BUILDING", &["team building", "teambuilding", "du lịch", "dã ngoại"]),
        ("HOI_NGHI", &["hội nghị", "hội thảo", "seminar", "conference", "diễn đàn", "tọa đàm"]),
        ("GALA", &["gala", "tất niên", "year end", "tri ân", "kỷ niệm", "tiệc"]),
    ];
    RULES.iter().find(|(_, words)| words.iter().any(|w| t.contains(w))).map(|(code, _)| *code)
}

// ------------------------------------------------------------------ Milestone

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Milestone {
    pub id: Uuid,
    pub event_id: Uuid,
    pub title: String,
    pub due_at: DateTime<Utc>,
    pub status: String,
    pub note: Option<String>,
    pub created_by: Uuid,
    pub checked_by: Option<Uuid>,
    pub checked_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// Công việc có hạn trước mốc nhưng chưa hoàn thành – cảnh báo mốc có nguy cơ trễ
    pub open_tasks: i64,
    /// achieved | missed | overdue | due_soon | pending (tính khi đọc)
    pub display_status: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct MilestoneInput {
    pub title: String,
    pub due_at: DateTime<Utc>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct MilestoneUpdate {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub due_at: Option<DateTime<Utc>>,
    /// pending | achieved | missed
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
}

pub fn milestone_display_status(status: &str, due_at: DateTime<Utc>, now: DateTime<Utc>) -> &'static str {
    match status {
        "achieved" => "achieved",
        "missed" => "missed",
        _ if due_at < now => "overdue",
        _ if due_at - now <= Duration::days(3) => "due_soon",
        _ => "pending",
    }
}

/// Mốc mặc định theo mẫu: ngày tổ chức + offset (mốc trước hôm nay vẫn giữ để QLSK đánh dấu đạt / trễ)
pub fn default_milestones(start: DateTime<Utc>, template: &[TemplateMilestone]) -> Vec<MilestoneInput> {
    template
        .iter()
        .map(|m| MilestoneInput { title: m.title.clone(), due_at: start + Duration::days(m.offset_days as i64), note: None })
        .collect()
}

/// Mốc chung khi loại sự kiện không có mẫu
pub fn generic_milestones() -> Vec<TemplateMilestone> {
    [(-21, "Chốt kịch bản & nhà cung cấp"), (-7, "Hoàn tất thiết kế, in ấn, xác nhận khách"), (-1, "Setup & tổng duyệt"), (0, "Ngày tổ chức"), (5, "Nghiệm thu & quyết toán")]
        .into_iter()
        .map(|(offset_days, title)| TemplateMilestone { offset_days, title: title.into() })
        .collect()
}

// ------------------------------------------------------------------ Yêu cầu thay đổi

pub const CHANGE_CATEGORIES: [&str; 9] = ["program", "time", "venue", "guest_count", "decor", "catering", "technical", "staffing", "other"];

pub fn change_category_label(category: &str) -> &'static str {
    match category {
        "program" => "Chương trình / kịch bản",
        "time" => "Thời gian",
        "venue" => "Địa điểm",
        "guest_count" => "Số lượng khách",
        "decor" => "Trang trí / thiết kế",
        "catering" => "Ẩm thực",
        "technical" => "Kỹ thuật (âm thanh, ánh sáng, LED…)",
        "staffing" => "Nhân sự",
        _ => "Khác",
    }
}

pub fn change_status_label(status: &str) -> &'static str {
    match status {
        "open" => "Mới gửi",
        "in_review" => "Đang xem xét",
        "accepted" => "Đã chấp nhận",
        "rejected" => "Từ chối",
        "done" => "Đã thực hiện",
        "cancelled" => "Đã hủy",
        _ => "Không rõ",
    }
}

/// Đội thực hiện xử lý: open → in_review | accepted | rejected; in_review → accepted | rejected; accepted → done.
/// Người gửi (khách hoặc nhân viên) tự hủy khi còn open / in_review.
pub fn change_transition_allowed(from: &str, to: &str, by_requester: bool) -> bool {
    matches!(
        (from, to),
        ("open", "in_review" | "accepted" | "rejected") | ("in_review", "accepted" | "rejected") | ("accepted", "done")
    ) || (by_requester && matches!((from, to), ("open" | "in_review", "cancelled")))
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ChangeRequest {
    pub id: Uuid,
    pub event_id: Uuid,
    pub code: String,
    pub category: String,
    pub title: String,
    pub content: String,
    pub priority: String,
    pub status: String,
    pub from_customer: bool,
    pub created_by: Uuid,
    pub cost_impact: Option<i64>,
    pub schedule_impact: Option<String>,
    pub decision_note: Option<String>,
    pub decided_by: Option<Uuid>,
    pub decided_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub message_count: i64,
    pub last_message_at: Option<DateTime<Utc>>,
    /// T-308 (B): góp ý / thay đổi gắn một công việc của sự kiện (None = cả sự kiện)
    #[serde(default)]
    pub task_id: Option<Uuid>,
    #[serde(default)]
    pub task_title: Option<String>,
    /// Công việc có được chia sẻ cho khách không (nội bộ – không gửi ra JSON)
    #[serde(skip)]
    pub task_customer_visible: bool,
}

impl ChangeRequest {
    /// Khách chỉ thấy tên công việc được chia sẻ (đội có thể gắn việc nội bộ vào đề xuất gửi khách)
    pub fn for_customer(mut self) -> Self {
        if !self.task_customer_visible {
            self.task_title = None;
            self.task_id = None;
        }
        self
    }
}

#[derive(Clone, Debug, Deserialize)]
pub struct NewChangeRequest {
    pub category: String,
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub priority: Option<String>,
    /// T-308 (B): công việc được góp ý – phải thuộc cùng sự kiện, chưa hoàn thành; khách chỉ gắn việc được chia sẻ
    #[serde(default)]
    pub task_id: Option<Uuid>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ChangeMessage {
    pub id: Uuid,
    pub change_request_id: Uuid,
    pub author_id: Option<Uuid>,
    pub from_customer: bool,
    pub kind: String,
    pub content: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct ChangeDecision {
    pub status: String,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub cost_impact: Option<i64>,
    #[serde(default)]
    pub schedule_impact: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct MessageInput {
    pub content: String,
}

// ------------------------------------------------------------------ Ghi chú công việc

pub const NOTE_KINDS: [&str; 4] = ["info", "change", "issue", "need_confirm"];

pub fn note_kind_label(kind: &str) -> &'static str {
    match kind {
        "change" => "Thay đổi",
        "issue" => "Vướng mắc",
        "need_confirm" => "Cần xác nhận",
        _ => "Ghi chú",
    }
}

/// Vấn đề / cần xác nhận phải có người xử lý (đóng kèm kết quả); ghi chú, thay đổi chỉ để lưu vết
pub fn note_needs_resolution(kind: &str) -> bool {
    matches!(kind, "issue" | "need_confirm")
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TaskNote {
    pub id: Uuid,
    pub task_id: Uuid,
    pub author_id: Uuid,
    pub kind: String,
    pub content: String,
    pub status: String,
    pub resolution: Option<String>,
    pub resolved_by: Option<Uuid>,
    pub resolved_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    /// T-403: đã được QLSK chuyển thành vấn đề UC-15
    #[serde(default)]
    pub issue_id: Option<Uuid>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct NewTaskNote {
    pub kind: String,
    pub content: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct ResolveNote {
    pub resolution: String,
}

// ------------------------------------------------------------------ Ngân sách gói công việc

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PackageBudget {
    pub task_id: Uuid,
    pub title: String,
    pub status: String,
    pub due_date: Option<DateTime<Utc>>,
    pub assignee_ids: Vec<Uuid>,
    pub budget: Option<i64>,
    pub actual: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BudgetView {
    pub event_id: Uuid,
    /// Giá trị hợp đồng trước VAT (tạm tính − chiết khấu của báo giá đã chấp nhận)
    pub contract_net: i64,
    /// Tổng thanh toán (gồm VAT)
    pub contract_total: i64,
    /// Giá vốn dự kiến lúc báo giá
    pub quoted_cost: i64,
    pub package_budget_total: i64,
    /// Chi phí thực tế đã ghi (gắn gói + không gắn gói)
    pub actual_total: i64,
    pub unassigned_actual: i64,
    /// Kiểm tra theo dự toán gói và theo thực chi
    pub planned: FinanceCheck,
    pub actual: FinanceCheck,
    pub packages: Vec<PackageBudget>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct BudgetLine {
    pub task_id: Uuid,
    pub budget: Option<i64>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct SetBudgets {
    pub items: Vec<BudgetLine>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct TaskCostInput {
    pub cost_name: String,
    pub amount: i64,
    #[serde(default)]
    pub note: Option<String>,
    /// actual (mặc định) · extra (phát sinh)
    #[serde(default)]
    pub cost_type: Option<String>,
    /// T-401 / UC-13 bước 8–11
    #[serde(flatten)]
    pub detail: super::CostDetail,
}

/// Tổng dự toán gói không được vượt trần 80% giá trị hợp đồng trước VAT
pub fn budget_total_error(total: i64, contract_net: i64) -> Option<String> {
    let cap = package_budget_cap(contract_net);
    (contract_net > 0 && total > cap).then(|| {
        format!("Tổng dự toán các gói công việc vượt trần {}% giá trị hợp đồng trước VAT (trần {}, đang {})", 100 - MARGIN_MIN_PERCENT, super::vnd(cap), super::vnd(total))
    })
}

// ------------------------------------------------------------------ Lịch / Gantt

#[derive(Clone, Debug, Deserialize)]
pub struct ScheduleQuery {
    pub from: Option<DateTime<Utc>>,
    pub to: Option<DateTime<Utc>>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SchedulePhase {
    pub name: String,
    pub planned_start_at: Option<DateTime<Utc>>,
    pub planned_end_at: Option<DateTime<Utc>>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ScheduleMilestone {
    pub title: String,
    pub due_at: DateTime<Utc>,
    pub status: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ScheduleEvent {
    pub id: Uuid,
    pub event_code: String,
    pub name: String,
    pub event_type: String,
    pub status: String,
    pub start_time: Option<DateTime<Utc>>,
    pub end_time: Option<DateTime<Utc>>,
    pub location: Option<String>,
    pub guest_count: Option<i32>,
    pub event_manager_id: Uuid,
    pub created_at: DateTime<Utc>,
    pub task_total: i64,
    pub task_done: i64,
    pub progress: i64,
    pub phases: Vec<SchedulePhase>,
    pub milestones: Vec<ScheduleMilestone>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ScheduleRequest {
    pub id: Uuid,
    pub event_type: String,
    pub requester_name: String,
    pub expected_start_time: Option<DateTime<Utc>>,
    pub guest_count: Option<i32>,
    pub status: String,
    pub assigned_manager_id: Option<Uuid>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ScheduleView {
    pub from: DateTime<Utc>,
    pub to: DateTime<Utc>,
    pub events: Vec<ScheduleEvent>,
    pub requests: Vec<ScheduleRequest>,
}

/// Khoảng mặc định: đầu tháng trước → 4 tháng sau; tối đa 13 tháng để truy vấn nhẹ
pub fn schedule_range(query: &ScheduleQuery, now: DateTime<Utc>) -> Result<(DateTime<Utc>, DateTime<Utc>), EventError> {
    let from = query.from.unwrap_or(now - Duration::days(31));
    let to = query.to.unwrap_or(from + Duration::days(150));
    if to <= from || to - from > Duration::days(400) {
        return Err(EventError::Validation("Khoảng thời gian xem lịch không hợp lệ (tối đa 13 tháng)".into()));
    }
    Ok((from, to))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn line_amount_multiplies_quantity_days_and_price() {
        assert_eq!(line_amount(2, 4, 6_000_000), Ok(48_000_000));
        assert!(line_amount(0, 1, 1).is_err());
        assert!(line_amount(1, 0, 1).is_err());
        assert!(line_amount(i32::MAX, i32::MAX, i64::MAX).is_err());
    }

    #[test]
    fn margin_levels_follow_20_to_30_percent_rule() {
        assert_eq!(finance_check(100, 0).level, MarginLevel::NoCost);
        assert_eq!(finance_check(100, 100).level, MarginLevel::Loss);
        assert_eq!(finance_check(100, 81).level, MarginLevel::Low);
        assert_eq!(finance_check(100, 80).level, MarginLevel::Target);
        assert_eq!(finance_check(100, 70).level, MarginLevel::Target);
        assert_eq!(finance_check(100, 69).level, MarginLevel::High);
        let check = finance_check(282_800_000, 208_650_000);
        assert_eq!(check.margin_bp, Some(2621));
        assert_eq!(check.cost_cap, 226_240_000);
        assert_eq!(check.reserve, 28_280_000);
        assert_eq!(check.expected_profit, 282_800_000 - 208_650_000 - 28_280_000);
        assert!(quotation_margin_error(&finance_check(100, 85)).is_some());
        assert!(quotation_margin_error(&finance_check(100, 75)).is_none());
        assert!(quotation_margin_error(&finance_check(100, 0)).is_none());
    }

    #[test]
    fn costed_or_template_quotation_requires_cost_on_every_item() {
        // Báo giá cũ: không mẫu, không giá vốn → không chặn
        assert!(quotation_cost_error(false, &[("A", 0), ("B", 0)]).is_none());
        // Có 1 dòng giá vốn → mọi dòng phải có
        let err = quotation_cost_error(false, &[("A", 10), ("B", 0)]).unwrap();
        assert!(err.contains("B") && !err.contains("A;"));
        // Lập từ mẫu → bắt buộc kể cả khi chưa nhập dòng nào
        assert!(quotation_cost_error(true, &[("A", 0)]).is_some());
        assert!(quotation_cost_error(true, &[("A", 1), ("B", 2)]).is_none());
        let many: Vec<(&str, i64)> = vec![("1", 0), ("2", 0), ("3", 0), ("4", 0), ("5", 0), ("6", 0), ("7", 0)];
        assert!(quotation_cost_error(true, &many).unwrap().contains("và 2 mục khác"));
        assert!(change_is_terminal("done") && !change_is_terminal("accepted"));
    }

    #[test]
    fn package_budget_cannot_exceed_80_percent_of_contract() {
        assert_eq!(package_budget_cap(1_000), 800);
        assert!(budget_total_error(800, 1_000).is_none());
        assert!(budget_total_error(801, 1_000).is_some());
        assert!(budget_total_error(5, 0).is_none());
    }

    #[test]
    fn template_quantity_scales_with_guests() {
        assert_eq!(template_quantity("fixed", 3, 500), 3);
        assert_eq!(template_quantity("per_guest", 1, 150), 150);
        assert_eq!(template_quantity("per_10_guests", 1, 151), 16);
        assert_eq!(template_quantity("per_50_guests", 2, 150), 6);
        assert_eq!(template_quantity("per_50_guests", 2, 0), 2);
    }

    #[test]
    fn details_are_cleaned_and_validated() {
        let mut details = vec![
            ItemDetail { kind: "staff".into(), name: "  Kỹ thuật viên ".into(), quantity: Some(2), unit: Some(" người ".into()), customer_visible: false },
            ItemDetail { kind: "setup".into(), name: "   ".into(), quantity: None, unit: None, customer_visible: false },
        ];
        clean_details(&mut details).unwrap();
        assert_eq!(details.len(), 1);
        assert_eq!(details[0].name, "Kỹ thuật viên");
        assert_eq!(details[0].unit.as_deref(), Some("người"));
        let mut bad = vec![ItemDetail { kind: "food".into(), name: "x".into(), quantity: None, unit: None, customer_visible: false }];
        assert!(clean_details(&mut bad).is_err());
        let mut zero = vec![ItemDetail { kind: "material".into(), name: "x".into(), quantity: Some(0), unit: None, customer_visible: false }];
        assert!(clean_details(&mut zero).is_err());
    }

    #[test]
    fn change_request_transitions() {
        assert!(change_transition_allowed("open", "in_review", false));
        assert!(change_transition_allowed("open", "accepted", false));
        assert!(change_transition_allowed("accepted", "done", false));
        assert!(!change_transition_allowed("rejected", "accepted", false));
        assert!(!change_transition_allowed("done", "open", false));
        assert!(!change_transition_allowed("open", "cancelled", false));
        assert!(change_transition_allowed("open", "cancelled", true));
        assert!(!change_transition_allowed("accepted", "cancelled", true));
    }

    #[test]
    fn milestones_from_template_and_display_status() {
        let start = Utc.with_ymd_and_hms(2026, 12, 20, 2, 0, 0).unwrap();
        let ms = default_milestones(start, &[TemplateMilestone { offset_days: -7, title: "Chốt".into() }, TemplateMilestone { offset_days: 0, title: "Ngày".into() }]);
        assert_eq!(ms[0].due_at, Utc.with_ymd_and_hms(2026, 12, 13, 2, 0, 0).unwrap());
        assert_eq!(ms[1].due_at, start);
        let now = Utc.with_ymd_and_hms(2026, 12, 18, 0, 0, 0).unwrap();
        assert_eq!(milestone_display_status("pending", start, now), "due_soon");
        assert_eq!(milestone_display_status("pending", ms[0].due_at, now), "overdue");
        assert_eq!(milestone_display_status("achieved", ms[0].due_at, now), "achieved");
        assert_eq!(milestone_display_status("pending", start + Duration::days(10), now), "pending");
        assert_eq!(generic_milestones().len(), 5);
    }

    #[test]
    fn schedule_range_defaults_and_limits() {
        let now = Utc.with_ymd_and_hms(2026, 11, 16, 0, 0, 0).unwrap();
        let (from, to) = schedule_range(&ScheduleQuery { from: None, to: None }, now).unwrap();
        assert!(from < now && to > now);
        assert!(schedule_range(&ScheduleQuery { from: Some(now), to: Some(now) }, now).is_err());
        assert!(schedule_range(&ScheduleQuery { from: Some(now), to: Some(now + Duration::days(500)) }, now).is_err());
    }

    #[test]
    fn event_type_maps_to_template_by_keyword() {
        assert_eq!(template_code_for("Hội nghị - Hội thảo"), Some("HOI_NGHI"));
        assert_eq!(template_code_for("Tiệc tất niên / Year End Party"), Some("GALA"));
        assert_eq!(template_code_for("Lễ khai trương / Khánh thành"), Some("KHAI_TRUONG"));
        assert_eq!(template_code_for("Ra mắt sản phẩm"), Some("RA_MAT"));
        assert_eq!(template_code_for("Triển lãm - Hội chợ"), Some("TRIEN_LAM"));
        assert_eq!(template_code_for("Team building Hạ Long"), Some("TEAM_BUILDING"));
        assert_eq!(template_code_for("Sự kiện âm nhạc"), None);
    }

    #[test]
    fn labels_are_vietnamese() {
        assert_eq!(change_status_label("in_review"), "Đang xem xét");
        assert_eq!(change_category_label("guest_count"), "Số lượng khách");
        assert_eq!(note_kind_label("need_confirm"), "Cần xác nhận");
        assert!(note_needs_resolution("issue") && !note_needs_resolution("change"));
        assert!(CHANGE_CATEGORIES.iter().all(|c| change_category_label(c) != "Khác" || *c == "other"));
    }
}
