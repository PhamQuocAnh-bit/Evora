//! UC-11 (T-304): nhân viên thực hiện và cập nhật công việc.
//! - Chỉ người được phân công ghi được; người khác ⇒ 404 (không lộ công việc tồn tại – chống IDOR).
//! - Sự kiện phải cho phép thực hiện (Q-T304-1) ⇒ khác 422; công việc chờ xác nhận / đã xong ⇒ 409.
//! - Thông báo QLSK (báo vấn đề, gửi xác nhận) ghi outbox CÙNG giao dịch (T-310).

use super::*;

impl EventUseCases {
    /// Công việc mà `p` được giao, hoặc NotFound (người được giao mới thấy để thao tác)
    async fn assigned_task(&self, p: &Principal, id: Uuid) -> Result<TaskDetail, EventError> {
        p.ensure_permission(perm::TASK_UPDATE).map_err(|_| EventError::NotFound)?;
        if !self.repository.is_task_assignee(id, p.user_id).await? {
            return Err(EventError::NotFound);
        }
        self.repository.task_detail(id).await?.ok_or(EventError::NotFound)
    }

    /// Điều kiện ghi chung: công việc chưa khóa (409) và sự kiện đang cho phép thực hiện (422)
    fn ensure_writable(detail: &TaskDetail, staffing_completed: bool) -> Result<(), EventError> {
        if task_locked(&detail.task.status) {
            return Err(EventError::Conflict);
        }
        if !task_execution_allowed(&detail.event_status, staffing_completed) {
            return Err(EventError::Validation(
                "Sự kiện chưa cho phép thực hiện công việc (kế hoạch chưa xác nhận, chưa hoàn tất phân công, hoặc sự kiện đang tạm dừng / đã kết thúc)".into(),
            ));
        }
        Ok(())
    }

    async fn writable_task(&self, p: &Principal, id: Uuid) -> Result<TaskDetail, EventError> {
        let detail = self.assigned_task(p, id).await?;
        let staffing_completed = self.repository.get_event(detail.task.event_id).await?.staffing_completed_at.is_some();
        Self::ensure_writable(&detail, staffing_completed)?;
        Ok(detail)
    }

    /// Bước 1–2: "Công việc của tôi"
    pub async fn my_tasks(&self, p: &Principal) -> Result<Vec<TaskDetail>, EventError> {
        p.ensure_permission(perm::TASK_UPDATE)?;
        self.repository.my_tasks(p.user_id).await
    }

    /// Bước 3–4: chi tiết công việc – người được giao, QLSK phụ trách hoặc Quản lý; khác ⇒ 404
    pub async fn task_detail(&self, p: &Principal, id: Uuid) -> Result<TaskDetail, EventError> {
        let detail = self.repository.task_detail(id).await?.ok_or(EventError::NotFound)?;
        if p.is_supervisor() || detail.event_manager_id == p.user_id || self.repository.is_task_assignee(id, p.user_id).await? {
            Ok(detail)
        } else {
            Err(EventError::NotFound)
        }
    }

    /// Lịch sử cập nhật (cùng quyền xem với chi tiết)
    pub async fn task_updates(&self, p: &Principal, id: Uuid) -> Result<Vec<TaskUpdate>, EventError> {
        self.task_detail(p, id).await?;
        self.repository.task_updates(id).await
    }

    /// Bước 5–6: "Bắt đầu thực hiện" – assigned → in_progress, ghi thời điểm bắt đầu. Không đổi trạng thái sự kiện.
    pub async fn start_task(&self, p: &Principal, id: Uuid, input: StartTaskInput) -> Result<EventTask, EventError> {
        let detail = self.writable_task(p, id).await?;
        if detail.task.status != TaskStatus::Assigned {
            return Err(EventError::Conflict);
        }
        let note = clean_optional(&input.note, "Ghi chú", 2000)?;
        self.repository.start_task(id, p.user_id, note, &no_outbox).await
    }

