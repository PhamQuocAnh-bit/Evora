//! Góp ý của khách hàng trong từng công việc đang thực hiện và câu trả lời của người quản lý sự kiện. Chỉ thêm.
use super::*;
use chrono::{DateTime, Utc};

pub const COMMENT_MAX_CHARS: usize = 2000;
pub const COMMENT_MAX_FILES: usize = 5;

#[derive(Debug, Clone, Serialize)]
pub struct TaskComment {
    pub id: Uuid,
    pub task_id: Uuid,
    pub sender_id: Uuid,
    /// customer | manager | event_manager (vai trò lúc gửi)
    pub sender_role: String,
    pub content: String,
    pub file_ids: Vec<Uuid>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct NewTaskComment {
    #[serde(default)]
    pub content: String,
    #[serde(default)]
    pub file_ids: Vec<Uuid>,
}

/// Các góp ý của một công việc kèm việc người xem có gửi được không (`closed_reason` giải thích khi không)
#[derive(Debug, Serialize)]
pub struct TaskCommentThread {
    pub task_id: Uuid,
    pub can_post: bool,
    pub closed_reason: Option<&'static str>,
    pub comments: Vec<TaskComment>,
}

/// Bỏ khoảng trắng thừa, chặn góp ý rỗng / quá dài / quá nhiều tệp
pub fn clean_comment(input: NewTaskComment) -> Result<NewTaskComment, EventError> {
    let content = input.content.trim().to_owned();
    let mut file_ids: Vec<Uuid> = Vec::new();
    for id in input.file_ids {
        if !file_ids.contains(&id) {
            file_ids.push(id);
        }
    }
    if content.is_empty() && file_ids.is_empty() {
        return Err(EventError::Validation("Vui lòng nhập nội dung hoặc chọn tệp để gửi".into()));
    }
    if content.chars().count() > COMMENT_MAX_CHARS {
        return Err(EventError::Validation(format!("Nội dung tối đa {COMMENT_MAX_CHARS} ký tự")));
    }
    if file_ids.len() > COMMENT_MAX_FILES {
        return Err(EventError::Validation(format!("Mỗi góp ý gửi tối đa {COMMENT_MAX_FILES} tệp")));
    }
    Ok(NewTaskComment { content, file_ids })
}

/// Chỉ góp ý được khi công việc đang thực hiện (gồm đang có vấn đề, chờ xác nhận hoàn thành) và sự kiện đang chạy
pub fn comments_closed(event: &EventStatus, task: &TaskStatus) -> Option<&'static str> {
    match (event, task) {
        (EventStatus::Completed, _) => Some("Sự kiện đã kết thúc – chỉ xem lại nội dung đã góp ý."),
        (EventStatus::Cancelled, _) => Some("Sự kiện đã hủy – chỉ xem lại nội dung đã góp ý."),
        (_, TaskStatus::Done) => Some("Công việc đã hoàn thành – chỉ xem lại nội dung đã góp ý."),
        (_, TaskStatus::Todo | TaskStatus::Assigned) => Some("Công việc chưa bắt đầu – góp ý được khi công việc đang thực hiện."),
        (EventStatus::Paused, _) => Some("Sự kiện đang tạm dừng – góp ý được khi sự kiện tiếp tục."),
        _ => None,
    }
}

/// Dòng tóm tắt trên chuông thông báo
pub fn comment_preview(comment: &TaskComment) -> String {
    const MAX: usize = 120;
    if comment.content.is_empty() {
        return format!("Đã gửi {} tệp đính kèm", comment.file_ids.len());
    }
    let line = comment.content.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() <= MAX { line } else { format!("{}…", line.chars().take(MAX).collect::<String>().trim_end()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn comment(content: &str, files: usize) -> TaskComment {
        TaskComment { id: Uuid::nil(), task_id: Uuid::nil(), sender_id: Uuid::nil(), sender_role: "customer".into(), content: content.into(), file_ids: vec![Uuid::nil(); files], created_at: Utc::now() }
    }

    #[test]
    fn comment_needs_text_or_file_within_limits() {
        let new = |content: &str, files: Vec<Uuid>| clean_comment(NewTaskComment { content: content.into(), file_ids: files });
        assert!(new("   ", vec![]).is_err());
        assert_eq!(new("  Xin chào \n", vec![]).unwrap().content, "Xin chào");
        assert_eq!(new("", vec![Uuid::nil(), Uuid::nil()]).unwrap().file_ids.len(), 1);
        assert!(new(&"ă".repeat(COMMENT_MAX_CHARS), vec![]).is_ok());
        assert!(new(&"ă".repeat(COMMENT_MAX_CHARS + 1), vec![]).is_err());
        assert!(new("a", (0..6).map(Uuid::from_u128).collect()).is_err());
    }

    #[test]
    fn only_work_in_progress_takes_comments() {
        use EventStatus::{Assigned, Cancelled, Completed, InProgress, Paused};
        for task in [TaskStatus::InProgress, TaskStatus::PendingReview, TaskStatus::Issue] {
            assert!(comments_closed(&InProgress, &task).is_none());
            assert!(comments_closed(&Assigned, &task).is_none());
            for event in [Paused, Completed, Cancelled] {
                assert!(comments_closed(&event, &task).is_some());
            }
        }
        for task in [TaskStatus::Todo, TaskStatus::Assigned, TaskStatus::Done] {
            assert!(comments_closed(&InProgress, &task).is_some());
        }
    }

    #[test]
    fn preview_is_one_short_line() {
        assert_eq!(comment_preview(&comment("Cho tôi\n\nxem  mẫu", 1)), "Cho tôi xem mẫu");
        assert_eq!(comment_preview(&comment("", 2)), "Đã gửi 2 tệp đính kèm");
        assert_eq!(comment_preview(&comment(&"a".repeat(200), 0)).chars().count(), 121);
    }
}
