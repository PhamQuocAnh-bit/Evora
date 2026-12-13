//! T-403 / UC-15: ghi nhận vấn đề / rủi ro và phương án xử lý (ERD A.33 `event_issues`, A.34 `issue_resolutions`).
//! PM duyệt Q-T403-1..5 (21/11/2026): nguồn thông tin; người thực hiện / thời điểm / ghi chú của lần xử lý; cho mở lại;
//! QLSK phụ trách + Quản lý ghi, nhân viên xem vấn đề mình báo, khách không thấy; thông báo người báo + Quản lý (mức cao).
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{EventError, StatusHistory};

pub const ISSUE_SOURCES: [&str; 5] = ["staff_report", "customer", "manager", "supplier", "other"];
pub const ISSUE_SEVERITIES: [&str; 4] = ["low", "medium", "high", "critical"];

pub fn issue_severity_label(severity: &str) -> &'static str {
    match severity {
        "low" => "Thấp",
        "medium" => "Trung bình",
        "high" => "Cao",
        "critical" => "Nghiêm trọng",
        _ => "Không rõ",
    }
}

/// Mức cao / nghiêm trọng ⇒ báo Quản lý (UC-12 7b7 "Lead báo cáo vấn đề cho Quản lý")
pub fn issue_needs_escalation(severity: &str) -> bool {
    matches!(severity, "high" | "critical")
}

/// UC-15 bước 12 / 12a (+ Q-T403-3 mở lại): kết quả "Đã xử lý" ⇒ resolved; "Đang xử lý" ⇒ unresolved
pub fn issue_status_after(result: &str) -> &'static str {
    if result == "resolved" { "resolved" } else { "unresolved" }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Issue {
    pub id: Uuid,
    pub event_id: Uuid,
    pub task_id: Option<Uuid>,
    pub task_title: Option<String>,
    pub title: String,
    pub description: Option<String>,
    pub severity: String,
    pub source: String,
    pub status: String,
    pub reported_by: Uuid,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub resolution_count: i64,
    pub last_result: Option<String>,
    pub last_handled_at: Option<DateTime<Utc>>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct IssueResolution {
    pub id: Uuid,
    pub issue_id: Uuid,
    pub solution: String,
    pub result: String,
    pub performer: Option<String>,
    pub handled_at: DateTime<Utc>,
    pub note: Option<String>,
    pub recorded_by: Uuid,
    pub created_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Serialize)]
