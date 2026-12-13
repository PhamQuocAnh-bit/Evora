use super::*;

impl EventUseCases {
    /// FR-30: Quản lý / Admin xem toàn bộ; QLSK chỉ sự kiện mình phụ trách; khách hàng, nhân viên → 403
    pub async fn report_overview(&self, p: &Principal, query: OverviewQuery) -> Result<ReportOverview, EventError> {
        let owner = if p.is_supervisor() {
            None
        } else if p.has_permission(perm::EVENT_MANAGE) {
            Some(p.user_id)
        } else {
            return Err(EventError::Forbidden);
        };
        let range = query.range(vietnam_today(chrono::Utc::now()), owner)?;
        self.repository.report_overview(&range).await
    }

    /// T-703: "Hoạt động gần đây" từ `status_histories` – cùng phân quyền với báo cáo tổng quan
    pub async fn recent_activity(&self, p: &Principal, query: ActivityQuery) -> Result<ActivityPage, EventError> {
        let owner = if p.is_supervisor() {
            None
        } else if p.has_permission(perm::EVENT_MANAGE) {
            Some(p.user_id)
        } else {
            return Err(EventError::Forbidden);
        };
        let (limit, offset) = query.page()?;
        let filter = query.filter()?;
        let (items, total) = self.repository.recent_activity(owner, &filter, limit, offset).await?;
        Ok(ActivityPage { items, total, limit, offset, scope: if owner.is_some() { "own" } else { "all" }.into() })
    }

    pub async fn event_summary(
        &self,
        p: &Principal,
        event_id: Uuid,
    ) -> Result<EventSummary, EventError> {
        p.ensure_any_permission(&[perm::EVENT_MANAGE, perm::EVENT_SUPERVISE])?;
        if !p.is_supervisor() && self.repository.event_manager(event_id).await? != p.user_id {
            return Err(EventError::Forbidden);
        }
        self.repository.get_event_summary(event_id).await
    }

    pub async fn list_costs(
        &self,
        p: &Principal,
        event_id: Uuid,
    ) -> Result<Vec<EventCost>, EventError> {
        if !p.is_supervisor() && self.repository.event_manager(event_id).await? != p.user_id {
            return Err(EventError::Forbidden);
        }
        self.repository.list_costs(event_id).await
    }

    pub async fn get_event_review(
        &self,
        p: &Principal,
        event_id: Uuid,
    ) -> Result<Option<EventReview>, EventError> {
        if !p.is_supervisor() && !self.repository.can_view_event(event_id, p.user_id).await? {
            return Err(EventError::Forbidden);
        }
        self.repository.get_event_review(event_id).await
    }
    pub async fn record_cost(
        &self,
        p: &Principal,
        event_id: Uuid,
        input: RecordCost,
    ) -> Result<EventCost, EventError> {
        p.ensure_permission(perm::EVENT_MANAGE)?;
        if self.repository.event_manager(event_id).await? != p.user_id && !p.is_supervisor() {
            return Err(EventError::Forbidden);
        }
        // T-401 (PM Q-T401-2): actual / extra ⇒ bắt buộc công việc + minh chứng, cùng luật UC-13
        if matches!(input.cost_type.as_str(), "actual" | "extra") {
            let event = self.repository.get_event(event_id).await?;
            return self.record_event_cost(p, &event, input).await;
        }
        let cost_name = clean_required(&input.cost_name, "cost_name", 200)?;
        if input.cost_type != "estimated" || input.amount < 0
        {
            return Err(EventError::Validation(
                "Loại chi phí không hợp lệ hoặc số tiền âm".into(),
            ));
        }
        self.repository
            .record_cost(event_id, p.user_id, RecordCost { cost_name, ..input })
            .await
    }
    pub async fn review_event(
        &self,
        p: &Principal,
        event_id: Uuid,
        input: CreateEventReview,
    ) -> Result<EventReview, EventError> {
        p.ensure_permission(perm::EVENT_REVIEW)?;
        if !(1..=5).contains(&input.rating) {
            return Err(EventError::Validation(
                "Điểm đánh giá phải từ 1 đến 5".into(),
            ));
        }
        let event = self.repository.get_event(event_id).await?;
        if event.customer_user_id != Some(p.user_id) {
            return Err(EventError::Forbidden);
        }
        if event.status != EventStatus::Completed {
            return Err(EventError::Conflict);
        }
        self.repository
            .create_event_review(event_id, p.user_id, input)
            .await
    }
}
