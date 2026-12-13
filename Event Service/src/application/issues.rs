//! T-403 / UC-15: ghi nhận vấn đề và phương án xử lý. Quyền (Q-T403-4, PM duyệt 21/11/2026):
//! - QLSK phụ trách / Quản lý: xem toàn bộ, tạo trực tiếp, đổi mức độ, ghi lần xử lý, chuyển ghi chú công việc thành vấn đề.
//! - Thành viên đội: chỉ xem vấn đề mình đã báo. Khách: không thấy (sổ nội bộ).
//! - Sự kiện đã kết thúc / hủy: chỉ xem (409).
use super::operations::notify;
use super::*;

fn closed(status: &EventStatus) -> bool {
    matches!(status, EventStatus::Completed | EventStatus::Cancelled)
}

fn ensure_open(event: &Event) -> Result<(), EventError> {
    if closed(&event.status) {
        return Err(EventError::Locked("Sự kiện đã kết thúc – sổ vấn đề chỉ xem".into()));
    }
    Ok(())
}

fn issue_link(event_id: Uuid, issue_id: Uuid) -> String {
    format!("/app/events/{event_id}?tab=issues&issue={issue_id}")
}

/// Q-T403-5: vấn đề mức cao / nghiêm trọng do QLSK ghi nhận ⇒ báo Quản lý (theo quyền event.supervise)
fn escalation(event_name: String, actor_is_supervisor: bool) -> impl Fn(&Issue) -> Vec<OutboxEvent> {
    move |issue: &Issue| {
        if actor_is_supervisor || !issue_needs_escalation(&issue.severity) {
            return Vec::new();
        }
        vec![OutboxEvent::new("issue.created", "issue", issue.id).notify(NewNotification {
            recipient_id: None,
            recipient_permission: Some(perm::EVENT_SUPERVISE),
            title: format!("Vấn đề mức {} cần lưu ý", issue_severity_label(&issue.severity).to_lowercase()),
            body: Some(format!("{event_name}: {}", issue.title)),
            link: Some(issue_link(issue.event_id, issue.id)),
        })]
    }
}

impl EventUseCases {
    /// Người được xem vấn đề: quản lý sự kiện (mọi vấn đề) hoặc người đã báo; khách / người khác ⇒ 403 / 404
    async fn issue_view_access(&self, p: &Principal, issue: &Issue) -> Result<(Event, bool), EventError> {
        let (event, access) = self.event_access(p, issue.event_id).await?;
        if access.manage {
            return Ok((event, true));
        }
        if access.staff && issue.reported_by == p.user_id {
            return Ok((event, false));
        }
        Err(if access.staff { EventError::NotFound } else { EventError::Forbidden })
    }

    async fn ensure_issue_manager(&self, p: &Principal, issue_id: Uuid) -> Result<(Issue, Event), EventError> {
        let issue = self.repository.get_issue(issue_id).await?;
        let (event, manage) = self.issue_view_access(p, &issue).await?;
        if !manage {
            return Err(EventError::Forbidden);
        }
        Ok((issue, event))
    }

    pub async fn list_issues(&self, p: &Principal, event_id: Uuid, query: IssueQuery) -> Result<Vec<Issue>, EventError> {
        let (_, access) = self.event_access(p, event_id).await?;
        if !access.staff {
            return Err(EventError::Forbidden);
        }
        let status = query.status.filter(|s| matches!(s.as_str(), "resolved" | "unresolved"));
        let reporter = (!access.manage).then_some(p.user_id);
        self.repository.list_issues(event_id, reporter, status.as_deref()).await
    }

    pub async fn issue_detail(&self, p: &Principal, id: Uuid) -> Result<IssueDetail, EventError> {
        let issue = self.repository.get_issue(id).await?;
        self.issue_view_access(p, &issue).await?;
        let resolutions = self.repository.issue_resolutions(id).await?;
        let mut history = self.repository.status_history("issue", id).await?;
        history.reverse();
        Ok(IssueDetail { issue, resolutions, history })
    }

