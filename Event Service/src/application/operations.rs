//! GĐ6 – góp ý GVHD 16/11/2026 (T-801..T-806). Máy chủ quyết định quyền:
//! - QLSK phụ trách / Quản lý (giám sát): mọi thao tác quản lý (milestone, quyết định yêu cầu thay đổi, dự toán gói).
//! - Thành viên đội (nhân viên được giao việc trong sự kiện): xem Kanban, milestone, trao đổi, ghi chú lưu vết.
//! - Khách hàng của sự kiện: xem milestone, gửi / trao đổi yêu cầu thay đổi của sự kiện mình. Không thấy ghi chú nội bộ, ngân sách.
use super::*;

#[derive(Clone, Copy, Debug)]
pub(super) struct Access {
    /// QLSK phụ trách hoặc Quản lý giám sát
    pub(super) manage: bool,
    /// Nhân sự nội bộ có liên quan (quản lý + thành viên đội)
    pub(super) staff: bool,
    pub(super) customer: bool,
}

fn clean_text(value: &str, field: &str, max: usize) -> Result<String, EventError> {
    clean_required(value, field, max)
}

fn optional_text(value: Option<String>, max: usize) -> Option<String> {
    value.map(|v| v.trim().chars().take(max).collect::<String>()).filter(|v| !v.is_empty())
}

pub(super) fn notify(recipient: Uuid, title: impl Into<String>, body: String, link: String) -> NewNotification {
    NewNotification { recipient_id: Some(recipient), recipient_permission: None, title: title.into(), body: Some(body), link: Some(link) }
}

impl EventUseCases {
    pub(super) async fn event_access(&self, p: &Principal, event_id: Uuid) -> Result<(Event, Access), EventError> {
        let event = self.repository.get_event(event_id).await?;
        let customer = event.customer_user_id == Some(p.user_id) || event.customer_id == Some(p.user_id);
        let owner = event.event_manager_id == p.user_id && p.has_permission(perm::EVENT_MANAGE);
        let manage = owner || p.is_supervisor();
        let member = !customer
            && p.has_any_staff_permission()
            && self.repository.can_view_event(event_id, p.user_id).await?;
        let access = Access { manage, staff: manage || member, customer };
        if !access.staff && !access.customer {
            return Err(EventError::Forbidden);
        }
        Ok((event, access))
    }

    pub(super) async fn task_access(&self, p: &Principal, task_id: Uuid) -> Result<(Event, Access), EventError> {
        let event_id = self.repository.task_event(task_id).await?;
        self.event_access(p, event_id).await
    }

    // ---------------------------------------------------------------- mẫu báo giá
    pub async fn list_templates(&self, p: &Principal) -> Result<Vec<EventTemplate>, EventError> {
        p.ensure_any_permission(&[perm::QUOTATION_MANAGE, perm::REQUEST_EVALUATE, perm::REQUEST_VIEW_ALL, perm::EVENT_MANAGE, perm::EVENT_SUPERVISE])?;
        self.repository.list_templates().await
    }

    // ---------------------------------------------------------------- milestone
    pub async fn list_milestones(&self, p: &Principal, event_id: Uuid) -> Result<Vec<Milestone>, EventError> {
        let (_, access) = self.event_access(p, event_id).await?;
        let list = self.repository.list_milestones(event_id).await?;
        // Khách chỉ xem mốc: không thấy ghi chú nội bộ của QLSK, số việc nội bộ còn mở
        Ok(if access.staff { list } else { list.into_iter().map(|m| Milestone { note: None, open_tasks: 0, ..m }).collect() })
    }

    pub(super) async fn ensure_manage(&self, p: &Principal, event_id: Uuid) -> Result<Event, EventError> {
        let (event, access) = self.event_access(p, event_id).await?;
        if !access.manage {
            return Err(EventError::Forbidden);
        }
        Ok(event)
    }

