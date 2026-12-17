//! Góp ý GVHD 17/12/2026: báo cáo tổng kết sự kiện (nội bộ + khách hàng), đề xuất dự toán công việc, kết quả công bố cho khách.
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{CHANGE_COST_LIMIT, ClosureCheck, EventError};

// ------------------------------------------------------------------ báo cáo tổng kết

/// Phần quản lý sự kiện tự điền; số liệu do hệ thống tổng hợp (`ReportFacts`)
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct ReportContent {
    /// Kết quả chung của sự kiện (bắt buộc khi gửi duyệt)
    pub result_summary: String,
    pub done_well: String,
    /// Điều chưa đúng ý / chưa đạt yêu cầu
    pub not_as_expected: String,
    /// Giải trình chênh lệch chi phí (bắt buộc khi thực chi vượt dự toán)
    pub cost_note: String,
    pub lessons: String,
    /// Lời tổng kết gửi khách hàng (bắt buộc khi gửi duyệt)
    pub customer_summary: String,
    pub customer_recommendation: String,
}

impl ReportContent {
    pub fn cleaned(mut self) -> Self {
        for field in [&mut self.result_summary, &mut self.done_well, &mut self.not_as_expected, &mut self.cost_note, &mut self.lessons, &mut self.customer_summary, &mut self.customer_recommendation] {
            *field = field.trim().chars().take(4000).collect();
        }
        self
    }

    /// Mục còn thiếu trước khi gửi quản lý chung duyệt
    pub fn missing(&self, over_budget: bool) -> Vec<&'static str> {
        let mut out = Vec::new();
        if self.result_summary.is_empty() {
            out.push("Kết quả chung");
        }
        if self.customer_summary.is_empty() {
            out.push("Lời tổng kết gửi khách hàng");
        }
        if over_budget && self.cost_note.is_empty() {
            out.push("Giải trình chi phí (thực chi vượt dự toán)");
        }
        out
    }
}

