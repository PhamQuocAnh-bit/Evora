    pub async fn event_summary(
        &self,
        p: &Principal,
        event_id: Uuid,
    ) -> Result<EventSummary, EventError> {
        p.ensure_any_role(&["event_manager"])?;
        if !p.is_admin() && self.repository.event_manager(event_id).await? != p.user_id {
            return Err(EventError::Forbidden);
        }
        self.repository.get_event_summary(event_id).await
    }

    pub async fn list_costs(
        &self,
        p: &Principal,
        event_id: Uuid,
    ) -> Result<Vec<EventCost>, EventError> {
        if !p.is_admin() && self.repository.event_manager(event_id).await? != p.user_id {
            return Err(EventError::Forbidden);
        }
        self.repository.list_costs(event_id).await
    }

    pub async fn get_event_review(
        &self,
        p: &Principal,
        event_id: Uuid,
    ) -> Result<Option<EventReview>, EventError> {
        if !p.is_admin() && !self.repository.can_view_event(event_id, p.user_id).await? {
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
        p.ensure_any_role(&["event_manager"])?;
        if self.repository.event_manager(event_id).await? != p.user_id && !p.is_admin() {
            return Err(EventError::Forbidden);
        }
        let cost_name = clean_required(&input.cost_name, "cost_name", 200)?;
        if !matches!(input.cost_type.as_str(), "estimated" | "actual" | "extra") || input.amount < 0
        {
            return Err(EventError::Validation(
                "cost_type is invalid or amount is negative".into(),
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
        p.ensure_any_role(&["customer"])?;
        if !(1..=5).contains(&input.rating) {
            return Err(EventError::Validation(
                "rating must be between 1 and 5".into(),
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