pub struct IssueDetail {
    #[serde(flatten)]
    pub issue: Issue,
    pub resolutions: Vec<IssueResolution>,
    pub history: Vec<StatusHistory>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct IssueQuery {
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct NewIssue {
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub severity: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub task_id: Option<Uuid>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct IssueUpdate {
    pub severity: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct NewResolution {
    #[serde(default)]
    pub solution: String,
    #[serde(default)]
    pub result: String,
    #[serde(default)]
    pub performer: Option<String>,
    #[serde(default)]
    pub handled_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub note: Option<String>,
}

/// Chuyển ghi chú công việc (vướng mắc / cần xác nhận) thành vấn đề UC-15
#[derive(Clone, Debug, Default, Deserialize)]
pub struct PromoteNote {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub severity: Option<String>,
}

fn trim_opt(value: Option<String>, max: usize) -> Option<String> {
    value.map(|v| v.trim().chars().take(max).collect::<String>()).filter(|v| !v.is_empty())
}

/// Chuẩn hóa vấn đề tạo trực tiếp: tiêu đề bắt buộc, mức độ / nguồn trong danh mục (mặc định trung bình / QLSK ghi nhận)
pub fn clean_new_issue(input: &mut NewIssue) -> Result<(), EventError> {
    input.title = input.title.trim().to_owned();
    if input.title.is_empty() || input.title.chars().count() > 200 {
        return Err(EventError::Validation("Nội dung vấn đề bắt buộc, tối đa 200 ký tự".into()));
    }
    input.description = trim_opt(input.description.take(), 4000);
    let severity = input.severity.get_or_insert_with(|| "medium".into());
    if !ISSUE_SEVERITIES.contains(&severity.as_str()) {
        return Err(EventError::Validation("Mức độ phải là thấp, trung bình, cao hoặc nghiêm trọng".into()));
    }
    let source = input.source.get_or_insert_with(|| "manager".into());
    if !ISSUE_SOURCES.contains(&source.as_str()) {
        return Err(EventError::Validation("Nguồn thông tin không hợp lệ".into()));
    }
    Ok(())
}

/// UC-15 bước 10: 10a thiếu trường (liệt kê); 10b thời điểm xử lý trước lúc ghi nhận vấn đề hoặc sau hiện tại
pub fn validate_resolution(input: &mut NewResolution, issue_created: DateTime<Utc>, now: DateTime<Utc>) -> Result<DateTime<Utc>, EventError> {
    input.solution = input.solution.trim().to_owned();
    input.performer = trim_opt(input.performer.take(), 200);
    input.note = trim_opt(input.note.take(), 2000);
    let mut missing = Vec::new();
    if input.solution.is_empty() {
        missing.push("Phương án xử lý");
    }
    if !matches!(input.result.as_str(), "resolved" | "in_progress") {
        missing.push("Kết quả xử lý (Đã xử lý / Đang xử lý)");
    }
    if input.handled_at.is_none() {
        missing.push("Thời điểm xử lý");
    }
    if !missing.is_empty() {
        return Err(EventError::Validation(format!("Còn thiếu: {}", missing.join("; "))));
    }
    if input.solution.chars().count() > 4000 {
        return Err(EventError::Validation("Phương án xử lý tối đa 4000 ký tự".into()));
    }
    let handled = input.handled_at.unwrap_or(now);
    // Cho lệch đồng hồ máy khách tối đa 5 phút
    if handled < issue_created - Duration::minutes(5) || handled > now + Duration::minutes(5) {
        return Err(EventError::Validation("Thời điểm xử lý không hợp lệ: phải sau lúc ghi nhận vấn đề và không muộn hơn hiện tại".into()));
    }
    Ok(handled)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn resolution(solution: &str, result: &str, at: Option<DateTime<Utc>>) -> NewResolution {
        NewResolution { solution: solution.into(), result: result.into(), performer: Some("  Tổ kỹ thuật ".into()), handled_at: at, note: Some("   ".into()) }
    }

    #[test]
    fn resolution_lists_missing_fields_and_checks_time_window() {
        let now = Utc::now();
        let created = now - Duration::days(2);
        let err = validate_resolution(&mut resolution("", "x", None), created, now).unwrap_err();
        let EventError::Validation(message) = err else { panic!("validation") };
        assert!(message.contains("Phương án") && message.contains("Kết quả") && message.contains("Thời điểm"));
        assert!(validate_resolution(&mut resolution("Đổi loa", "resolved", Some(created - Duration::hours(1))), created, now).is_err());
        assert!(validate_resolution(&mut resolution("Đổi loa", "resolved", Some(now + Duration::hours(1))), created, now).is_err());
        let mut ok = resolution(" Đổi loa ", "in_progress", Some(now - Duration::hours(1)));
        assert!(validate_resolution(&mut ok, created, now).is_ok());
        assert_eq!(ok.solution, "Đổi loa");
        assert_eq!(ok.performer.as_deref(), Some("Tổ kỹ thuật"));
        assert!(ok.note.is_none());
    }

    #[test]
    fn result_drives_status_and_reopen() {
        assert_eq!(issue_status_after("resolved"), "resolved");
        assert_eq!(issue_status_after("in_progress"), "unresolved");
        assert!(issue_needs_escalation("critical") && !issue_needs_escalation("medium"));
    }

    #[test]
    fn new_issue_defaults_and_rejects_unknown_values() {
        let mut input = NewIssue { title: "  Mưa lớn ".into(), description: None, severity: None, source: None, task_id: None };
        clean_new_issue(&mut input).unwrap();
        assert_eq!((input.title.as_str(), input.severity.as_deref(), input.source.as_deref()), ("Mưa lớn", Some("medium"), Some("manager")));
        let mut bad = NewIssue { title: "x".into(), description: None, severity: Some("urgent".into()), source: None, task_id: None };
        assert!(clean_new_issue(&mut bad).is_err());
        let mut bad_source = NewIssue { title: "x".into(), description: None, severity: None, source: Some("press".into()), task_id: None };
        assert!(clean_new_issue(&mut bad_source).is_err());
        let mut empty = NewIssue { title: "  ".into(), description: None, severity: None, source: None, task_id: None };
        assert!(clean_new_issue(&mut empty).is_err());
    }
}