    pub async fn create_milestone(&self, p: &Principal, event_id: Uuid, mut input: MilestoneInput) -> Result<Vec<Milestone>, EventError> {
        self.ensure_manage(p, event_id).await?;
        input.title = clean_text(&input.title, "title", 200)?;
        input.note = optional_text(input.note, 1000);
        self.repository.create_milestones(event_id, p.user_id, vec![input]).await
    }

    /// Tạo bộ mốc mặc định theo mẫu của loại sự kiện (hoặc bộ mốc chung) – chỉ khi sự kiện chưa có mốc nào
    pub async fn default_milestones(&self, p: &Principal, event_id: Uuid) -> Result<Vec<Milestone>, EventError> {
        let event = self.ensure_manage(p, event_id).await?;
        let start = event.start_time.ok_or_else(|| EventError::Validation("Sự kiện chưa có thời gian bắt đầu – cập nhật trước khi tạo mốc".into()))?;
        if !self.repository.list_milestones(event_id).await?.is_empty() {
            return Err(EventError::Validation("Sự kiện đã có mốc kiểm soát".into()));
        }
        let template = match template_code_for(&event.event_type) {
            Some(code) => self.repository.get_template(code).await?,
            None => None,
        };
        let plan = template.map(|t| t.milestones).filter(|m| !m.is_empty()).unwrap_or_else(generic_milestones);
        self.repository.create_milestones(event_id, p.user_id, default_milestones(start, &plan)).await
    }

    pub async fn update_milestone(&self, p: &Principal, id: Uuid, mut update: MilestoneUpdate) -> Result<Milestone, EventError> {
        let event_id = self.repository.milestone_event(id).await?;
        self.ensure_manage(p, event_id).await?;
        if let Some(title) = &update.title {
            update.title = Some(clean_text(title, "title", 200)?);
        }
        if let Some(status) = &update.status {
            if !matches!(status.as_str(), "pending" | "achieved" | "missed") {
                return Err(EventError::Validation("Trạng thái mốc phải là chưa đạt, đã đạt hoặc trễ mốc".into()));
            }
        }
        // Chuỗi rỗng = xóa ghi chú
        update.note = update.note.map(|n| n.trim().chars().take(1000).collect());
        self.repository.update_milestone(id, p.user_id, update).await
    }

    pub async fn delete_milestone(&self, p: &Principal, id: Uuid) -> Result<(), EventError> {
        let event_id = self.repository.milestone_event(id).await?;
        self.ensure_manage(p, event_id).await?;
        self.repository.delete_milestone(id).await
    }

    // ---------------------------------------------------------------- yêu cầu thay đổi
    pub async fn list_change_requests(&self, p: &Principal, event_id: Uuid) -> Result<Vec<ChangeRequest>, EventError> {
        let (_, access) = self.event_access(p, event_id).await?;
        let list = self.repository.list_change_requests(event_id).await?;
        Ok(if access.staff { list } else { list.into_iter().map(ChangeRequest::for_customer).collect() })
    }

