//! UC-12 (T-305): Quản lý sự kiện theo dõi tiến độ và xác nhận hoàn thành công việc.
//! - Chỉ QLSK phụ trách sự kiện hoặc Quản lý (event.supervise); người khác ⇒ 404 (không lộ).
//! - Điều kiện sự kiện thống nhất T-304 Q-T304-1 (assigned đã hoàn tất phân công, hoặc in_progress) ⇒ khác 422.
//! - Mọi thao tác ghi lịch sử kèm lý do và thông báo qua outbox (cùng giao dịch).

use super::*;

impl EventUseCases {
    /// Công việc thuộc sự kiện do `p` phụ trách (hoặc `p` là Quản lý), kèm sự kiện – khác ⇒ NotFound
    async fn managed_task(&self, p: &Principal, id: Uuid) -> Result<(TaskDetail, Event), EventError> {
        let detail = self.repository.task_detail(id).await?.ok_or(EventError::NotFound)?;
        if !(p.is_supervisor() || (detail.event_manager_id == p.user_id && p.has_permission(perm::EVENT_MANAGE))) {
            return Err(EventError::NotFound);
        }
        let event = self.repository.get_event(detail.task.event_id).await?;
        if !task_execution_allowed(&event.status, event.staffing_completed_at.is_some()) {
            return Err(EventError::Validation("Sự kiện chưa ở giai đoạn thực hiện (kế hoạch chưa xác nhận, chưa hoàn tất phân công, hoặc đang tạm dừng / đã kết thúc)".into()));
        }
        Ok((detail, event))
    }

    /// Thông báo tới người thực hiện (trừ chính người thao tác)
    fn notify_assignees(event_type: &'static str, task: &EventTask, recipients: &[Uuid], actor: Uuid, title: &str, body: String, link: String) -> Vec<OutboxEvent> {
        let mut outbox = OutboxEvent::new(event_type, "task", task.id);
        for user in recipients.iter().filter(|u| **u != actor) {
            outbox = outbox.notify(NewNotification { recipient_id: Some(*user), recipient_permission: None, title: title.into(), body: Some(body.clone()), link: Some(link.clone()) });
        }
        vec![outbox]
    }

    /// Bước 1–4, 7, 16: tiến độ theo giai đoạn + tổng thể của sự kiện
    pub async fn event_progress(&self, p: &Principal, event_id: Uuid) -> Result<EventProgress, EventError> {
        // Không có sự kiện ⇒ NotFound (db_error map RowNotFound); lỗi CSDL khác giữ nguyên ⇒ 500 (Tester T-305 MINOR)
        let event = self.repository.get_event(event_id).await?;
        if !(p.is_supervisor() || (event.event_manager_id == p.user_id && p.has_permission(perm::EVENT_MANAGE))) {
            return Err(EventError::NotFound);
        }
        let phases = self.repository.list_plan_phases(event_id).await?;
        let tasks = self.repository.list_tasks(event_id, p.user_id, true).await?;
        Ok(event_progress(event_id, &phases, tasks))
    }

    /// Bước 9–15 / 12a: xác nhận hoàn thành hoặc yêu cầu bổ sung / chỉnh sửa
    pub async fn review_task(&self, p: &Principal, id: Uuid, input: TaskReviewInput) -> Result<EventTask, EventError> {
        let (detail, _) = self.managed_task(p, id).await?;
        if detail.task.status != TaskStatus::PendingReview {
            return Err(EventError::Conflict);
        }
        let note = task_review_note(&input)?;
        let approve = input.decision == TaskReviewDecision::Approve;
        if approve && detail.task.requires_evidence {
            // 10a: phải xem được kết quả + minh chứng mới xác nhận – không hỏi được File ⇒ 503, giữ pending_review
            let report = self.repository.latest_task_report(id).await?.ok_or_else(|| EventError::Validation("Công việc chưa có báo cáo kết quả kèm minh chứng".into()))?;
            if self.evidence.evidence_count(report).await? < 1 {
                return Err(EventError::Validation("Minh chứng của công việc không còn (đã bị xóa) – yêu cầu nhân viên bổ sung".into()));
            }
        }
        let (assignees, actor, title, event_name) = (detail.task.assignee_ids.clone(), p.user_id, detail.task.title.clone(), detail.event_name.clone());
        let reason = note.clone().unwrap_or_default();
        let announce = move |task: &EventTask| {
            if approve {
                Self::notify_assignees("task.approved", task, &assignees, actor, "Công việc đã được xác nhận hoàn thành", format!("{title} · {event_name}"), format!("/app/my-tasks?task={}", task.id))
            } else {
                Self::notify_assignees("task.revision_requested", task, &assignees, actor, "Công việc cần bổ sung / chỉnh sửa", format!("{title} · {event_name} – {reason}"), format!("/app/my-tasks?task={}", task.id))
            }
        };
        self.repository.review_task(id, p.user_id, approve, note, &announce).await
    }