    /// UC-15: QLSK / Quản lý ghi nhận vấn đề trực tiếp (công việc liên quan – nếu có – phải thuộc sự kiện)
    pub async fn create_issue(&self, p: &Principal, event_id: Uuid, mut input: NewIssue) -> Result<Issue, EventError> {
        let (event, access) = self.event_access(p, event_id).await?;
        if !access.manage {
            return Err(EventError::Forbidden);
        }
        ensure_open(&event)?;
        clean_new_issue(&mut input)?;
        if let Some(task_id) = input.task_id {
            let belongs = self.repository.task_detail(task_id).await?.is_some_and(|d| d.task.event_id == event_id);
            if !belongs {
                return Err(EventError::Validation("Công việc không thuộc sự kiện này".into()));
            }
        }
        let announce = escalation(event.name.clone(), p.is_supervisor());
        self.repository.create_issue(event_id, p.user_id, input, &announce).await
    }

    pub async fn update_issue(&self, p: &Principal, id: Uuid, input: IssueUpdate) -> Result<Issue, EventError> {
        let (_, event) = self.ensure_issue_manager(p, id).await?;
        ensure_open(&event)?;
        if !ISSUE_SEVERITIES.contains(&input.severity.as_str()) {
            return Err(EventError::Validation("Mức độ phải là thấp, trung bình, cao hoặc nghiêm trọng".into()));
        }
        self.repository.update_issue_severity(id, p.user_id, &input.severity).await
    }

    /// UC-15 bước 6–13 / 12a: ghi nhận phương án + kết quả xử lý; báo người đã báo vấn đề (nếu không phải người ghi)
    pub async fn add_issue_resolution(&self, p: &Principal, id: Uuid, mut input: NewResolution) -> Result<Issue, EventError> {
        let (issue, event) = self.ensure_issue_manager(p, id).await?;
        ensure_open(&event)?;
        validate_resolution(&mut input, issue.created_at, chrono::Utc::now())?;
        let (actor, reporter, result) = (p.user_id, issue.reported_by, input.result.clone());
        let announce = move |saved: &Issue| {
            if reporter == actor {
                return Vec::new();
            }
            let body = format!("{} · {}", saved.title, if result == "resolved" { "Đã xử lý" } else { "Đang xử lý" });
            vec![OutboxEvent::new("issue.resolution", "issue", saved.id).notify(notify(reporter, "Vấn đề bạn báo đã được cập nhật xử lý", body, issue_link(saved.event_id, saved.id)))]
        };
        self.repository.add_issue_resolution(id, p.user_id, input, &announce).await
    }

    /// Chuyển ghi chú công việc loại vướng mắc / cần xác nhận thành vấn đề UC-15 (QLSK / Quản lý)
    pub async fn promote_task_note(&self, p: &Principal, note_id: Uuid, input: PromoteNote) -> Result<(Issue, TaskNote), EventError> {
        let note = self.repository.get_task_note(note_id).await?;
        let (event, access) = self.task_access(p, note.task_id).await?;
        if !access.manage {
            return Err(EventError::Forbidden);
        }
        ensure_open(&event)?;
        if !note_needs_resolution(&note.kind) {
            return Err(EventError::Validation("Chỉ chuyển được ghi chú loại vướng mắc hoặc cần xác nhận".into()));
        }
        if note.issue_id.is_some() {
            return Err(EventError::Locked("Ghi chú đã được chuyển thành vấn đề".into()));
        }
        let title = input.title.filter(|t| !t.trim().is_empty()).unwrap_or_else(|| note.content.chars().take(200).collect());
        let mut issue = NewIssue { title, description: Some(note.content.clone()), severity: input.severity, source: Some("staff_report".into()), task_id: Some(note.task_id) };
        clean_new_issue(&mut issue)?;
        let announce = escalation(event.name.clone(), p.is_supervisor());
        self.repository.promote_task_note(note_id, event.id, p.user_id, issue, &announce).await
    }
}