    /// Bước 7 / 8a: "Lưu cập nhật" – giữ in_progress
    pub async fn update_task_progress(&self, p: &Principal, id: Uuid, input: UpdateTaskProgress) -> Result<EventTask, EventError> {
        let detail = self.writable_task(p, id).await?;
        let (progress, note, interim) = validate_progress(&input)?;
        if detail.task.status != TaskStatus::InProgress {
            return Err(EventError::Conflict);
        }
        self.repository.progress_task(id, p.user_id, progress, note, interim).await
    }

    /// Bước 8b: "Báo vấn đề" – tạo event_issues, công việc giữ trạng thái, báo QLSK
    pub async fn report_task_issue(&self, p: &Principal, id: Uuid, input: ReportIssueInput) -> Result<EventIssue, EventError> {
        let detail = self.writable_task(p, id).await?;
        let (title, description) = validate_issue(&input)?;
        let (manager, task_title, event_name, event_id, actor) = (detail.event_manager_id, detail.task.title.clone(), detail.event_name.clone(), detail.task.event_id, p.user_id);
        let announce = move |issue: &EventIssue| {
            if manager == actor {
                return Vec::new();
            }
            vec![OutboxEvent::new("task.issue_reported", "task", id).notify(NewNotification {
                recipient_id: Some(manager),
                recipient_permission: None,
                title: "Công việc gặp vấn đề".into(),
                body: Some(format!("{task_title} · {event_name} – {}", issue.title)),
                link: Some(format!("/app/events/{event_id}")),
            })]
        };
        self.repository.report_task_issue(id, p.user_id, title, description, &announce).await
    }

    /// Bước 8: báo cáo kết quả nháp ⇒ `report_id` để tải minh chứng lên File Service (entity_type = task_progress)
    pub async fn create_task_report(&self, p: &Principal, id: Uuid, input: CreateReportInput) -> Result<TaskReport, EventError> {
        let detail = self.writable_task(p, id).await?;
        if detail.task.status != TaskStatus::InProgress {
            return Err(EventError::Conflict);
        }
        let result = clean_optional(&input.result, "Kết quả công việc", 4000)?;
        self.repository.create_task_report(id, p.user_id, result).await
    }

    /// Bước 9–13: "Gửi xác nhận hoàn thành" – kiểm kết quả + ≥ 1 minh chứng (10a), in_progress → pending_review, báo QLSK
    pub async fn submit_task(&self, p: &Principal, id: Uuid, input: SubmitCompletionInput) -> Result<EventTask, EventError> {
        let detail = self.writable_task(p, id).await?;
        if detail.task.status != TaskStatus::InProgress {
            return Err(EventError::Conflict);
        }
        let needs_evidence = detail.task.requires_evidence;
        if needs_evidence && input.report_id.is_none() {
            return Err(EventError::Validation("Còn thiếu: Báo cáo kết quả kèm minh chứng (report_id)".into()));
        }
        // Báo cáo phải của chính công việc này và do chính người gửi tạo
        if let Some(report_id) = input.report_id {
            if self.repository.task_report_author(id, report_id).await? != Some(p.user_id) {
                return Err(EventError::Validation("Báo cáo kết quả không thuộc công việc này".into()));
            }
        }
        // Fail-closed: không hỏi được File Service ⇒ 503, không gửi (PM Q-T304-2). Việc không cần minh chứng thì không hỏi.
        let evidence = match input.report_id {
            Some(report_id) if needs_evidence => Some(self.evidence.evidence_count(report_id).await?),
            _ => None,
        };
        let result = validate_submission(&input.result, evidence)?;
        // Không cần minh chứng thì có thể chưa có báo cáo nháp ⇒ tạo để kết quả vẫn nằm trong báo cáo
        let report_id = match input.report_id {
            Some(report_id) => report_id,
            None => self.repository.create_task_report(id, p.user_id, Some(result.clone())).await?.report_id,
        };
        let (manager, task_title, event_name, event_id, actor) = (detail.event_manager_id, detail.task.title.clone(), detail.event_name.clone(), detail.task.event_id, p.user_id);
        let announce = move |_: &EventTask| {
            if manager == actor {
                return Vec::new();
            }
            vec![OutboxEvent::new("task.submitted", "task", id).notify(NewNotification {
                recipient_id: Some(manager),
                recipient_permission: None,
                title: "Công việc chờ xác nhận hoàn thành".into(),
                body: Some(format!("{task_title} · {event_name}")),
                link: Some(format!("/app/events/{event_id}")),
            })]
        };
        self.repository.submit_task(id, p.user_id, report_id, result, &announce).await
    }


