//! Góp ý GVHD 17/12/2026.
//! - Báo cáo tổng kết: hệ thống tổng hợp số liệu, quản lý sự kiện điền nhận xét và gửi; quản lý chung (người khác) duyệt ⇒
//!   chốt số liệu và đóng sự kiện. Khách chỉ xem bản dành cho khách: kết quả, không có chi phí nội bộ / việc trễ.
//! - Dự toán công việc: hệ thống gợi ý, người được giao đề xuất, quản lý sự kiện duyệt.
//! - Công bố kết quả: quản lý chọn việc khách thấy và viết kết quả; cách làm không bao giờ gửi cho khách.
use super::operations::notify;
use super::*;
use chrono::Utc;

fn report_link(event_id: Uuid) -> String {
    format!("/app/events/{event_id}?tab=summary")
}

impl EventUseCases {
    async fn report_facts(&self, p: &Principal, event_id: Uuid) -> Result<(ClosureCheck, ReportFacts), EventError> {
        let check = self.closure_check(p, event_id).await?;
        let costs = self.repository.estimate_view(event_id).await?;
        let lines = costs
            .items
            .iter()
            .filter(|l| l.item.parent_id.is_none())
            .map(|l| CostFact { name: l.item.name.clone(), category: l.item.category.clone(), estimated: l.rollup_estimate, actual: l.rollup_actual })
            .collect();
        let tasks = self.repository.report_tasks(event_id).await?;
        let counts = self.repository.report_counts(event_id).await?;
        let facts = ReportFacts::build(&check, tasks, counts, costs.estimate_total, lines, costs.unassigned_actual, Utc::now());
        Ok((check, facts))
    }

    pub async fn event_report(&self, p: &Principal, event_id: Uuid) -> Result<ReportView, EventError> {
        let (check, facts) = self.report_facts(p, event_id).await?;
        let report = self.repository.event_report(event_id).await?;
        let status = report.as_ref().map_or("draft", |r| r.status.as_str());
        let open = !matches!(check.status, EventStatus::Completed | EventStatus::Cancelled);
        let snapshot = report.as_ref().and_then(|r| r.snapshot.clone());
        Ok(ReportView {
            frozen: snapshot.is_some(),
            can_edit: open && matches!(status, "draft" | "returned"),
            can_review: open && status == "submitted" && p.is_supervisor() && report.as_ref().is_some_and(|r| r.submitted_by != Some(p.user_id)),
            facts: match snapshot {
                // Khách đánh giá SAU khi đóng sự kiện: hai mục này lấy số hiện tại, phần còn lại giữ số đã chốt
                Some(mut value) => {
                    value["rating"] = serde_json::json!(facts.counts.rating);
                    value["rating_comment"] = serde_json::json!(facts.counts.rating_comment);
                    value
                }
                None => serde_json::to_value(&facts).map_err(|_| EventError::Internal)?,
            },
            report,
            blockers: check.blockers,
            warnings: check.warnings,
        })
    }

    pub async fn save_event_report(&self, p: &Principal, event_id: Uuid, input: ReportContent) -> Result<ReportView, EventError> {
        let event = self.ensure_manage(p, event_id).await?;
        if matches!(event.status, EventStatus::Completed | EventStatus::Cancelled) {
            return Err(EventError::Locked("Sự kiện đã kết thúc – báo cáo chỉ xem".into()));
        }
        self.repository.save_event_report(event_id, p.user_id, &input.cleaned()).await?;
        self.event_report(p, event_id).await
    }

    pub async fn submit_event_report(&self, p: &Principal, event_id: Uuid, input: SubmitReport) -> Result<ReportView, EventError> {
        let (check, facts) = self.report_facts(p, event_id).await?;
        if !check.blockers.is_empty() {
            return Err(EventError::Validation(check.blockers.join(" ")));
        }
        let report = self.repository.event_report(event_id).await?;
        let missing = report.map(|r| r.content).unwrap_or_default().missing(facts.over_budget());
        if !missing.is_empty() {
            return Err(EventError::Validation(format!("Báo cáo còn thiếu: {}", missing.join("; "))));
        }
        if !check.warnings.is_empty() && !input.acknowledge_warnings {
            return Err(EventError::Validation(format!("Vui lòng xác nhận đã xem các cảnh báo: {}", check.warnings.join(" "))));
        }
        let name = check.event_name.clone();
        let announce = move |_: &EventReport| {
            vec![OutboxEvent::new("event.report_submitted", "event", event_id).notify(NewNotification {
                recipient_id: None,
                recipient_permission: Some(perm::EVENT_SUPERVISE),
                title: "Báo cáo tổng kết chờ duyệt".into(),
                body: Some(name.clone()),
                link: Some(report_link(event_id)),
            })]
        };
        self.repository.move_event_report(event_id, p.user_id, "submitted", None, &announce).await?;
        self.event_report(p, event_id).await
    }

