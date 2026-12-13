//! T-501 / UC-16..18 (PM chốt Q-T501-1..6, 21/11/2026).
//! - UC-17: bản tin cập nhật (QLSK phụ trách / Quản lý đăng, chỉ thêm, báo khách); màn theo dõi cho khách (tiến độ trên mọi
//!   công việc, chỉ liệt kê việc được chia sẻ, phạm vi dịch vụ không có giá vốn).
//! - UC-18: tổng quan trước khi hoàn tất; chặn khi chưa qua giờ kết thúc / còn việc chưa xong; cảnh báo phải được xác nhận
//!   "đã xem"; lưu event_closures (doanh thu gồm VAT + trước VAT, tổng chi đã duyệt, cảnh báo); thông báo người liên quan.
use super::operations::notify;
use super::*;
use chrono::Utc;

fn portal_link(event_id: Uuid) -> String {
    format!("/khach-hang/su-kien/{event_id}")
}

impl EventUseCases {
    // ------------------------------------------------------------ UC-17: bản tin
    pub async fn list_event_updates(&self, p: &Principal, event_id: Uuid) -> Result<Vec<EventUpdate>, EventError> {
        self.event_access(p, event_id).await?;
        self.repository.list_event_updates(event_id).await
    }

    pub async fn post_event_update(&self, p: &Principal, event_id: Uuid, input: NewEventUpdate) -> Result<EventUpdate, EventError> {
        let event = self.ensure_manage(p, event_id).await?;
        if matches!(event.status, EventStatus::Cancelled) {
            return Err(EventError::Locked("Sự kiện đã hủy – không đăng bản tin".into()));
        }
        let title = clean_required(&input.title, "title", 200)?;
        let content = clean_required(&input.content, "content", 5000)?;
        let (customer, actor, name) = (event.customer_user_id, p.user_id, event.name.clone());
        let outbox = move |u: &EventUpdate| match customer.filter(|c| *c != actor) {
            Some(customer) => vec![OutboxEvent::new("event.update_posted", "event", u.event_id).notify(notify(customer, format!("Cập nhật mới: {}", u.title), name.clone(), portal_link(u.event_id)))],
            None => Vec::new(),
        };
        self.repository.insert_event_update(event_id, p.user_id, &title, &content, &outbox).await
    }

    /// UC-17: khách của sự kiện (và nội bộ có quyền xem sự kiện) theo dõi tổng quan, tiến độ, bản tin
    pub async fn event_tracking(&self, p: &Principal, event_id: Uuid) -> Result<TrackingView, EventError> {
        let (event, access) = self.event_access(p, event_id).await?;
        let phases = self.repository.list_plan_phases(event_id).await?;
        let tasks = self.repository.list_tasks(event_id, p.user_id, true).await?;
        let shared_tasks = tasks
            .iter()
            .filter(|t| access.staff || t.is_customer_visible)
            .map(|t| SharedTask { id: t.id, title: t.title.clone(), status: t.status.clone(), progress_percent: t.progress_percent, due_date: t.due_date })
            .collect();
        let has_tasks = !tasks.is_empty();
        let progress = crate::domain::event_progress(event_id, &phases, tasks);
        let milestones = self.repository.list_milestones(event_id).await?;
        let milestones = if access.staff { milestones } else { milestones.into_iter().map(|m| Milestone { note: None, open_tasks: 0, ..m }).collect() };
        let completed_at = self.repository.get_closure(event_id).await?.map(|c| c.completed_at);
        Ok(TrackingView {
            event_id,
            event_code: event.event_code.clone(),
            name: event.name.clone(),
            event_type: event.event_type.clone(),
            start_time: event.start_time,
            end_time: event.end_time,
            location: event.location.clone(),
            guest_count: event.guest_count,
            status_reason: matches!(event.status, EventStatus::Paused | EventStatus::Cancelled).then(|| event.status_reason.clone()).flatten(),
            status: event.status.clone(),
            service_scope: self.repository.service_scope(event_id).await?,
            overall_percent: has_tasks.then_some(progress.overall_percent as i64),
            phases: progress.phases.iter().filter(|ph| ph.task_count > 0).map(|ph| PhasePercent { name: ph.name.clone(), percent: ph.percent as i64 }).collect(),
            shared_tasks,
            milestones,
            updates: self.repository.list_event_updates(event_id).await?,
            completed_at,
            as_of: Utc::now(),
        })
    }

