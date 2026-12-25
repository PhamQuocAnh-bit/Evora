//! UC-08 Lập kế hoạch tổ chức sự kiện (T-301)
use super::*;

impl EventUseCases {
    /// Chỉ Quản lý sự kiện được phân công phụ trách mới lập / sửa / gửi kế hoạch (UC-08 tiền điều kiện)
    async fn ensure_plan_owner(&self, p: &Principal, event_id: Uuid) -> Result<Event, EventError> {
        p.ensure_permission(perm::EVENT_MANAGE)?;
        let event = self.repository.get_event(event_id).await?;
        if event.event_manager_id != p.user_id {
            return Err(EventError::Forbidden);
        }
        Ok(event)
    }

    /// Xem kế hoạch: QLSK phụ trách hoặc Quản lý (giám sát). Khách hàng / nhân viên không xem kế hoạch nội bộ.
    pub async fn get_plan(&self, p: &Principal, event_id: Uuid) -> Result<PlanView, EventError> {
        let event = self.repository.get_event(event_id).await?;
        let owner = event.event_manager_id == p.user_id && p.has_permission(perm::EVENT_MANAGE);
        if !owner && !p.is_supervisor() {
            return Err(EventError::Forbidden);
        }
        let plan = self.repository.latest_plan(event_id).await?;
        let editable = owner && event.status == EventStatus::New && plan.as_ref().is_none_or(|plan| plan.status.editable());
        Ok(PlanView {
            plan,
            team: self.repository.list_team(event_id).await?,
            phases: self.repository.list_plan_phases(event_id).await?,
            tasks: self.repository.list_tasks(event_id, p.user_id, true).await?,
            quotation: self.repository.get_quotation(event.quotation_id).await?.into(),
            editable,
        })
    }

    /// UC-08 10a: lưu nháp – sự kiện vẫn "Chờ lập kế hoạch"
    pub async fn save_plan_draft(&self, p: &Principal, event_id: Uuid, input: SavePlanInput) -> Result<PlanView, EventError> {
        let event = self.ensure_plan_owner(p, event_id).await?;
        if event.status != EventStatus::New {
            return Err(EventError::Conflict);
        }
        validate_plan_draft(&input)?;
        // Bước 5: thành viên mới của Team dự án phải là Nhân viên thực hiện đang hoạt động (tra danh bạ Identity, fail-closed)
        if let Some(team) = &input.team {
            let current: Vec<Uuid> = self.repository.list_team(event_id).await?.into_iter().map(|m| m.user_id).collect();
            for member in team.iter().filter(|m| !current.contains(&m.user_id)) {
                ensure_staff_role_for_team(self.company.staff_roles(member.user_id).await?.as_deref())?;
            }
        }
        // UC-10 6a: Quản lý sự kiện có sẵn trong team nhưng không cập nhật được tiến độ (thiếu task.update) – giao cho họ thì công việc không thể hoàn thành
        if input.tasks.iter().any(|t| t.assignees().any(|user| user == event.event_manager_id)) {
            ensure_event_staff(self.company.staff_roles(event.event_manager_id).await?.as_deref())?;
        }
        self.repository.save_plan_draft(event_id, p.user_id, input).await?;
        self.get_plan(p, event_id).await
    }