    /// Quản lý chung duyệt ⇒ đóng sự kiện; trả lại ⇒ quản lý sự kiện sửa và gửi lại. Người gửi không tự duyệt.
    pub async fn review_event_report(&self, p: &Principal, event_id: Uuid, input: ReviewReport) -> Result<ReportView, EventError> {
        if !p.is_supervisor() {
            return Err(EventError::Forbidden);
        }
        let report = self
            .repository
            .event_report(event_id)
            .await?
            .filter(|r| r.status == "submitted")
            .ok_or_else(|| EventError::Locked("Chưa có báo cáo nào đang chờ duyệt".into()))?;
        if report.submitted_by == Some(p.user_id) {
            return Err(EventError::Locked("Người gửi báo cáo không tự duyệt – cần một quản lý khác".into()));
        }
        let note = input.note.map(|n| n.trim().chars().take(1000).collect::<String>()).filter(|n| !n.is_empty());
        match input.decision.as_str() {
            "approve" => {
                let (check, facts) = self.report_facts(p, event_id).await?;
                if !check.blockers.is_empty() {
                    return Err(EventError::Validation(check.blockers.join(" ")));
                }
                let snapshot = serde_json::to_value(&facts).map_err(|_| EventError::Internal)?;
                self.complete_event(p, event_id, check, report.content.result_summary.clone(), snapshot).await?;
            }
            "return" => {
                let note = note.ok_or_else(|| EventError::Validation("Nhập nội dung cần bổ sung khi trả lại báo cáo".into()))?;
                let event = self.repository.get_event(event_id).await?;
                let to = report.submitted_by.unwrap_or(event.event_manager_id);
                let body = format!("{}: {note}", event.name);
                let announce = move |_: &EventReport| {
                    vec![OutboxEvent::new("event.report_returned", "event", event_id).notify(notify(to, "Báo cáo tổng kết cần bổ sung", body.clone(), report_link(event_id)))]
                };
                self.repository.move_event_report(event_id, p.user_id, "returned", Some(note), &announce).await?;
            }
            _ => return Err(EventError::Validation("Quyết định phải là duyệt hoặc trả lại".into())),
        }
        self.event_report(p, event_id).await
    }

    /// Bản khách hàng: trong sự kiện có tiến độ + kết quả đã công bố, sau khi duyệt có thêm lời tổng kết
    pub async fn customer_report(&self, p: &Principal, event_id: Uuid) -> Result<CustomerReport, EventError> {
        let (event, access) = self.event_access(p, event_id).await?;
        if !access.manage && !access.customer {
            return Err(EventError::Forbidden);
        }
        let report = self.repository.event_report(event_id).await?;
        let approved = report.as_ref().is_some_and(|r| r.status == "approved");
        // Khách chỉ đọc lời tổng kết đã duyệt; quản lý xem trước được bản đang soạn
        let shown = report.filter(|_| approved || access.manage);
        let text = |value: &str| Some(value.to_owned()).filter(|v| !v.is_empty());
        let tasks = self.repository.report_tasks(event_id).await?;
        let pay = self.repository.payment_view(event_id, event.name.clone()).await?;
        Ok(CustomerReport {
            approved,
            summary: shown.as_ref().and_then(|r| text(&r.content.customer_summary)),
            recommendation: shown.as_ref().and_then(|r| text(&r.content.customer_recommendation)),
            approved_at: shown.as_ref().filter(|_| approved).and_then(|r| r.reviewed_at),
            tasks_total: tasks.len() as i64,
            tasks_done: tasks.iter().filter(|t| t.status == "done").count() as i64,
            outputs: tasks
                .into_iter()
                .filter(|t| t.customer_visible)
                .filter_map(|t| {
                    let (task_id, title, phase, finished_at) = (t.id, t.title, t.phase, t.finished_at);
                    t.customer_output.map(|output| SharedOutput { task_id, title, phase, output, finished_at })
                })
                .collect(),
            contract_total: pay.required_total - pay.change_total,
            change_total: pay.change_total,
            paid_total: pay.paid_total,
            remaining: pay.remaining,
        })
    }