    /// Khách hàng hoặc thành viên đội gửi yêu cầu thay đổi; báo bên còn lại
    pub async fn create_change_request(&self, p: &Principal, event_id: Uuid, mut input: NewChangeRequest) -> Result<ChangeRequest, EventError> {
        let (event, access) = self.event_access(p, event_id).await?;
        if matches!(event.status, EventStatus::Completed | EventStatus::Cancelled) {
            return Err(EventError::Validation("Sự kiện đã kết thúc – không gửi yêu cầu thay đổi".into()));
        }
        if !CHANGE_CATEGORIES.contains(&input.category.as_str()) {
            return Err(EventError::Validation("Nhóm yêu cầu thay đổi không hợp lệ".into()));
        }
        if input.priority.as_deref().is_some_and(|v| !matches!(v, "low" | "medium" | "high")) {
            return Err(EventError::Validation("Mức ưu tiên không hợp lệ".into()));
        }
        input.title = clean_text(&input.title, "title", 200)?;
        input.content = clean_text(&input.content, "content", 4000)?;
        let from_customer = access.customer;
        // T-308 (B): góp ý gắn công việc – cùng sự kiện; khách chỉ gắn việc được chia sẻ (không lộ việc nội bộ: cùng thông báo);
        // việc đã hoàn thành không góp ý được (FR-25). Người được giao việc cũng nhận thông báo.
        let mut assignees: Vec<Uuid> = Vec::new();
        if let Some(task_id) = input.task_id {
            let detail = self.repository.task_detail(task_id).await?;
            let task = detail.as_ref().map(|d| &d.task).filter(|t| t.event_id == event_id && (!from_customer || t.is_customer_visible));
            let task = task.ok_or_else(|| EventError::Validation("Công việc không thuộc sự kiện này".into()))?;
            if task.status == TaskStatus::Done {
                return Err(EventError::Locked("Công việc đã hoàn thành – không gửi góp ý / yêu cầu thay đổi".into()));
            }
            assignees = task.assignee_ids.clone();
        }
        let (actor, manager, customer) = (p.user_id, event.event_manager_id, event.customer_user_id);
        let name = event.name.clone();
        let announce = move |saved: &ChangeRequest| {
            let mut out = OutboxEvent::new("change_request.created", "change_request", saved.id);
            let body = format!("{} – {} · {}", name, change_category_label(&saved.category), saved.title);
            let link = format!("/app/events/{event_id}?tab=changes");
            for assignee in assignees.iter().filter(|a| **a != actor && **a != manager) {
                out = out.notify(notify(*assignee, "Có góp ý / yêu cầu thay đổi trên công việc của bạn", body.clone(), link.clone()));
            }
            if from_customer {
                out = out.notify(notify(manager, "Khách hàng gửi yêu cầu thay đổi", body, link));
            } else {
                if let Some(customer) = customer {
                    out = out.notify(notify(customer, "Đội thực hiện đề xuất thay đổi", body.clone(), format!("/khach-hang/su-kien/{event_id}")));
                }
                if manager != actor {
                    out = out.notify(notify(manager, "Nhân viên đề xuất thay đổi", body, format!("/app/events/{event_id}?tab=changes")));
                }
            }
            vec![out]
        };
        self.repository.create_change_request(event_id, p.user_id, from_customer, input, &announce).await
    }

    pub async fn change_messages(&self, p: &Principal, id: Uuid) -> Result<Vec<ChangeMessage>, EventError> {
        let request = self.repository.get_change_request(id).await?;
        self.event_access(p, request.event_id).await?;
        self.repository.change_messages(id).await
    }

    pub async fn add_change_message(&self, p: &Principal, id: Uuid, input: MessageInput) -> Result<ChangeMessage, EventError> {
        let request = self.repository.get_change_request(id).await?;
        let (event, access) = self.event_access(p, request.event_id).await?;
        if change_is_terminal(&request.status) {
            return Err(EventError::Validation("Yêu cầu đã đóng – gửi yêu cầu thay đổi mới nếu cần".into()));
        }
        let content = clean_text(&input.content, "content", 4000)?;
        let from_customer = access.customer;
        let (event_id, manager, customer, code) = (event.id, event.event_manager_id, event.customer_user_id, request.code.clone());
        let actor = p.user_id;
        let announce = move |_: &ChangeMessage| {
            let mut out = OutboxEvent::new("change_request.message", "change_request", id);
            if from_customer {
                out = out.notify(notify(manager, "Khách hàng trao đổi về yêu cầu thay đổi", code.clone(), format!("/app/events/{event_id}?tab=changes")));
            } else if let Some(customer) = customer {
                out = out.notify(notify(customer, "Đội thực hiện phản hồi yêu cầu thay đổi", code.clone(), format!("/khach-hang/su-kien/{event_id}")));
            }
            if !from_customer && manager != actor {
                out = out.notify(notify(manager, "Có trao đổi mới về yêu cầu thay đổi", code.clone(), format!("/app/events/{event_id}?tab=changes")));
            }
            vec![out]
        };
        self.repository.add_change_message(id, p.user_id, from_customer, content, &announce).await
    }

