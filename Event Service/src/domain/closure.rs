//! T-501 / UC-17, UC-18: bản tin cập nhật cho khách (ERD A.37), tổng quan trước khi hoàn tất + thông tin hoàn tất (ERD A.38).
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{EventStatus, Milestone, TaskStatus};

pub const MSG_TASKS_OPEN: &str = "Sự kiện chưa đủ điều kiện hoàn tất do còn công việc bắt buộc chưa hoàn thành.";
pub const MSG_STATUS_LOCKED: &str = "Không thể thay đổi trạng thái sự kiện ở trạng thái hiện tại.";

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct EventUpdate {
    pub id: Uuid,
    pub event_id: Uuid,
    pub title: String,
    pub content: String,
    pub posted_by: Uuid,
    pub created_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct NewEventUpdate {
    pub title: String,
    pub content: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct EventClosure {
    pub event_id: Uuid,
    pub result_note: String,
    /// Báo giá đã chấp nhận (gồm VAT) + phát sinh đã chấp nhận
    pub revenue: i64,
    /// Trước VAT (HĐ trước VAT + phát sinh) – cơ sở tính biên (Q-T501-5)
    pub revenue_net: i64,
    pub total_cost: i64,
    /// Cảnh báo QLSK đã xác nhận "đã xem" lúc hoàn tất (Q-T501-4)
    pub warnings: Vec<String>,
    pub completed_by: Uuid,
    pub completed_at: DateTime<Utc>,
    pub previous_status: String,
}

/// Số liệu tài chính chốt lúc hoàn tất
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ClosureMoney {
    pub revenue: i64,
    pub revenue_net: i64,
    pub total_cost: i64,
}

/// Công việc chưa hoàn thành (5a2): tên, người được giao, trạng thái, hạn
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct OpenTask {
    pub id: Uuid,
    pub title: String,
    pub status: TaskStatus,
    pub due_date: Option<DateTime<Utc>>,
    pub assignee_ids: Vec<Uuid>,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct OpenIssue {
    pub id: Uuid,
    pub title: String,
    pub severity: String,
}

/// UC-18 bước 4: tổng quan phục vụ kiểm tra trước khi hoàn tất
#[derive(Clone, Debug, Serialize)]
pub struct ClosureCheck {
    pub event_id: Uuid,
    pub event_name: String,
    pub status: EventStatus,
    pub start_time: Option<DateTime<Utc>>,
    pub end_time: Option<DateTime<Utc>>,
    /// Đã qua thời điểm kết thúc tổ chức
    pub ended: bool,
    pub task_total: i64,
    pub task_done: i64,
    pub open_tasks: Vec<OpenTask>,
    /// Tình trạng báo cáo công việc: số công việc đã có báo cáo kết quả
    pub tasks_with_report: i64,
    pub unresolved_issues: Vec<OpenIssue>,
    pub actual_cost: i64,
    pub pending_cost: i64,
    pub pending_cost_count: i64,
    pub revenue: i64,
    pub revenue_net: i64,
    /// Biên lợi nhuận trên giá trị trước VAT (finance_check T-800) theo tổng chi đã duyệt
    pub finance: super::FinanceCheck,
    pub paid_total: i64,
    pub payment_remaining: i64,
    pub overdue_installments: i64,
    pub open_change_requests: i64,
    /// Điều kiện bắt buộc chưa đạt (chặn hoàn tất)
    pub blockers: Vec<String>,
    /// Nội dung còn tồn tại cần lưu ý (không chặn)
    pub warnings: Vec<String>,
    pub can_complete: bool,
    pub closure: Option<EventClosure>,
}

/// Điều kiện chặn hoàn tất (Q-T501-4 – đề xuất): trạng thái, đã qua thời điểm kết thúc, mọi công việc xong
pub fn closure_blockers(status: &EventStatus, start: Option<DateTime<Utc>>, end: Option<DateTime<Utc>>, now: DateTime<Utc>, open_tasks: usize) -> Vec<String> {
    let mut out = Vec::new();
    match status {
        EventStatus::Completed => return vec!["Sự kiện đã được hoàn tất.".into()],
        EventStatus::Cancelled => return vec!["Sự kiện đã bị hủy và không thể hoàn tất.".into()],
        EventStatus::InProgress => {}
        _ => out.push("Sự kiện phải ở trạng thái \"Đang thực hiện\".".into()),
    }
    match end.or(start) {
        None => out.push("Sự kiện chưa có thời gian tổ chức – cập nhật thời gian trước khi hoàn tất.".into()),
        Some(t) if t > now => out.push(format!("Thời điểm tổ chức chưa kết thúc (kết thúc lúc {}).", (t + chrono::Duration::hours(7)).format("%H:%M %d/%m/%Y"))),
        _ => {}
    }
    if open_tasks > 0 {
        out.push(MSG_TASKS_OPEN.into());
    }
    out
}

/// Nội dung cần lưu ý (không chặn)
pub fn closure_warnings(issues: usize, pending_costs: i64, remaining: i64, overdue: i64, open_changes: i64) -> Vec<String> {
    let mut out = Vec::new();
    if issues > 0 {
        out.push(format!("Còn {issues} vấn đề / rủi ro chưa giải quyết."));
    }
    if pending_costs > 0 {
        out.push(format!("Còn {pending_costs} khoản chi chờ duyệt (chưa tính vào tổng chi)."));
    }
    if remaining > 0 {
        out.push(format!("Khách còn phải thanh toán {}{}.", super::vnd(remaining), if overdue > 0 { format!(" ({overdue} đợt quá hạn)") } else { String::new() }));
    }
    if open_changes > 0 {
        out.push(format!("Còn {open_changes} yêu cầu thay đổi chưa xử lý xong."));
    }
    out
}

// ------------------------------------------------------------------ UC-17: khách theo dõi sự kiện

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct ServiceScopeItem {
    pub item_name: String,
    pub category: Option<String>,
    pub quantity: i32,
    pub days: i32,
    pub unit_price: i64,
    pub total_price: i64,
    /// Chi tiết setup / nhân sự / vật tư của hạng mục (khách đã thấy ở báo giá)
    pub details: serde_json::Value,
}

impl ServiceScopeItem {
    /// Khách chỉ thấy dòng chi tiết được đánh dấu cho khách xem
    pub fn customer_view(mut self) -> Self {
        if let Some(rows) = self.details.as_array_mut() {
            rows.retain(|d| d.get("customer_visible").and_then(serde_json::Value::as_bool).unwrap_or(false));
        }
        self
    }
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct PhasePercent {
    pub name: String,
    pub percent: i64,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct SharedTask {
    pub id: Uuid,
    pub title: String,
    pub status: TaskStatus,
    pub progress_percent: i16,
    pub due_date: Option<DateTime<Utc>>,
}

#[derive(Clone, Debug, Serialize)]
pub struct TrackingView {
    pub event_id: Uuid,
    pub event_code: String,
    pub name: String,
    pub event_type: String,
    pub start_time: Option<DateTime<Utc>>,
    pub end_time: Option<DateTime<Utc>>,
    pub location: Option<String>,
    pub guest_count: Option<i32>,
    pub status: EventStatus,
    /// Lý do tạm dừng / hủy (Quản lý nhập – gửi khách)
    pub status_reason: Option<String>,
    pub service_scope: Vec<ServiceScopeItem>,
    /// % tổng thể theo mọi công việc; None ⇒ chưa có công việc (7a)
    pub overall_percent: Option<i64>,
    pub phases: Vec<PhasePercent>,
    pub shared_tasks: Vec<SharedTask>,
    pub milestones: Vec<Milestone>,
    pub updates: Vec<EventUpdate>,
    pub completed_at: Option<DateTime<Utc>>,
    pub as_of: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn closure_needs_in_progress_ended_and_all_tasks_done() {
        let now = Utc.with_ymd_and_hms(2026, 11, 21, 12, 0, 0).unwrap();
        let past = Some(now - chrono::Duration::hours(1));
        assert!(closure_blockers(&EventStatus::InProgress, None, past, now, 0).is_empty());
        let b = closure_blockers(&EventStatus::InProgress, None, Some(now + chrono::Duration::hours(2)), now, 2);
        assert_eq!(b.len(), 2);
        assert!(b[0].contains("chưa kết thúc") && b[1] == MSG_TASKS_OPEN);
        assert!(closure_blockers(&EventStatus::InProgress, None, None, now, 0)[0].contains("chưa có thời gian"));
        assert!(closure_blockers(&EventStatus::InProgress, past, None, now, 0).is_empty(), "không có end_time ⇒ dùng start_time");
        assert_eq!(closure_blockers(&EventStatus::Completed, None, past, now, 0), vec!["Sự kiện đã được hoàn tất.".to_owned()]);
        assert!(closure_blockers(&EventStatus::Cancelled, None, past, now, 0)[0].contains("bị hủy"));
        assert!(closure_blockers(&EventStatus::Paused, None, past, now, 0)[0].contains("Đang thực hiện"));
    }

    #[test]
    fn warnings_do_not_block() {
        assert!(closure_warnings(0, 0, 0, 0, 0).is_empty());
        let w = closure_warnings(1, 2, 500, 1, 3);
        assert_eq!(w.len(), 4);
        assert!(w[2].contains("1 đợt quá hạn"));
    }
}
