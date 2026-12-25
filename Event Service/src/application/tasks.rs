use super::*;

impl EventUseCases {
    pub async fn list_tasks(
        &self,
        p: &Principal,
        event_id: Uuid,
    ) -> Result<Vec<EventTask>, EventError> {
        if !p.is_supervisor() && !self.repository.can_view_event(event_id, p.user_id).await? {
            return Err(EventError::Forbidden);
        }
        let tasks = self
            .repository
            .list_tasks(event_id, p.user_id, p.is_supervisor())
            .await?;
        Ok(if p.has_any_staff_permission() { tasks } else { tasks.into_iter().map(EventTask::customer_view).collect() })
    }
    pub async fn assign_task(
        &self,
        p: &Principal,
        id: Uuid,
        input: AssignTask,
    ) -> Result<(), EventError> {
        p.ensure_permission(perm::EVENT_MANAGE)?;
        let event_id = self.repository.task_event(id).await?;
        let event = self.repository.get_event(event_id).await?;
        if event.event_manager_id != p.user_id && !p.is_supervisor() {
            return Err(EventError::Forbidden);
        }
        // UC-10 tiền điều kiện: chỉ phân công khi kế hoạch đã được Quản lý xác nhận (Chờ phân công / đang triển khai)
        if !assignment_allowed(&event.status) {
            return Err(EventError::Validation("Chỉ phân công công việc sau khi kế hoạch đã được Quản lý xác nhận".into()));
        }
        // UC-10 6a: người được giao phải là nhân viên thực hiện (event_staff) đang hoạt động – tra danh bạ Identity
        // (fail-closed: không tra được danh bạ thì từ chối)
        ensure_event_staff(self.company.staff_roles(input.user_id).await?.as_deref())?;
        let user_id = input.user_id;
        // UC-10 8a: trước khi "Hoàn tất phân công" chỉ là lưu nháp – chưa thông báo; giao lại sau khi đã hoàn tất thì báo ngay
        // (outbox cùng giao dịch giao việc – T-310). Tên công việc không đổi khi giao nên đọc trước.
        let mut outbox = Vec::new();
        if event.staffing_completed_at.is_some() && user_id != p.user_id {
            let title = self.repository.list_tasks(event_id, p.user_id, true).await?.into_iter().find(|task| task.id == id).map(|task| task.title).unwrap_or_default();
            outbox.push(OutboxEvent::new("task.assigned", "task", id).notify(NewNotification {
                recipient_id: Some(user_id),
                recipient_permission: None,
                title: "Bạn được phân công công việc mới".into(),
                body: Some(format!("{title} – sự kiện {}", event.name)),
                link: Some(format!("/app/my-tasks?task={id}")),
            }));
        }
        self.repository.assign_task(id, p.user_id, input, &move |_: &()| outbox.clone()).await
    }
    /// EV-S11: cảnh báo trùng lịch – chỉ QLSK phụ trách hoặc Quản lý; không chặn phân công.
    /// Không hỏi được CSDL thì trả lỗi như mọi truy vấn khác (P1), giao diện báo "chưa kiểm được trùng lịch".
    pub async fn schedule_conflicts(&self, p: &Principal, check: ScheduleCheck) -> Result<Vec<ScheduleConflicts>, EventError> {
        p.ensure_any_permission(&[perm::EVENT_MANAGE, perm::EVENT_SUPERVISE])?;
        if !p.is_supervisor() && self.repository.event_manager(check.event_id).await? != p.user_id {
            return Err(EventError::Forbidden);
        }
        validate_schedule_check(&check)?;
        let Some((from, to)) = probes_span(&check.items) else { return Ok(Vec::new()) };
        let mut users: Vec<Uuid> = check.items.iter().map(|item| item.user_id).collect();
        users.sort_unstable();
        users.dedup();
        let busy = self.repository.busy_tasks(&users, check.event_id, from, to).await?;
        Ok(find_schedule_conflicts(&check.items, &busy, check.event_id))
    }
    /// UC-10 bước 8-11: QLSK phụ trách "Hoàn tất phân công" → sự kiện "Đã phân công", thông báo từng nhân viên được giao
    pub async fn complete_staffing(&self, p: &Principal, event_id: Uuid) -> Result<Event, EventError> {
        p.ensure_permission(perm::EVENT_MANAGE)?;
        let event = self.repository.get_event(event_id).await?;
        if event.event_manager_id != p.user_id {
            return Err(EventError::Forbidden);
        }
        if event.status != EventStatus::Assigned {
            return Err(EventError::Validation("Chỉ hoàn tất phân công khi sự kiện đang Chờ phân công (kế hoạch đã được xác nhận)".into()));
        }
        // UC-10 bước 11: báo từng nhân viên được giao – outbox cùng giao dịch hoàn tất phân công (T-310)
        let actor = p.user_id;
        let announce = move |result: &StaffingResult| {
            let mut outbox = OutboxEvent::new("event.staffing_completed", "event", event_id);
            for (user, count) in result.assignees.iter().filter(|(user, _)| *user != actor) {
                outbox = outbox.notify(NewNotification {
                    recipient_id: Some(*user),
                    recipient_permission: None,
                    title: "Bạn được phân công công việc".into(),
                    body: Some(format!("{} – {count} công việc, vui lòng xem chi tiết và chuẩn bị thực hiện", result.event.name)),
                    link: Some("/app/my-tasks".into()),
                });
            }
            vec![outbox]
        };
        Ok(self.repository.complete_staffing(event_id, p.user_id, &announce).await?.event)
    }

    pub async fn create_task(
        &self,
        p: &Principal,
        id: Uuid,
        mut input: CreateTask,
    ) -> Result<EventTask, EventError> {
        p.ensure_permission(perm::EVENT_MANAGE)?;
        let event = self.repository.get_event(id).await?;
        if event.event_manager_id != p.user_id && !p.is_supervisor() {
            return Err(EventError::Forbidden);
        }
        // T-309 (5): không tạo công việc ngoài kế hoạch đã gửi / đã xác nhận – kiểm lại trong giao dịch lưu kế hoạch khi gửi
        let plan = self.repository.latest_plan(id).await?;
        if !task_creation_allowed(&event.status, plan.as_ref().map(|plan| &plan.status)) {
            return Err(EventError::Validation(
                "Chỉ thêm công việc khi kế hoạch đang lập (sự kiện Chờ lập kế hoạch, kế hoạch chưa gửi). Kế hoạch đã gửi hoặc đã xác nhận thì không thêm công việc ngoài kế hoạch".into(),
            ));
        }
        input.title = clean_required(&input.title, "title", 200)?;
        if !matches!(
            input.phase.as_str(),
            "before_event" | "during_event" | "after_event"
        ) || !matches!(input.priority.as_str(), "low" | "medium" | "high")
        {
            return Err(EventError::Validation(
                "Giai đoạn hoặc mức ưu tiên công việc không hợp lệ".into(),
            ));
        }
        self.repository.create_task(id, p.user_id, input).await
    }
}
