//! UC-11 (T-304): nhân viên thực hiện công việc – bắt đầu, cập nhật tiến độ, báo vấn đề, gửi xác nhận hoàn thành.
//! Luật thuần (không I/O) để kiểm thử độc lập; quyền "chỉ người được giao" và khóa trạng thái ở tầng application / CSDL.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{EventError, EventStatus, EventTask, TaskStatus};

/// Q-T304-1: được thực hiện công việc khi kế hoạch đã xác nhận + đã "Hoàn tất phân công" (sự kiện `assigned` có
/// staffing_completed_at) hoặc sự kiện đang triển khai. Sự kiện tạm dừng / hủy / kết thúc ⇒ không ghi được.
pub fn task_execution_allowed(event: &EventStatus, staffing_completed: bool) -> bool {
    matches!(event, EventStatus::InProgress) || (matches!(event, EventStatus::Assigned) && staffing_completed)
}

/// PM: công việc đang chờ xác nhận hoặc đã hoàn thành ⇒ mọi thao tác ghi của nhân viên trả 409
/// Checklist cá nhân trong công việc (06/12/2026): mỗi người được giao tự tạo danh sách việc nhỏ của mình
pub const CHECKLIST_MAX_ITEMS: usize = 50;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ChecklistItem {
    pub id: uuid::Uuid,
    pub task_id: uuid::Uuid,
    pub content: String,
    pub is_done: bool,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub done_at: Option<chrono::DateTime<chrono::Utc>>,
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct ChecklistInput {
    pub content: Option<String>,
    pub is_done: Option<bool>,
}

/// Nội dung một dòng checklist: cắt khoảng trắng, 1–300 ký tự
pub fn clean_checklist_content(content: &str) -> Result<String, EventError> {
    let content = content.trim();
    if content.is_empty() || content.chars().count() > 300 {
        return Err(EventError::Validation("Nội dung checklist từ 1 đến 300 ký tự".into()));
    }
    Ok(content.to_owned())
}

pub fn task_locked(status: &TaskStatus) -> bool {
    matches!(status, TaskStatus::PendingReview | TaskStatus::Done)
}

/// Bước 5: "Bắt đầu thực hiện"
#[derive(Clone, Debug, Default, Deserialize)]
pub struct StartTaskInput {
    pub note: Option<String>,
}

/// Bước 7 / 8a: "Lưu cập nhật". `status` chỉ để báo lỗi rõ cho client cũ (Q-T304-6): khác in_progress ⇒ 422.
#[derive(Clone, Debug, Deserialize)]
pub struct UpdateTaskProgress {
    #[serde(default)]
    pub status: Option<TaskStatus>,
    pub progress_percent: i16,
    pub note: Option<String>,
    pub interim_result: Option<String>,
}

/// Bước 8b: "Báo vấn đề"
#[derive(Clone, Debug, Deserialize)]
pub struct ReportIssueInput {
    pub content: Option<String>,
    pub cause: Option<String>,
    pub support_needed: Option<String>,
}

/// Bước 8: báo cáo kết quả nháp – minh chứng gắn vào id của bản ghi này (File: entity_type = task_progress)
#[derive(Clone, Debug, Default, Deserialize)]
pub struct CreateReportInput {
    pub result: Option<String>,
}

/// Bước 9: "Gửi xác nhận hoàn thành"
#[derive(Clone, Debug, Deserialize)]
pub struct SubmitCompletionInput {
    pub report_id: Option<Uuid>,
    pub result: Option<String>,
}

/// Một lần cập nhật công việc (ERD A.27 + kind/interim_result/result – ERD-CHANGES T-304)
#[derive(Clone, Debug, Serialize)]
pub struct TaskUpdate {
    pub id: Uuid,
    pub task_id: Uuid,
    pub kind: String,
    pub updated_by: Uuid,
    pub old_status: String,
    pub new_status: String,
    pub old_progress: i16,
    pub new_progress: i16,
    pub note: Option<String>,
    pub interim_result: Option<String>,
    pub result: Option<String>,
    pub created_at: DateTime<Utc>,
}

/// Bước 4: chi tiết công việc + thông tin sự kiện + thời điểm bắt đầu (từ bản cập nhật kind = start)
#[derive(Clone, Debug, Serialize)]
pub struct TaskDetail {
    #[serde(flatten)]
    pub task: EventTask,
    pub event_name: String,
    pub event_status: EventStatus,
    pub event_manager_id: Uuid,
    pub started_at: Option<DateTime<Utc>>,
    pub submitted_at: Option<DateTime<Utc>>,
    /// UC-12 bước 14 (T-305): người + thời điểm QLSK xác nhận hoàn thành
    pub confirmed_by: Option<Uuid>,
    pub confirmed_at: Option<DateTime<Utc>>,
}

/// Vấn đề / rủi ro (ERD A.33)
#[derive(Clone, Debug, Serialize)]
pub struct EventIssue {
    pub id: Uuid,
    pub event_id: Uuid,
    pub task_id: Option<Uuid>,
    pub title: String,
    pub description: Option<String>,
    pub severity: String,
    pub status: String,
    pub reported_by: Uuid,
    pub created_at: DateTime<Utc>,
}

/// Báo cáo nháp vừa tạo
#[derive(Clone, Debug, Serialize)]
pub struct TaskReport {
    pub report_id: Uuid,
    pub task_id: Uuid,
}

fn text(value: &Option<String>, field: &str, max: usize) -> Result<Option<String>, EventError> {
    let v = value.as_deref().map(str::trim).filter(|v| !v.is_empty());
    if v.is_some_and(|v| v.chars().count() > max) {
        return Err(EventError::Validation(format!("{field} tối đa {max} ký tự")));
    }
    Ok(v.map(str::to_owned))
}

/// Bước 7 / 8a: tiến độ 0–99 (100 chỉ khi Quản lý sự kiện xác nhận hoàn thành – Q-T304-5), nội dung đã thực hiện bắt buộc
pub fn validate_progress(input: &UpdateTaskProgress) -> Result<(i16, String, Option<String>), EventError> {
    if input.status.as_ref().is_some_and(|s| *s != TaskStatus::InProgress) {
        return Err(EventError::Validation(
            "Không đổi trạng thái công việc qua cập nhật tiến độ – dùng \"Bắt đầu thực hiện\" hoặc \"Gửi xác nhận hoàn thành\"".into(),
        ));
    }
    if !(0..=99).contains(&input.progress_percent) {
        return Err(EventError::Validation("Tiến độ từ 0 đến 99% (100% khi Quản lý sự kiện xác nhận hoàn thành)".into()));
    }
    let note = text(&input.note, "Nội dung đã thực hiện", 4000)?.ok_or_else(|| EventError::Validation("Vui lòng nhập nội dung đã thực hiện".into()))?;
    Ok((input.progress_percent, note, text(&input.interim_result, "Kết quả tạm thời", 4000)?))
}

/// Bước 8b4: nội dung vấn đề bắt buộc; nguyên nhân, nhu cầu hỗ trợ tùy chọn ⇒ (title, description) theo ERD A.33
pub fn validate_issue(input: &ReportIssueInput) -> Result<(String, Option<String>), EventError> {
    let content = text(&input.content, "Nội dung vấn đề", 200)?.ok_or_else(|| EventError::Validation("Vui lòng nhập nội dung vấn đề".into()))?;
    let cause = text(&input.cause, "Nguyên nhân", 2000)?;
    let support = text(&input.support_needed, "Nhu cầu hỗ trợ", 2000)?;
    let description = [cause.map(|c| format!("Nguyên nhân: {c}")), support.map(|s| format!("Nhu cầu hỗ trợ: {s}"))].into_iter().flatten().collect::<Vec<_>>().join("\n");
    Ok((content, (!description.is_empty()).then_some(description)))
}

/// Mặc định công việc cần minh chứng; QLSK bỏ chọn cho việc không cần
pub fn evidence_by_default() -> bool {
    true
}

/// Bước 10 / 10a: kết quả công việc + ít nhất 1 tệp minh chứng (Q-T304-2). Trả kết quả đã làm sạch hoặc danh sách thiếu.
/// `evidence_files` = None: công việc không cần minh chứng.
pub fn validate_submission(result: &Option<String>, evidence_files: Option<i64>) -> Result<String, EventError> {
    let result = text(result, "Kết quả công việc", 4000)?;
    let mut missing = Vec::new();
    if result.is_none() {
        missing.push("Kết quả công việc");
    }
    if evidence_files.is_some_and(|count| count < 1) {
        missing.push("Ít nhất 1 tệp minh chứng (tài liệu / hình ảnh)");
    }
    match result {
        Some(result) if missing.is_empty() => Ok(result),
        _ => Err(EventError::Validation(format!("Còn thiếu: {}", missing.join("; ")))),
    }
}

pub fn clean_optional(value: &Option<String>, field: &str, max: usize) -> Result<Option<String>, EventError> {
    text(value, field, max)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn execution_needs_confirmed_plan_and_completed_staffing() {
        assert!(task_execution_allowed(&EventStatus::InProgress, false));
        assert!(task_execution_allowed(&EventStatus::Assigned, true));
        assert!(!task_execution_allowed(&EventStatus::Assigned, false), "chưa hoàn tất phân công");
        for s in [EventStatus::New, EventStatus::Planning, EventStatus::Paused, EventStatus::Cancelled, EventStatus::Completed] {
            assert!(!task_execution_allowed(&s, true), "{s:?}");
        }
    }

    #[test]
    fn locked_tasks_reject_staff_writes() {
        assert!(task_locked(&TaskStatus::PendingReview));
        assert!(task_locked(&TaskStatus::Done));
        assert!(!task_locked(&TaskStatus::InProgress));
        assert!(!task_locked(&TaskStatus::Assigned));
    }

    #[test]
    fn progress_is_0_to_99_with_required_note_and_no_status_change() {
        let input = |status: Option<TaskStatus>, p: i16, note: Option<&str>| UpdateTaskProgress { status, progress_percent: p, note: note.map(Into::into), interim_result: Some("  ".into()) };
        assert_eq!(validate_progress(&input(None, 40, Some(" Lắp loa "))).unwrap(), (40, "Lắp loa".into(), None));
        assert!(validate_progress(&input(Some(TaskStatus::InProgress), 0, Some("x"))).is_ok());
        assert!(validate_progress(&input(Some(TaskStatus::Done), 100, Some("x"))).is_err(), "nhân viên không tự hoàn thành");
        assert!(validate_progress(&input(None, 100, Some("x"))).is_err());
        assert!(validate_progress(&input(None, -1, Some("x"))).is_err());
        assert!(validate_progress(&input(None, 10, Some("   "))).is_err());
    }

    #[test]
    fn issue_maps_to_erd_title_and_description() {
        let issue = ReportIssueInput { content: Some("Thiếu micro".into()), cause: Some("NCC giao trễ".into()), support_needed: Some("Mượn kho".into()) };
        assert_eq!(validate_issue(&issue).unwrap(), ("Thiếu micro".into(), Some("Nguyên nhân: NCC giao trễ\nNhu cầu hỗ trợ: Mượn kho".into())));
        assert_eq!(validate_issue(&ReportIssueInput { content: Some("x".into()), cause: None, support_needed: None }).unwrap().1, None);
        assert!(validate_issue(&ReportIssueInput { content: Some(" ".into()), cause: None, support_needed: None }).is_err());
        assert!(validate_issue(&ReportIssueInput { content: Some("a".repeat(201)), cause: None, support_needed: None }).is_err());
    }

    #[test]
    fn submission_lists_everything_missing() {
        assert_eq!(validate_submission(&Some(" Đã nghiệm thu ".into()), Some(1)).unwrap(), "Đã nghiệm thu");
        let both = validate_submission(&None, Some(0)).unwrap_err();
        assert_eq!(both, EventError::Validation("Còn thiếu: Kết quả công việc; Ít nhất 1 tệp minh chứng (tài liệu / hình ảnh)".into()));
        assert_eq!(validate_submission(&Some("Đã gọi điện xác nhận".into()), None).unwrap(), "Đã gọi điện xác nhận", "việc không cần minh chứng");
        assert!(matches!(validate_submission(&None, None), Err(EventError::Validation(m)) if m.contains("Kết quả") && !m.contains("minh chứng")));
        assert!(matches!(validate_submission(&Some("ok".into()), Some(0)), Err(EventError::Validation(m)) if m.contains("minh chứng") && !m.contains("Kết quả")));
    }
}