/// Một công việc trong báo cáo: xong đúng hạn hay trễ, bị trả lại bao nhiêu lần
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct TaskFact {
    pub id: Uuid,
    pub title: String,
    pub phase: String,
    pub status: String,
    pub due_date: Option<DateTime<Utc>>,
    /// Lúc nhân viên gửi kết quả được duyệt (không tính thời gian chờ quản lý xác nhận)
    pub finished_at: Option<DateTime<Utc>>,
    /// Số ngày trễ so với hạn; 0 = đúng hạn. Việc chưa xong tính đến hiện tại
    pub days_late: i64,
    /// Số lần quản lý trả lại vì chưa đúng yêu cầu
    pub returned: i64,
    pub return_reason: Option<String>,
    pub budget: Option<i64>,
    pub actual: i64,
    pub customer_output: Option<String>,
    pub customer_visible: bool,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct CostFact {
    pub name: String,
    pub category: Option<String>,
    pub estimated: i64,
    pub actual: i64,
}

/// Số liệu đọc thẳng từ CSDL, ngoài phần đã có ở `ClosureCheck`
#[derive(Clone, Debug, Default, Serialize, PartialEq, Eq)]
pub struct ReportCounts {
    pub issues_total: i64,
    pub changes_total: i64,
    pub changes_accepted: i64,
    pub customer_comments: i64,
    pub rating: Option<i16>,
    pub rating_comment: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct ReportFacts {
    pub tasks_total: i64,
    pub tasks_done: i64,
    pub tasks_on_time: i64,
    pub tasks_late: i64,
    /// Chưa xong và đã quá hạn
    pub tasks_overdue: i64,
    /// Được duyệt ngay lần đầu (đúng ý) / phải làm lại
    pub accepted_first_time: i64,
    pub reworked: i64,
    pub tasks: Vec<TaskFact>,
    #[serde(flatten)]
    pub counts: ReportCounts,
    pub issues_open: i64,
    /// Giá trị hợp đồng + phát sinh, gồm VAT
    pub revenue: i64,
    pub revenue_net: i64,
    pub paid_total: i64,
    pub payment_remaining: i64,
    pub estimate_total: i64,
    pub actual_cost: i64,
    pub pending_cost: i64,
    /// Doanh thu trước VAT − thực chi đã duyệt
    pub profit: i64,
    pub margin: Option<f64>,
    pub cost_lines: Vec<CostFact>,
    pub unassigned_cost: i64,
    pub as_of: DateTime<Utc>,
}

impl ReportFacts {
    pub fn build(check: &ClosureCheck, tasks: Vec<TaskFact>, counts: ReportCounts, estimate_total: i64, cost_lines: Vec<CostFact>, unassigned_cost: i64, now: DateTime<Utc>) -> Self {
        let done = |t: &&TaskFact| t.status == "done";
        let count = |f: &dyn Fn(&TaskFact) -> bool| tasks.iter().filter(|t| f(t)).count() as i64;
        let tasks_done = tasks.iter().filter(done).count() as i64;
        let tasks_late = count(&|t| t.status == "done" && t.days_late > 0);
        let reworked = count(&|t| t.status == "done" && t.returned > 0);
        let profit = check.revenue_net - check.actual_cost;
        Self {
            tasks_total: tasks.len() as i64,
            tasks_done,
            tasks_on_time: tasks_done - tasks_late,
            tasks_late,
            tasks_overdue: count(&|t| t.status != "done" && t.days_late > 0),
            accepted_first_time: tasks_done - reworked,
            reworked,
            tasks,
            counts,
            issues_open: check.unresolved_issues.len() as i64,
            revenue: check.revenue,
            revenue_net: check.revenue_net,
            paid_total: check.paid_total,
            payment_remaining: check.payment_remaining,
            estimate_total,
            actual_cost: check.actual_cost,
            pending_cost: check.pending_cost,
            profit,
            margin: (check.revenue_net > 0).then(|| (profit as f64 / check.revenue_net as f64 * 1000.0).round() / 10.0),
            cost_lines,
            unassigned_cost,
            as_of: now,
        }
    }

    pub fn over_budget(&self) -> bool {
        self.estimate_total > 0 && self.actual_cost > self.estimate_total
    }
}

/// Số ngày trễ theo lịch Việt Nam: xong trong ngày hạn là đúng hạn
pub fn days_late(due: Option<DateTime<Utc>>, finished: Option<DateTime<Utc>>, now: DateTime<Utc>) -> i64 {
    let day = |t: DateTime<Utc>| (t + chrono::Duration::hours(7)).date_naive();
    due.map_or(0, |due| (day(finished.unwrap_or(now)) - day(due)).num_days().max(0))
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct EventReport {
    pub event_id: Uuid,
    /// draft · submitted · returned · approved
    pub status: String,
    #[serde(flatten)]
    pub content: ReportContent,
    pub updated_by: Uuid,
    pub updated_at: DateTime<Utc>,
    pub submitted_by: Option<Uuid>,
    pub submitted_at: Option<DateTime<Utc>>,
    pub reviewed_by: Option<Uuid>,
    pub reviewed_at: Option<DateTime<Utc>>,
    pub review_note: Option<String>,
    #[serde(skip)]
    pub snapshot: Option<serde_json::Value>,
}

#[derive(Clone, Debug, Serialize)]
pub struct ReportView {
    pub report: Option<EventReport>,
    /// Đã duyệt ⇒ số liệu chốt lúc duyệt; chưa duyệt ⇒ số liệu hiện tại
    pub facts: serde_json::Value,
    pub frozen: bool,
    pub blockers: Vec<String>,
    pub warnings: Vec<String>,
    pub can_edit: bool,
    pub can_review: bool,
}

#[derive(Clone, Debug, Deserialize)]
pub struct SubmitReport {
    #[serde(default)]
    pub acknowledge_warnings: bool,
}

#[derive(Clone, Debug, Deserialize)]
pub struct ReviewReport {
    /// approve · return
    pub decision: String,
    #[serde(default)]
    pub note: Option<String>,
}

/// Kết quả một công việc đã công bố cho khách
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct SharedOutput {
    pub task_id: Uuid,
    pub title: String,
    pub phase: String,
    pub output: String,
    pub finished_at: Option<DateTime<Utc>>,
}

/// Báo cáo khách xem: chỉ kết quả, không có chi phí nội bộ, cách làm hay việc trễ
#[derive(Clone, Debug, Serialize)]
pub struct CustomerReport {
    pub approved: bool,
    pub summary: Option<String>,
    pub recommendation: Option<String>,
    pub approved_at: Option<DateTime<Utc>>,
    pub tasks_total: i64,
    pub tasks_done: i64,
    pub outputs: Vec<SharedOutput>,
    pub contract_total: i64,
    pub change_total: i64,
    pub paid_total: i64,
    pub remaining: i64,
}

// ------------------------------------------------------------------ đề xuất dự toán

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct CostLine {
    pub name: String,
    pub quantity: i64,
    pub unit_price: i64,
}

#[derive(Clone, Debug, Deserialize)]
pub struct NewTaskEstimate {
    pub lines: Vec<CostLine>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct TaskEstimate {
    pub id: Uuid,
    pub event_id: Uuid,
    pub task_id: Uuid,
    pub task_title: String,
    pub lines: Vec<CostLine>,
    pub amount: i64,
    pub note: Option<String>,
    pub status: String,
    pub proposed_by: Uuid,
    pub reviewed_by: Option<Uuid>,
    pub reviewed_at: Option<DateTime<Utc>>,
    pub reject_reason: Option<String>,
    pub created_at: DateTime<Utc>,
}

/// Gợi ý của hệ thống: trung bình thực chi của việc cùng tên ở sự kiện đã xong, chưa có thì theo giá vốn hạng mục báo giá
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct EstimateSuggestion {
    pub amount: i64,
    /// history · quotation
    pub basis: &'static str,
    /// Số sự kiện tham khảo (history)
    pub samples: i64,
}

#[derive(Clone, Debug, Serialize)]
pub struct TaskEstimates {
    pub budget: Option<i64>,
    pub suggestion: Option<EstimateSuggestion>,
    pub items: Vec<TaskEstimate>,
    pub can_review: bool,
}

/// Bỏ dòng trống, kiểm số lượng / đơn giá, trả về tổng tiền
pub fn clean_estimate(input: &mut NewTaskEstimate) -> Result<i64, EventError> {
    input.lines.retain(|l| !(l.name.trim().is_empty() && l.unit_price == 0));
    if input.lines.is_empty() || input.lines.len() > 30 {
        return Err(EventError::Validation("Dự toán cần từ 1 đến 30 khoản".into()));
    }
    let mut total = 0i64;
    for line in &mut input.lines {
        line.name = line.name.trim().chars().take(200).collect();
        if line.name.is_empty() {
            return Err(EventError::Validation("Nhập tên cho từng khoản dự toán".into()));
        }
        if line.quantity <= 0 || line.unit_price <= 0 {
            return Err(EventError::Validation(format!("{}: số lượng và đơn giá phải lớn hơn 0", line.name)));
        }
        total = line.quantity.checked_mul(line.unit_price).and_then(|v| total.checked_add(v)).filter(|v| *v <= CHANGE_COST_LIMIT)
            .ok_or_else(|| EventError::Validation("Tổng dự toán vượt giới hạn cho phép".into()))?;
    }
    input.note = input.note.take().map(|n| n.trim().chars().take(1000).collect::<String>()).filter(|n| !n.is_empty());
    Ok(total)
}

// ------------------------------------------------------------------ công bố kết quả cho khách

#[derive(Clone, Debug, Deserialize)]
pub struct ShareTask {
    /// Khách có thấy công việc này trong danh sách tiến độ không
    pub visible: bool,
    /// Kết quả công bố; rỗng = chưa công bố
    #[serde(default)]
    pub output: Option<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct TaskOutput {
    pub task_id: Uuid,
    pub visible: bool,
    pub output: Option<String>,
    /// Các báo cáo công việc chứa tệp; khách chỉ nhận được tệp đã đánh dấu "khách xem được"
    pub report_ids: Vec<Uuid>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn finishing_on_the_due_day_in_vietnam_is_on_time() {
        let at = |d, h| Utc.with_ymd_and_hms(2026, 12, d, h, 0, 0).unwrap();
        // 10/12 23:00 giờ VN = 16:00 UTC; hạn 10/12 00:00 giờ VN = 09/12 17:00 UTC
        assert_eq!(days_late(Some(at(9, 17)), Some(at(10, 16)), at(20, 0)), 0);
        assert_eq!(days_late(Some(at(9, 17)), Some(at(10, 17)), at(20, 0)), 1);
        assert_eq!(days_late(Some(at(9, 17)), None, at(12, 0)), 2);
        assert_eq!(days_late(None, None, at(12, 0)), 0);
    }

    #[test]
    fn report_needs_summary_and_cost_note_when_over_budget() {
        let mut c = ReportContent { result_summary: "  Tốt ".into(), ..Default::default() }.cleaned();
        assert_eq!(c.result_summary, "Tốt");
        assert_eq!(c.missing(true).len(), 2);
        c.customer_summary = "Cảm ơn".into();
        assert!(c.missing(false).is_empty());
    }

    #[test]
    fn estimate_total_is_quantity_times_price() {
        let line = |name: &str, quantity, unit_price| CostLine { name: name.into(), quantity, unit_price };
        let mut e = NewTaskEstimate { lines: vec![line("In backdrop", 2, 1_500_000), line(" ", 1, 0)], note: Some(" ".into()) };
        assert_eq!(clean_estimate(&mut e).unwrap(), 3_000_000);
        assert_eq!((e.lines.len(), e.note), (1, None));
        assert!(clean_estimate(&mut NewTaskEstimate { lines: vec![line("A", 0, 5)], note: None }).is_err());
        assert!(clean_estimate(&mut NewTaskEstimate { lines: vec![line("A", i64::MAX, 5)], note: None }).is_err());
    }
}