    /// QLSK / Quản lý xem xét, chấp nhận (kèm chi phí phát sinh, ảnh hưởng tiến độ), từ chối, đánh dấu đã thực hiện;
    /// người gửi được tự hủy khi chưa có quyết định
    pub async fn decide_change_request(&self, p: &Principal, id: Uuid, mut decision: ChangeDecision) -> Result<ChangeRequest, EventError> {
        let request = self.repository.get_change_request(id).await?;
        let (event, access) = self.event_access(p, request.event_id).await?;
        let by_requester = request.created_by == p.user_id;
        if !access.manage && !(by_requester && decision.status == "cancelled") {
            return Err(EventError::Forbidden);
        }
        if !change_transition_allowed(&request.status, &decision.status, by_requester) {
            return Err(EventError::Validation(format!(
                "Không chuyển yêu cầu từ \"{}\" sang \"{}\"",
                change_status_label(&request.status),
                change_status_label(&decision.status)
            )));
        }
        decision.note = optional_text(decision.note, 2000);
        decision.schedule_impact = optional_text(decision.schedule_impact, 200);
        // Chi phí phát sinh / ảnh hưởng tiến độ chỉ ghi khi chấp nhận
        if decision.status != "accepted" {
            decision.cost_impact = None;
            decision.schedule_impact = None;
        }
        if decision.cost_impact.is_some_and(|c| c.abs() > CHANGE_COST_LIMIT) {
            return Err(EventError::Validation("Chi phí phát sinh không hợp lệ".into()));
        }
        if decision.status == "rejected" && decision.note.is_none() {
            return Err(EventError::Validation("Vui lòng nhập lý do từ chối".into()));
        }
        let from_customer = access.customer;
        let (event_id, customer, creator, actor) = (event.id, event.customer_user_id, request.created_by, p.user_id);
        let announce = move |saved: &ChangeRequest| {
            let mut out = OutboxEvent::new("change_request.decided", "change_request", saved.id);
            let body = format!("{} · {}", saved.code, change_status_label(&saved.status));
            if let Some(customer) = customer.filter(|c| *c != actor) {
                out = out.notify(notify(customer, "Yêu cầu thay đổi được cập nhật", body.clone(), format!("/khach-hang/su-kien/{event_id}")));
            }
            if creator != actor && Some(creator) != customer {
                out = out.notify(notify(creator, "Yêu cầu thay đổi được cập nhật", body, format!("/app/events/{event_id}?tab=changes")));
            }
            vec![out]
        };
        let status = request.status.clone();
        let saved = self.repository.decide_change_request(id, p.user_id, from_customer, &status, decision, &announce).await?;
        Ok(if from_customer { saved.for_customer() } else { saved })
    }

    // ---------------------------------------------------------------- ghi chú công việc
    pub(super) async fn ensure_task_staff(&self, p: &Principal, task_id: Uuid) -> Result<(Event, Access), EventError> {
        let (event, access) = self.task_access(p, task_id).await?;
        if !access.staff {
            return Err(EventError::Forbidden);
        }
        Ok((event, access))
    }

    pub async fn list_task_notes(&self, p: &Principal, task_id: Uuid) -> Result<Vec<TaskNote>, EventError> {
        self.ensure_task_staff(p, task_id).await?;
        self.repository.list_task_notes(task_id).await
    }

