//! UC-12 (T-305): Quản lý sự kiện theo dõi tiến độ, xác nhận hoàn thành / yêu cầu làm lại, nhắc nhở, gia hạn, phân công lại,
//! trễ hạn (tính khi đọc – Q-T305-1). Luật thuần, không I/O.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{EventError, EventTask, PlanPhase, TaskStatus};

/// UC-12 7b1–7b2 (PM): quá hạn và chưa done / chưa chờ xác nhận ⇒ hiển thị "Trễ hạn" (không đổi cột status – lệch ERD ghi ERD-CHANGES)
pub fn task_is_overdue(due: Option<DateTime<Utc>>, status: &TaskStatus, now: DateTime<Utc>) -> bool {
    due.is_some_and(|due| due < now) && !matches!(status, TaskStatus::Done | TaskStatus::PendingReview)
}

/// Trạng thái hiển thị: "overdue" khi trễ hạn, ngược lại đúng trạng thái lưu
pub fn task_display_status(due: Option<DateTime<Utc>>, status: &TaskStatus, now: DateTime<Utc>) -> &'static str {
    if task_is_overdue(due, status, now) {
        return "overdue";
    }
    match status {
        TaskStatus::Todo => "todo",
        TaskStatus::Assigned => "assigned",
        TaskStatus::InProgress => "in_progress",
        TaskStatus::PendingReview => "pending_review",
        TaskStatus::Issue => "issue",
        TaskStatus::Done => "done",
    }
}

/// Bước 13 / 12a2–12a4
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TaskReviewDecision {
    Approve,
    RequestRevision,
}

#[derive(Clone, Debug, Deserialize)]
pub struct TaskReviewInput {
    pub decision: TaskReviewDecision,
    pub note: Option<String>,
    /// 12a3: các nội dung cần bổ sung / chỉnh sửa
    #[serde(default)]
    pub items: Vec<String>,
}

/// 7a: "Gửi nhắc nhở"
#[derive(Clone, Debug, Default, Deserialize)]
pub struct TaskReminderInput {
    pub note: Option<String>,
}

/// 7b5: điều chỉnh thời hạn
#[derive(Clone, Debug, Deserialize)]
pub struct TaskDueDateInput {
    pub due_date: DateTime<Utc>,
    pub reason: Option<String>,
}

/// 7b5: phân công lại một người (Q-T305-4)
#[derive(Clone, Debug, Deserialize)]
pub struct TaskReassignInput {
    pub from_user_id: Uuid,
    pub to_user_id: Uuid,
    pub reason: Option<String>,
}

fn required(value: &Option<String>, field: &str, max: usize) -> Result<String, EventError> {
    let v = value.as_deref().map(str::trim).filter(|v| !v.is_empty()).ok_or_else(|| EventError::Validation(format!("Vui lòng nhập {field}")))?;
    if v.chars().count() > max {
        return Err(EventError::Validation(format!("{field} tối đa {max} ký tự")));
    }
    Ok(v.to_owned())
}

/// Ghi chú lưu vào lịch sử. Xác nhận: ghi chú tùy chọn. Yêu cầu làm lại: lý do bắt buộc + các mục (mỗi mục 1 dòng "- …").
pub fn task_review_note(input: &TaskReviewInput) -> Result<Option<String>, EventError> {
    match input.decision {
        TaskReviewDecision::Approve => {
            let note = input.note.as_deref().map(str::trim).filter(|n| !n.is_empty());
            if note.is_some_and(|n| n.chars().count() > 2000) {
                return Err(EventError::Validation("Ghi chú tối đa 2000 ký tự".into()));
            }
            Ok(note.map(str::to_owned))
        }
        TaskReviewDecision::RequestRevision => {
            let reason = required(&input.note, "nội dung cần bổ sung / chỉnh sửa", 2000)?;
            let items: Vec<String> = input.items.iter().map(|i| i.trim()).filter(|i| !i.is_empty()).map(str::to_owned).collect();
            if items.len() > 30 || items.iter().any(|i| i.chars().count() > 500) {
                return Err(EventError::Validation("Tối đa 30 mục, mỗi mục 500 ký tự".into()));
            }
            Ok(Some(if items.is_empty() { reason } else { format!("{reason}\n{}", items.iter().map(|i| format!("- {i}")).collect::<Vec<_>>().join("\n")) }))
        }
    }
}

