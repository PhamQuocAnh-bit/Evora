use super::*;

/// UC-07: báo QLSK được phân công và khách hàng khi sự kiện được tạo (ghi outbox cùng giao dịch – T-310)
fn event_created_outbox(event: &Event) -> Vec<OutboxEvent> {
    let mut outbox = OutboxEvent::new("event.created", "event", event.id).notify(NewNotification {
        recipient_id: Some(event.event_manager_id),
        recipient_permission: None,
        title: "Bạn được phân công phụ trách sự kiện".into(),
        body: Some(format!("{} – vui lòng lập kế hoạch tổ chức", event.name)),
        link: Some(format!("/app/events/{}", event.id)),
    });
    if let Some(customer) = event.customer_user_id {
        outbox = outbox.notify(NewNotification {
            recipient_id: Some(customer),
            recipient_permission: None,
            title: "Sự kiện của bạn đã được tạo".into(),
            body: Some(format!("{} – Evora đang lập kế hoạch tổ chức", event.name)),
            link: Some(format!("/khach-hang/su-kien/{}", event.id)),
        });
    }
    vec![outbox]
}

impl EventUseCases {
    pub async fn list_events(
        &self,
        p: &Principal,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<Event>, EventError> {
        let (customer, member) = if p.is_supervisor() {
            (None, None)
        } else if p.has_role("customer") {
            (Some(p.user_id), None)
        } else {
            (None, Some(p.user_id))
        };
        let mut events = self
            .repository
            .list_events(customer, member, limit.clamp(1, 100), offset.max(0))
            .await?;
        if customer.is_some() {
            events.iter_mut().for_each(|event| event.member_ids.clear());
        }
        Ok(events)
    }
    pub async fn add_member(
        &self,
        p: &Principal,
        id: Uuid,
        input: AddMember,
    ) -> Result<(), EventError> {
        // 06/12/2026: Quản lý (giám sát) thêm người vào mọi sự kiện; QLSK thêm vào sự kiện mình phụ trách
        if !p.is_supervisor() {
            p.ensure_permission(perm::EVENT_MANAGE)?;
            if self.repository.event_manager(id).await? != p.user_id {
                return Err(EventError::Forbidden);
            }
        }
        if matches!(self.repository.get_event(id).await?.status, EventStatus::Completed | EventStatus::Cancelled) {
            return Err(EventError::Conflict);
        }
        // Người được thêm phải là Nhân viên thực hiện đang hoạt động (tra danh bạ Identity, fail-closed)
        ensure_staff_role_for_team(self.company.staff_roles(input.user_id).await?.as_deref())?;
        if input.project_role.as_deref().is_some_and(|r| r.chars().count() > 100) {
            return Err(EventError::Validation("Vai trò trong dự án tối đa 100 ký tự".into()));
        }
        self.repository.add_member(id, p.user_id, input).await
    }
    /// Đội ngũ của sự kiện (event_members) – nhân sự nội bộ xem được sự kiện; khách hàng không xem
    pub async fn event_team(&self, p: &Principal, id: Uuid) -> Result<Vec<TeamMember>, EventError> {
        if !p.has_any_staff_permission() {
            return Err(EventError::Forbidden);
        }
        self.get_event(p, id).await?;
        self.repository.list_team(id).await
    }
    pub async fn update_event(
        &self,
        p: &Principal,
        id: Uuid,
        input: UpdateEvent,
    ) -> Result<Event, EventError> {
        p.ensure_permission(perm::EVENT_MANAGE)?;
        if !p.is_supervisor() && self.repository.event_manager(id).await? != p.user_id {
            return Err(EventError::Forbidden);
        }
        if input
            .name
            .as_ref()
            .is_some_and(|name| name.trim().is_empty() || name.chars().count() > 200)
        {
            return Err(EventError::Validation(
                "Tên sự kiện phải từ 1 đến 200 ký tự".into(),
            ));
        }
        if input.guest_count.is_some_and(|count| count <= 0)
            || input.budget.is_some_and(|amount| amount < 0)
        {
            return Err(EventError::Validation(
                "Số khách phải lớn hơn 0 và ngân sách không được âm".into(),
            ));
        }
        let current = self.repository.get_event(id).await?;
        let start = input.start_time.or(current.start_time);
        let end = input.end_time.or(current.end_time);
        if start.zip(end).is_some_and(|(start, end)| end <= start) {
            return Err(EventError::Validation(
                "Thời gian kết thúc phải sau thời gian bắt đầu".into(),
            ));
        }
        let input = UpdateEvent {
            name: input.name.map(|value| value.trim().to_owned()),
            start_time: input.start_time,
            end_time: input.end_time,
            location: input.location.map(|value| value.trim().to_owned()),
            guest_count: input.guest_count,
            budget: input.budget,
        };
        self.repository.update_event(id, p.user_id, input).await
    }
    pub async fn create_event(
        &self,
        p: &Principal,
        request_id: Uuid,
        quotation_id: Uuid,
        input: CreateEvent,
    ) -> Result<Event, EventError> {
        p.ensure_permission(perm::EVENT_CREATE)?;
        // UC-07 10a: bắt buộc phân công Quản lý sự kiện phụ trách
        let Some(event_manager) = input.event_manager_id else {
            return Err(EventError::Validation("Vui lòng phân công Quản lý sự kiện trước khi tạo sự kiện".into()));
        };
        if event_manager != p.user_id && !p.is_supervisor() {
            return Err(EventError::Forbidden);
        }
        // Người được phân công phải đúng là Quản lý sự kiện (tra danh bạ Identity)
        // (fail-closed: không tra được danh bạ thì từ chối)
        ensure_event_manager(self.company.staff_roles(event_manager).await?.as_deref())?;
        // Tiền điều kiện: báo giá đã được khách xác nhận, hồ sơ đã được Quản lý duyệt (06/12/2026), chưa tạo sự kiện
        if self.repository.quotation_request(quotation_id).await? != request_id
            || self.repository.quotation_status(quotation_id).await? != QuotationStatus::Accepted
            || self.repository.get_request(request_id).await?.status != RequestStatus::Approved
        {
            return Err(EventError::Conflict);
        }
        if !p.is_supervisor() && self.repository.request_manager(request_id).await? != Some(p.user_id) {
            return Err(EventError::Forbidden);
        }
        let name = clean_required(&input.name, "name", 200)?;
        if input.guest_count.is_some_and(|count| count <= 0)
            || input.budget.is_some_and(|amount| amount < 0)
        {
            return Err(EventError::Validation(
                "Số khách phải lớn hơn 0 và ngân sách không được âm".into(),
            ));
        }
        if input
            .start_time
            .zip(input.end_time)
            .is_some_and(|(start, end)| end <= start)
        {
            return Err(EventError::Validation(
                "Thời gian kết thúc phải sau thời gian bắt đầu".into(),
            ));
        }
        let event = self
            .repository
            .create_event(request_id, quotation_id, p.user_id, CreateEvent { name, ..input }, &event_created_outbox)
            .await?;
        self.publish_request(&self.repository.get_request(request_id).await?, None);
        Ok(event)
    }

    pub async fn transition_event(
        &self,
        p: &Principal,
        id: Uuid,
        mut input: EventTransition,
    ) -> Result<Event, EventError> {
        use EventStatus::*;
        p.ensure_any_permission(&[perm::EVENT_MANAGE, perm::EVENT_SUPERVISE])?;
        let supervisor = p.is_supervisor();
        let owner = self.repository.event_manager(id).await? == p.user_id;
        if !supervisor && !owner {
            return Err(EventError::Forbidden);
        }
        let current = self.repository.get_event(id).await?.status;
        if !valid_event_transition(&current, &input.status) {
            // UC-16 8a
            return Err(EventError::Locked(MSG_STATUS_LOCKED.into()));
        }
        let note = input.note.as_deref().map(str::trim).filter(|n| !n.is_empty()).map(str::to_owned);
        let need_reason = |what: &str| -> Result<(), EventError> {
            if note.is_none() { Err(EventError::Validation(format!("Vui lòng nhập lý do để {what}"))) } else { Ok(()) }
        };
        let tasks = || self.repository.list_tasks(id, p.user_id, true);
        match (&current, &input.status) {
            // Gửi kế hoạch (UC-08): dùng chung luồng `submit_plan` – kiểm tra đầy đủ, lưu phiên bản, thông báo Quản lý.
            // Không còn đường gửi nào bỏ qua kiểm tra kế hoạch.
            (New, Planning) => return self.submit_plan(p, id).await.map(|submitted| submitted.event),
            // Duyệt / trả lại kế hoạch (UC-09): dùng chung luồng `review_plan` – cập nhật kế hoạch, lưu người duyệt, thông báo QLSK
            (Planning, Assigned) => {
                return self.review_plan(p, id, PlanReviewInput { decision: PlanDecision::Approve, note: note.clone() }).await.map(|reviewed| reviewed.event);
            }
            (Planning, New) => {
                return self.review_plan(p, id, PlanReviewInput { decision: PlanDecision::RequestRevision, note: note.clone() }).await.map(|reviewed| reviewed.event);
            }
            // Bắt đầu triển khai: mọi công việc đã có người thực hiện
            (Assigned, InProgress) => {
                // UC-10: phải "Hoàn tất phân công" trước khi triển khai
                if self.repository.get_event(id).await?.staffing_completed_at.is_none() {
                    return Err(EventError::Validation("Vui lòng Hoàn tất phân công trước khi bắt đầu triển khai".into()));
                }
                if tasks().await?.iter().any(|task| task.status == TaskStatus::Todo) {
                    return Err(EventError::Validation("Mọi công việc phải được phân công trước khi bắt đầu triển khai sự kiện".into()));
                }
            }
            // Tạm dừng / tiếp tục: quyết định của Quản lý
            (InProgress, Paused) => {
                if !supervisor {
                    return Err(EventError::Forbidden);
                }
                need_reason("tạm dừng sự kiện")?;
            }
            (Paused, InProgress) if !supervisor => return Err(EventError::Forbidden),
            // UC-18 (T-501): đi chung luồng hoàn tất – đã qua giờ kết thúc, mọi việc xong, xác nhận cảnh báo, lưu event_closures
            (InProgress, Completed) => {
                return self.complete_event(p, id, CompleteEvent { note: note.clone(), acknowledge_warnings: input.acknowledge_warnings }).await;
            }
            // Hủy: chỉ Quản lý, bắt buộc lý do
            (_, Cancelled) => {
                if !supervisor {
                    return Err(EventError::Forbidden);
                }
                need_reason("hủy sự kiện")?;
            }
            _ => {}
        }
        input.note = note.clone();
        input.expected = Some(current.clone());
        let target = input.status.clone();
        // UC-16 (T-501, PM Q-T501-1): tạm dừng / tiếp tục / hủy ⇒ QLSK phụ trách, đội thực hiện, khách (kèm lý do) – outbox cùng giao dịch
        let actor = p.user_id;
        let reason = note.unwrap_or_default();
        let resumed = current == Paused && target == InProgress;
        let team = if matches!(target, Cancelled | Paused) || resumed { self.repository.event_team(id).await? } else { Vec::new() };
        let announce = move |event: &Event| {
            if !matches!(target, Cancelled | Paused) && !resumed {
                return Vec::new();
            }
            let title = match target { Cancelled => "Sự kiện đã bị hủy", Paused => "Sự kiện tạm dừng", _ => "Sự kiện tiếp tục thực hiện" };
            let mut recipients = vec![(event.event_manager_id, format!("/app/events/{id}"))];
            recipients.extend(team.iter().map(|u| (*u, format!("/app/events/{id}"))));
            if let Some(customer) = event.customer_user_id {
                recipients.push((customer, format!("/khach-hang/su-kien/{id}")));
            }
            recipients.sort();
            recipients.dedup_by(|a, b| a.0 == b.0);
            let kind = match target { Cancelled => "event.cancelled", Paused => "event.paused", _ => "event.resumed" };
            let mut outbox = OutboxEvent::new(kind, "event", id);
            for (recipient, link) in recipients.into_iter().filter(|(r, _)| *r != actor) {
                outbox = outbox.notify(NewNotification {
                    recipient_id: Some(recipient),
                    recipient_permission: None,
                    title: title.into(),
                    body: Some(if reason.is_empty() { event.name.clone() } else { format!("{} – Lý do: {reason}", event.name) }),
                    link: Some(link),
                });
            }
            vec![outbox]
        };
        self.repository.transition_event(id, p.user_id, input, &announce).await
    }

    /// Lịch sử trạng thái sự kiện
    pub async fn event_history(&self, p: &Principal, id: Uuid) -> Result<Vec<StatusHistory>, EventError> {
        self.get_event(p, id).await?;
        self.repository.status_history("event", id).await
    }
    pub async fn get_event(&self, p: &Principal, id: Uuid) -> Result<Event, EventError> {
        if !p.is_supervisor() && !self.repository.can_view_event(id, p.user_id).await? {
            return Err(EventError::Forbidden);
        }
        self.repository.get_event(id).await
    }
}