    /// 7a: gửi nhắc nhở (cũng dùng cho 7b5 "yêu cầu nhân viên tiếp tục thực hiện")
    pub async fn remind_task(&self, p: &Principal, id: Uuid, input: TaskReminderInput) -> Result<EventTask, EventError> {
        let (detail, _) = self.managed_task(p, id).await?;
        if !matches!(detail.task.status, TaskStatus::Assigned | TaskStatus::InProgress) {
            return Err(EventError::Conflict);
        }
        let note = clean_optional(&input.note, "Nội dung nhắc nhở", 2000)?;
        let (assignees, actor, title, event_name) = (detail.task.assignee_ids.clone(), p.user_id, detail.task.title.clone(), detail.event_name.clone());
        let message = note.clone().unwrap_or_else(|| "Vui lòng cập nhật tiến độ công việc".into());
        let announce = move |task: &EventTask| Self::notify_assignees("task.reminded", task, &assignees, actor, "Nhắc nhở tiến độ công việc", format!("{title} · {event_name} – {message}"), format!("/app/my-tasks?task={}", task.id));
        self.repository.remind_task(id, p.user_id, note, &announce).await
    }

    /// 7b5: điều chỉnh thời hạn (hết trễ nếu hạn mới ở tương lai; trễ lại sẽ được báo lại)
    pub async fn change_task_due(&self, p: &Principal, id: Uuid, input: TaskDueDateInput) -> Result<EventTask, EventError> {
        let (detail, _) = self.managed_task(p, id).await?;
        if detail.task.status == TaskStatus::Done {
            return Err(EventError::Conflict);
        }
        validate_due_date(input.due_date, chrono::Utc::now())?;
        let why = reason(&input.reason, "lý do điều chỉnh thời hạn")?;
        let (assignees, actor, title, event_name) = (detail.task.assignee_ids.clone(), p.user_id, detail.task.title.clone(), detail.event_name.clone());
        let due = (input.due_date + chrono::Duration::hours(7)).format("%H:%M %d/%m/%Y").to_string();
        let announce = move |task: &EventTask| Self::notify_assignees("task.due_changed", task, &assignees, actor, "Thời hạn công việc đã thay đổi", format!("{title} · {event_name} – hạn mới {due}"), format!("/app/my-tasks?task={}", task.id));
        self.repository.change_task_due(id, p.user_id, input.due_date, why, &announce).await
    }

    /// 7b5: phân công lại một người (Q-T305-4) – người mới phải là event_staff đang hoạt động (fail-closed)
    pub async fn reassign_task(&self, p: &Principal, id: Uuid, input: TaskReassignInput) -> Result<EventTask, EventError> {
        let (detail, _) = self.managed_task(p, id).await?;
        if matches!(detail.task.status, TaskStatus::PendingReview | TaskStatus::Done) {
            return Err(EventError::Conflict);
        }
        if input.from_user_id == input.to_user_id {
            return Err(EventError::Validation("Người được giao mới phải khác người hiện tại".into()));
        }
        let why = reason(&input.reason, "lý do phân công lại")?;
        ensure_event_staff(self.company.staff_roles(input.to_user_id).await?.as_deref())?;
        let (from, to, actor, title, event_name) = (input.from_user_id, input.to_user_id, p.user_id, detail.task.title.clone(), detail.event_name.clone());
        let announce = move |task: &EventTask| {
            let mut out = Self::notify_assignees("task.reassigned", task, &[to], actor, "Bạn được phân công công việc", format!("{title} · {event_name}"), format!("/app/my-tasks?task={}", task.id));
            out.extend(Self::notify_assignees("task.unassigned", task, &[from], actor, "Công việc đã được giao cho người khác", format!("{title} · {event_name}"), "/app/my-tasks".into()));
            out
        };
        self.repository.reassign_task(id, p.user_id, from, to, why, &announce).await
    }

    /// Job 7b1–7b3 (OVERDUE_SCAN_SECONDS): báo QLSK công việc trễ hạn – đúng 1 lần cho mỗi hạn. Trả số công việc đã báo.
    pub async fn notify_overdue_tasks(&self) -> Result<usize, EventError> {
        let mut notified = 0;
        for item in self.repository.overdue_unnotified(200).await? {
            let announce = |t: &OverdueTask| {
                vec![OutboxEvent::new("task.overdue", "task", t.task_id).notify(NewNotification {
                    recipient_id: Some(t.event_manager_id),
                    recipient_permission: None,
                    title: "Công việc trễ hạn".into(),
                    body: Some(format!("{} · {} – hạn {}", t.title, t.event_name, (t.due_date + chrono::Duration::hours(7)).format("%H:%M %d/%m/%Y"))),
                    link: Some(format!("/app/events/{}", t.event_id)),
                })]
            };
            if self.repository.mark_overdue_notified(&item, &announce).await? {
                notified += 1;
            }
        }
        Ok(notified)
    }
}