    /// Bước 6: gợi ý kế hoạch – theo chi tiết báo giá (mục = giai đoạn, hạng mục → các việc phải làm); dự phòng: hồ sơ / gói / mẫu
    pub async fn plan_suggestions(&self, p: &Principal, event_id: Uuid) -> Result<EventPlanSuggestion, EventError> {
        let event = self.ensure_plan_owner(p, event_id).await?;
        // 06/12/2026: giai đoạn = các mục trong "Chi tiết báo giá" đã chốt; mỗi hạng mục chia thành các công việc để cung cấp nó
        let quotation = self.repository.get_quotation(event.quotation_id).await?;
        let now = chrono::Utc::now();
        let request = self.repository.get_request(event.event_request_id).await?;
        if let Some(plan) = suggest_plan_from_quotation(&quotation.items, event.start_time, event.end_time, now) {
            // Hồ sơ theo gói: hạng mục có trong gói được chia thành các việc chi tiết của gói
            let Some(package) = self.package_with_item_tasks(event.event_request_id, request.package_id).await? else {
                // Trọn gói: việc điều phối chung không nằm trong báo giá nhưng vẫn phải có trong kế hoạch
                return Ok(if request.request_scope.as_deref() == Some("full") { add_management_tasks(plan, event.start_time, event.end_time, now) } else { plan });
            };
            let quoted: Vec<(Uuid, String)> = quotation.items.iter().map(|item| (item.id, item.item_name.clone())).collect();
            return Ok(detail_plan_by_package(plan, &quoted, &package, event.start_time, event.end_time, now));
        }
        // Báo giá không có hạng mục: theo mục 4 "Chi tiết sự kiện" của hồ sơ – mỗi phần = giai đoạn
        if let Some(plan) = suggest_plan_from_dossier(&request.support_areas, &request.area_details, event.start_time, event.end_time, chrono::Utc::now()) {
            return Ok(plan);
        }
        if let Some(package_id) = request.package_id {
            if let Some(package) = self.repository.get_package(package_id).await? {
                return Ok(package_plan(&package, event.start_time, event.end_time, chrono::Utc::now()));
            }
        }
        let code = quotation.template_code.clone().or_else(|| template_code_for(&event.event_type).map(str::to_owned));
        let template = match code {
            Some(code) => self.repository.get_template(&code).await?,
            None => None,
        };
        Ok(suggest_event_plan(template.as_ref(), &quotation.items, event.start_time, event.end_time, chrono::Utc::now()))
    }

    /// EV-S12: gợi ý theo luật rồi để AI bổ sung việc còn thiếu. Chỉ gửi hạng mục, số lượng, loại sự kiện;
    /// kết quả vẫn là bản gợi ý để QLSK chỉnh, lưu nháp mới kiểm lại bằng validate_plan.
    pub async fn ai_plan_suggestions(&self, p: &Principal, event_id: Uuid) -> Result<AiPlanSuggestion, EventError> {
        let advisor = self.plan_advisor.clone().ok_or(EventError::AiUnavailable)?;
        let event = self.ensure_plan_owner(p, event_id).await?;
        // Mỗi lần gọi tốn phí: chỉ khi kế hoạch còn soạn được (cùng điều kiện `editable` của get_plan)
        let plan = self.repository.latest_plan(event_id).await?;
        if event.status != EventStatus::New || plan.as_ref().is_some_and(|plan| !plan.status.editable()) {
            return Err(EventError::Locked("Kế hoạch không còn ở trạng thái soạn thảo".into()));
        }
        let base = self.plan_suggestions(p, event_id).await?;
        let quotation = self.repository.get_quotation(event.quotation_id).await?;
        let context = ai_plan_context(&event.event_type, event.guest_count, event.start_time, event.end_time, &quotation.items, &base)?;
        let ideas = advisor.suggest_tasks(&context).await?;
        let start = event.start_time.ok_or(EventError::Internal)?;
        Ok(merge_ai_tasks(base, ideas, &quotation.items, start, event.end_time, chrono::Utc::now()))
    }

    /// Gói của hồ sơ có công việc theo hạng mục: ưu tiên bản lúc khách đồng ý, bản đó chưa gắn hạng mục thì dùng gói hiện tại
    async fn package_with_item_tasks(&self, request_id: Uuid, package_id: Option<Uuid>) -> Result<Option<EventPackage>, EventError> {
        let Some(package_id) = package_id else { return Ok(None) };
        let agreed = self.repository.package_snapshot(request_id).await?.filter(|p| p.id == package_id && p.has_item_tasks());
        if agreed.is_some() {
            return Ok(agreed);
        }
        Ok(self.repository.get_package(package_id).await?.filter(EventPackage::has_item_tasks))
    }