    /// Checklist cá nhân: chỉ người được giao công việc; mỗi người chỉ thấy / sửa dòng của mình
    pub async fn my_checklist(&self, p: &Principal, task_id: Uuid) -> Result<Vec<ChecklistItem>, EventError> {
        self.assigned_task(p, task_id).await?;
        self.repository.list_checklist(task_id, p.user_id).await
    }

    /// Chỉ người đang được giao, việc chưa khóa (chờ xác nhận / hoàn thành ⇒ 409) và sự kiện không tạm dừng / kết thúc.
    /// Cho phép chuẩn bị checklist từ trước khi sự kiện bắt đầu triển khai.
    async fn ensure_checklist_writable(&self, p: &Principal, task_id: Uuid) -> Result<(), EventError> {
        let detail = self.assigned_task(p, task_id).await?;
        if task_locked(&detail.task.status) {
            return Err(EventError::Conflict);
        }
        if matches!(detail.event_status, EventStatus::Paused | EventStatus::Completed | EventStatus::Cancelled) {
            return Err(EventError::Validation("Sự kiện đang tạm dừng hoặc đã kết thúc – không sửa được checklist".into()));
        }
        Ok(())
    }

    /// Dòng không phải của mình ⇒ 404; người đã được gỡ khỏi công việc ⇒ 404
    async fn ensure_checklist_item_writable(&self, p: &Principal, id: Uuid) -> Result<(), EventError> {
        let task_id = self.repository.checklist_task(id, p.user_id).await?.ok_or(EventError::NotFound)?;
        self.ensure_checklist_writable(p, task_id).await
    }

    pub async fn add_checklist_item(&self, p: &Principal, task_id: Uuid, input: ChecklistInput) -> Result<ChecklistItem, EventError> {
        self.ensure_checklist_writable(p, task_id).await?;
        let content = clean_checklist_content(input.content.as_deref().unwrap_or_default())?;
        if self.repository.list_checklist(task_id, p.user_id).await?.len() >= CHECKLIST_MAX_ITEMS {
            return Err(EventError::Validation(format!("Mỗi công việc tối đa {CHECKLIST_MAX_ITEMS} dòng checklist")));
        }
        self.repository.add_checklist_item(task_id, p.user_id, &content).await
    }

    /// Sửa nội dung / tích hoàn thành – dòng không phải của mình ⇒ 404
    pub async fn update_checklist_item(&self, p: &Principal, id: Uuid, input: ChecklistInput) -> Result<ChecklistItem, EventError> {
        self.ensure_checklist_item_writable(p, id).await?;
        let content = input.content.as_deref().map(clean_checklist_content).transpose()?;
        self.repository.update_checklist_item(id, p.user_id, content.as_deref(), input.is_done).await?.ok_or(EventError::NotFound)
    }

    pub async fn delete_checklist_item(&self, p: &Principal, id: Uuid) -> Result<(), EventError> {
        self.ensure_checklist_item_writable(p, id).await?;
        if self.repository.delete_checklist_item(id, p.user_id).await? { Ok(()) } else { Err(EventError::NotFound) }
    }
}