    // ------------------------------------------------------------ UC-18: hoàn tất
    pub async fn closure_check(&self, p: &Principal, event_id: Uuid) -> Result<ClosureCheck, EventError> {
        let event = self.ensure_manage(p, event_id).await?;
        let tasks = self.repository.list_tasks(event_id, p.user_id, true).await?;
        let open_tasks: Vec<OpenTask> = tasks
            .iter()
            .filter(|t| t.status != TaskStatus::Done)
            .map(|t| OpenTask { id: t.id, title: t.title.clone(), status: t.status.clone(), due_date: t.due_date, assignee_ids: t.assignee_ids.clone() })
            .collect();
        let issues: Vec<OpenIssue> = self.repository.list_issues(event_id, None, Some("unresolved")).await?
            .into_iter().map(|i| OpenIssue { id: i.id, title: i.title, severity: i.severity }).collect();
        let costs = self.repository.estimate_view(event_id).await?;
        let pay = self.repository.payment_view(event_id, event.name.clone()).await?;
        let (tasks_with_report, open_change_requests) = self.repository.closure_facts(event_id).await?;
        let revenue_net = costs.contract_net + pay.change_total;
        let blockers = closure_blockers(&event.status, event.start_time, event.end_time, Utc::now(), open_tasks.len());
        let warnings = closure_warnings(issues.len(), costs.pending_count, pay.remaining, pay.overdue_count, open_change_requests);
        Ok(ClosureCheck {
            event_id,
            event_name: event.name.clone(),
            status: event.status.clone(),
            start_time: event.start_time,
            end_time: event.end_time,
            ended: event.end_time.or(event.start_time).is_some_and(|t| t <= Utc::now()),
            task_total: tasks.len() as i64,
            task_done: (tasks.len() - open_tasks.len()) as i64,
            open_tasks,
            tasks_with_report,
            unresolved_issues: issues,
            actual_cost: costs.actual_total,
            pending_cost: costs.pending_total,
            pending_cost_count: costs.pending_count,
            revenue: pay.required_total,
            revenue_net,
            finance: finance_check(revenue_net, costs.actual_total),
            paid_total: pay.paid_total,
            payment_remaining: pay.remaining,
            overdue_installments: pay.overdue_count,
            open_change_requests,
            can_complete: blockers.is_empty(),
            blockers,
            warnings,
            closure: self.repository.get_closure(event_id).await?,
        })
    }

    pub async fn complete_event(&self, p: &Principal, event_id: Uuid, input: CompleteEvent) -> Result<Event, EventError> {
        let check = self.closure_check(p, event_id).await?;
        if let Some(first) = check.blockers.first() {
            return Err(match check.status {
                EventStatus::Completed | EventStatus::Cancelled => EventError::Locked(first.clone()),
                _ => EventError::Validation(check.blockers.join(" ")),
            });
        }
        if !check.warnings.is_empty() && !input.acknowledge_warnings {
            return Err(EventError::Validation(format!("Vui lòng xác nhận đã xem các cảnh báo trước khi hoàn tất: {}", check.warnings.join(" "))));
        }
        let note: String = input.note.unwrap_or_default().trim().chars().take(4000).collect();
        let money = ClosureMoney { revenue: check.revenue, revenue_net: check.revenue_net, total_cost: check.actual_cost };
        let event = self.repository.get_event(event_id).await?;
        let team = self.repository.event_team(event_id).await?;
        let (actor, manager, customer, name, remaining) = (p.user_id, event.event_manager_id, event.customer_user_id, event.name.clone(), check.payment_remaining);
        let announce = move |e: &Event| {
            let title = "Sự kiện đã được hoàn tất";
            let staff_link = format!("/app/events/{}?tab=summary", e.id);
            let mut out = OutboxEvent::new("event.completed", "event", e.id);
            let mut people: Vec<Uuid> = vec![manager];
            people.extend(team.iter().copied());
            people.sort();
            people.dedup();
            for person in people.into_iter().filter(|u| *u != actor) {
                out = out.notify(notify(person, title, name.clone(), staff_link.clone()));
            }
            out = out.notify(NewNotification { recipient_id: None, recipient_permission: Some(perm::EVENT_SUPERVISE), title: title.into(), body: Some(name.clone()), link: Some(staff_link.clone()) });
            if remaining > 0 {
                out = out.notify(NewNotification {
                    recipient_id: None,
                    recipient_permission: Some(perm::PAYMENT_CONFIRM),
                    title: "Sự kiện đã hoàn tất – khách còn phải thanh toán".into(),
                    body: Some(format!("{name}: còn {}", vnd(remaining))),
                    link: Some("/app/payments".into()),
                });
            }
            if let Some(customer) = customer {
                out = out.notify(notify(customer, title, format!("{name} – cảm ơn quý khách, mời đánh giá chất lượng dịch vụ"), portal_link(e.id)));
            }
            vec![out]
        };
        self.repository.complete_event(event_id, p.user_id, &note, money, &check.warnings, &announce).await
    }
}