pub fn reason(value: &Option<String>, field: &str) -> Result<String, EventError> {
    required(value, field, 2000)
}

/// Hạn mới phải ở tương lai
pub fn validate_due_date(due: DateTime<Utc>, now: DateTime<Utc>) -> Result<(), EventError> {
    if due <= now {
        return Err(EventError::Validation("Thời hạn mới phải sau thời điểm hiện tại".into()));
    }
    Ok(())
}

/// Bước 4 + 16: tiến độ theo giai đoạn và toàn sự kiện (Q-T305-2 – trung bình progress, done = 100, tính khi đọc)
#[derive(Clone, Debug, Serialize)]
pub struct PhaseProgress {
    pub id: Option<Uuid>,
    pub name: String,
    pub planned_start_at: Option<DateTime<Utc>>,
    pub planned_end_at: Option<DateTime<Utc>>,
    pub percent: i16,
    pub task_count: usize,
    pub done: usize,
    pub overdue: usize,
    pub tasks: Vec<EventTask>,
}

#[derive(Clone, Debug, Serialize)]
pub struct EventProgress {
    pub event_id: Uuid,
    pub overall_percent: i16,
    pub task_count: usize,
    pub done: usize,
    pub pending_review: usize,
    pub in_progress: usize,
    pub overdue: usize,
    pub phases: Vec<PhaseProgress>,
}

fn percent(tasks: &[EventTask]) -> i16 {
    if tasks.is_empty() {
        return 0;
    }
    let total: i64 = tasks.iter().map(|t| if t.status == TaskStatus::Done { 100 } else { i64::from(t.progress_percent.clamp(0, 100)) }).sum();
    ((total as f64 / tasks.len() as f64).round()) as i16
}

/// Gom công việc theo giai đoạn (theo thứ tự giai đoạn); công việc không thuộc giai đoạn nào vào nhóm "Khác"
pub fn event_progress(event_id: Uuid, phases: &[PlanPhase], tasks: Vec<EventTask>) -> EventProgress {
    let count = |list: &[EventTask], s: TaskStatus| list.iter().filter(|t| t.status == s).count();
    let overdue = |list: &[EventTask]| list.iter().filter(|t| t.is_overdue).count();
    let mut sorted: Vec<&PlanPhase> = phases.iter().collect();
    sorted.sort_by_key(|p| (p.sort_order, p.planned_start_at));
    let mut groups: Vec<PhaseProgress> = Vec::new();
    for phase in sorted {
        let list: Vec<EventTask> = tasks.iter().filter(|t| t.phase_id == Some(phase.id)).cloned().collect();
        groups.push(PhaseProgress { id: Some(phase.id), name: phase.name.clone(), planned_start_at: phase.planned_start_at, planned_end_at: phase.planned_end_at, percent: percent(&list), task_count: list.len(), done: count(&list, TaskStatus::Done), overdue: overdue(&list), tasks: list });
    }
    let others: Vec<EventTask> = tasks.iter().filter(|t| !t.phase_id.is_some_and(|id| phases.iter().any(|p| p.id == id))).cloned().collect();
    if !others.is_empty() {
        groups.push(PhaseProgress { id: None, name: "Khác".into(), planned_start_at: None, planned_end_at: None, percent: percent(&others), task_count: others.len(), done: count(&others, TaskStatus::Done), overdue: overdue(&others), tasks: others });
    }
    EventProgress {
        event_id,
        overall_percent: percent(&tasks),
        task_count: tasks.len(),
        done: count(&tasks, TaskStatus::Done),
        pending_review: count(&tasks, TaskStatus::PendingReview),
        in_progress: count(&tasks, TaskStatus::InProgress),
        overdue: overdue(&tasks),
        phases: groups,
    }
}

/// Công việc vừa quá hạn chưa được báo (job nền – 7b3)
#[derive(Clone, Debug)]
pub struct OverdueTask {
    pub task_id: Uuid,
    pub title: String,
    pub event_id: Uuid,
    pub event_name: String,
    pub event_manager_id: Uuid,
    pub due_date: DateTime<Utc>,
}

#[cfg(test)]
#[path = "task_tracking_tests.rs"]
mod tests;