    // ------------------------------------------------------------ dự toán công việc
    pub async fn task_estimates(&self, p: &Principal, task_id: Uuid) -> Result<TaskEstimates, EventError> {
        let (event, access) = self.ensure_task_staff(p, task_id).await?;
        if !access.manage && !self.repository.is_task_assignee(task_id, p.user_id).await? {
            return Err(EventError::Forbidden);
        }
        let (budget, _) = self.repository.task_costs(task_id).await?;
        Ok(TaskEstimates {
            budget,
            suggestion: self.repository.suggest_estimate(task_id).await?,
            items: self.repository.task_estimates(event.id, Some(task_id)).await?,
            can_review: access.manage,
        })
    }

    pub async fn event_estimates(&self, p: &Principal, event_id: Uuid) -> Result<Vec<TaskEstimate>, EventError> {
        self.ensure_manage(p, event_id).await?;
        self.repository.task_estimates(event_id, None).await
    }

    pub async fn propose_estimate(&self, p: &Principal, task_id: Uuid, mut input: NewTaskEstimate) -> Result<TaskEstimate, EventError> {
        let (event, access) = self.ensure_task_staff(p, task_id).await?;
        if !access.manage && !self.repository.is_task_assignee(task_id, p.user_id).await? {
            return Err(EventError::Forbidden);
        }
        if matches!(event.status, EventStatus::Completed | EventStatus::Cancelled) {
            return Err(EventError::Locked("Sự kiện đã kết thúc – không đề xuất dự toán".into()));
        }
        let amount = clean_estimate(&mut input)?;
        let (manager, approved) = (event.event_manager_id, access.manage);
        let announce = move |saved: &TaskEstimate| {
            if approved {
                return Vec::new();
            }
            let body = format!("{}: {}", saved.task_title, vnd(saved.amount));
            let link = format!("/app/events/{}?tab=tasks&task={task_id}", saved.event_id);
            vec![OutboxEvent::new("task.estimate_proposed", "task", task_id).notify(notify(manager, "Nhân viên đề xuất dự toán", body, link))]
        };
        self.repository.insert_task_estimate(event.id, task_id, p.user_id, &input, amount, approved, &announce).await
    }

    pub async fn review_estimate(&self, p: &Principal, id: Uuid, input: CostReview) -> Result<TaskEstimate, EventError> {
        let current = self.repository.get_task_estimate(id).await?;
        self.ensure_manage(p, current.event_id).await?;
        let reason = input.reason.map(|r| r.trim().chars().take(500).collect::<String>()).filter(|r| !r.is_empty());
        let approve = match input.decision.as_str() {
            "approve" => true,
            "reject" if reason.is_some() => false,
            "reject" => return Err(EventError::Validation("Nhập lý do từ chối đề xuất".into())),
            _ => return Err(EventError::Validation("Quyết định phải là duyệt hoặc từ chối".into())),
        };
        let announce = move |saved: &TaskEstimate| {
            let title = if saved.status == "approved" { "Dự toán của bạn đã được duyệt" } else { "Dự toán của bạn bị từ chối" };
            let body = format!("{}: {}", saved.task_title, saved.reject_reason.clone().unwrap_or_else(|| vnd(saved.amount)));
            vec![OutboxEvent::new("task.estimate_reviewed", "task", saved.task_id).notify(notify(saved.proposed_by, title, body, format!("/app/my-tasks?task={}", saved.task_id)))]
        };
        self.repository.review_task_estimate(id, p.user_id, approve, reason, &announce).await
    }

    // ------------------------------------------------------------ công bố kết quả cho khách
    /// Khách: việc không chia sẻ ⇒ 404, không lộ là có tồn tại
    pub async fn task_output(&self, p: &Principal, task_id: Uuid) -> Result<TaskOutput, EventError> {
        let (_, access) = self.task_access(p, task_id).await?;
        let task = self.repository.task_detail(task_id).await?.ok_or(EventError::NotFound)?.task;
        if !access.staff && !task.is_customer_visible {
            return Err(EventError::NotFound);
        }
        Ok(TaskOutput { task_id, visible: task.is_customer_visible, output: task.customer_output, report_ids: self.repository.task_report_ids(task_id).await? })
    }

    pub async fn share_task(&self, p: &Principal, task_id: Uuid, input: ShareTask) -> Result<TaskOutput, EventError> {
        let (_, access) = self.task_access(p, task_id).await?;
        if !access.manage {
            return Err(EventError::Forbidden);
        }
        let output = input.output.map(|o| o.trim().chars().take(2000).collect::<String>()).filter(|o| !o.is_empty());
        self.repository.share_task(task_id, input.visible, output).await?;
        self.task_output(p, task_id).await
    }
}