    /// UC-08 bước 10-15: kiểm tra đầy đủ → kế hoạch "Chờ xác nhận", sự kiện "Chờ xác nhận kế hoạch", thông báo Quản lý
    pub async fn submit_plan(&self, p: &Principal, event_id: Uuid) -> Result<PlanSubmitted, EventError> {
        let event = self.ensure_plan_owner(p, event_id).await?;
        if event.status != EventStatus::New {
            return Err(EventError::Conflict);
        }
        let phases = self.repository.list_plan_phases(event_id).await?;
        let tasks = self.repository.list_tasks(event_id, p.user_id, true).await?;
        let team = self.repository.list_team(event_id).await?;
        let quoted: Vec<(Uuid, String)> = self.repository.get_quotation(event.quotation_id).await?.items.into_iter().map(|item| (item.id, item.item_name)).collect();
        let mut missing = plan_missing_items(team.len(), &phases, &tasks);
        missing.extend(uncovered_quotation_items(&quoted, &tasks));
        if !missing.is_empty() {
            // UC-08 11a: liệt kê thông tin còn thiếu, giữ nguyên trạng thái (repository kiểm lại TRONG giao dịch gửi – T-309)
            return Err(EventError::Validation(plan_missing_message(&missing)));
        }
        // UC-08 bước 15: báo Quản lý (theo quyền giám sát) – outbox cùng giao dịch gửi kế hoạch (T-310)
        let task_count = tasks.len();
        let announce = |submitted: &PlanSubmitted| {
            vec![OutboxEvent::new("plan.submitted", "event_plan", submitted.plan.id).notify(NewNotification {
                recipient_id: None,
                recipient_permission: Some(perm::EVENT_SUPERVISE),
                title: "Kế hoạch sự kiện chờ xác nhận".into(),
                body: Some(format!("{} – kế hoạch phiên bản {}, {task_count} công việc", event.name, submitted.plan.version)),
                link: Some(format!("/app/events/{event_id}")),
            })]
        };
        self.repository.submit_plan(event_id, p.user_id, &announce).await
    }

    /// UC-09: Quản lý xác nhận / yêu cầu chỉnh sửa kế hoạch, thông báo kết quả cho QLSK
    pub async fn review_plan(&self, p: &Principal, event_id: Uuid, input: PlanReviewInput) -> Result<PlanReviewed, EventError> {
        if !p.is_supervisor() {
            return Err(EventError::Forbidden);
        }
        let note = review_note(input.decision, input.note.as_deref())?;
        // UC-09: báo QLSK kết quả xác nhận – outbox cùng giao dịch (T-310)
        let (decision, actor, reason) = (input.decision, p.user_id, note.clone().unwrap_or_default());
        let announce = move |reviewed: &PlanReviewed| {
            if reviewed.event.event_manager_id == actor {
                return Vec::new();
            }
            let (title, body) = match decision {
                PlanDecision::Approve => ("Kế hoạch đã được xác nhận", format!("{} – phân công có hiệu lực, sẵn sàng triển khai", reviewed.event.name)),
                PlanDecision::RequestRevision => ("Kế hoạch cần chỉnh sửa", format!("{} – {reason}", reviewed.event.name)),
            };
            let mut outbox = vec![OutboxEvent::new("plan.reviewed", "event", reviewed.event.id).notify(NewNotification {
                recipient_id: Some(reviewed.event.event_manager_id),
                recipient_permission: None,
                title: title.into(),
                body: Some(body),
                link: Some(format!("/app/events/{event_id}")),
            })];
            // Kế hoạch được xác nhận = phân công có hiệu lực: báo từng người được giao
            if decision == PlanDecision::Approve && !reviewed.assignees.is_empty() {
                let mut staffing = OutboxEvent::new("event.staffing_completed", "event", reviewed.event.id);
                for (user, count) in &reviewed.assignees {
                    staffing = staffing.notify(NewNotification {
                        recipient_id: Some(*user),
                        recipient_permission: None,
                        title: "Bạn được phân công công việc".into(),
                        body: Some(format!("{} – {count} công việc, vui lòng xem chi tiết và chuẩn bị thực hiện", reviewed.event.name)),
                        link: Some("/app/my-tasks".into()),
                    });
                }
                outbox.push(staffing);
            }
            outbox
        };
        self.repository.review_plan(event_id, p.user_id, input.decision, note, &announce).await
    }
}