    pub async fn add_task_note(&self, p: &Principal, task_id: Uuid, mut input: NewTaskNote) -> Result<TaskNote, EventError> {
        let (event, _) = self.ensure_task_staff(p, task_id).await?;
        if !NOTE_KINDS.contains(&input.kind.as_str()) {
            return Err(EventError::Validation("Loại ghi chú không hợp lệ".into()));
        }
        input.content = clean_text(&input.content, "content", 2000)?;
        let (manager, actor, event_id, name) = (event.event_manager_id, p.user_id, event.id, event.name.clone());
        let announce = move |note: &TaskNote| {
            if !note_needs_resolution(&note.kind) || manager == actor {
                return Vec::new();
            }
            vec![OutboxEvent::new("task_note.created", "task", note.task_id).notify(notify(
                manager,
                format!("{} trên công việc", note_kind_label(&note.kind)),
                format!("{name}: {}", note.content.chars().take(120).collect::<String>()),
                format!("/app/events/{event_id}?tab=board&task={}", note.task_id),
            ))]
        };
        self.repository.add_task_note(task_id, p.user_id, input, &announce).await
    }

    /// Đóng vấn đề / xác nhận: QLSK phụ trách, Quản lý hoặc chính người ghi
    pub async fn resolve_task_note(&self, p: &Principal, id: Uuid, input: ResolveNote) -> Result<TaskNote, EventError> {
        let note = self.repository.get_task_note(id).await?;
        let (_, access) = self.ensure_task_staff(p, note.task_id).await?;
        if !access.manage && note.author_id != p.user_id {
            return Err(EventError::Forbidden);
        }
        let resolution = clean_text(&input.resolution, "result", 2000)?;
        self.repository.resolve_task_note(id, p.user_id, resolution).await
    }

    // ---------------------------------------------------------------- ngân sách gói công việc
    pub async fn budget_view(&self, p: &Principal, event_id: Uuid) -> Result<BudgetView, EventError> {
        self.ensure_manage(p, event_id).await?;
        self.repository.budget_view(event_id).await
    }

    pub async fn set_budgets(&self, p: &Principal, event_id: Uuid, input: SetBudgets) -> Result<BudgetView, EventError> {
        let event = self.ensure_manage(p, event_id).await?;
        if matches!(event.status, EventStatus::Completed | EventStatus::Cancelled) {
            return Err(EventError::Validation("Sự kiện đã kết thúc – không sửa dự toán".into()));
        }
        if input.items.is_empty() || input.items.len() > 500 || input.items.iter().any(|l| l.budget.is_some_and(|b| b < 0)) {
            return Err(EventError::Validation("Dự toán gói công việc không hợp lệ".into()));
        }
        self.repository.set_budgets(event_id, &input.items).await?;
        self.repository.budget_view(event_id).await
    }

    pub async fn task_costs(&self, p: &Principal, task_id: Uuid) -> Result<TaskCosts, EventError> {
        let (_, access) = self.ensure_task_staff(p, task_id).await?;
        if !access.manage && !self.repository.is_task_assignee(task_id, p.user_id).await? {
            return Err(EventError::Forbidden);
        }
        let (budget, costs) = self.repository.task_costs(task_id).await?;
        // Q-T401-3: chỉ khoản đã duyệt tính vào thực chi; khoản chờ duyệt hiển thị riêng
        let sum = |status: &str| costs.iter().filter(|c| c.status == status && c.cost_type != "estimated").map(|c| c.amount).sum();
        let (actual, pending) = (sum("approved"), sum("pending"));
        Ok(TaskCosts { budget, actual, pending, costs })
    }

    // ---------------------------------------------------------------- lịch / Gantt
    /// Quản lý (giám sát): mọi sự kiện + hồ sơ đang tiếp nhận; QLSK: sự kiện / hồ sơ mình phụ trách
    pub async fn schedule(&self, p: &Principal, query: ScheduleQuery) -> Result<ScheduleView, EventError> {
        p.ensure_any_permission(&[perm::EVENT_SUPERVISE, perm::EVENT_MANAGE])?;
        let (from, to) = schedule_range(&query, chrono::Utc::now())?;
        let owner = (!p.is_supervisor()).then_some(p.user_id);
        self.repository.schedule(from, to, owner).await
    }
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct TaskCosts {
    pub budget: Option<i64>,
    pub actual: i64,
    pub pending: i64,
    pub costs: Vec<EventCost>,
}
