    pub async fn list_events(
        &self,
        p: &Principal,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<Event>, EventError> {
        let (customer, member) = if p.is_admin() {
            (None, None)
        } else if p.has_role("customer") {
            (Some(p.user_id), None)
        } else {
            (None, Some(p.user_id))
        };
        self.repository
            .list_events(customer, member, limit.clamp(1, 100), offset.max(0))
            .await
    }
    pub async fn add_member(
        &self,
        p: &Principal,
        id: Uuid,
        input: AddMember,
    ) -> Result<(), EventError> {
        p.ensure_any_role(&["event_manager"])?;
        if self.repository.event_manager(id).await? != p.user_id && !p.is_admin() {
            return Err(EventError::Forbidden);
        }
        self.repository.add_member(id, p.user_id, input).await
    }
    pub async fn update_event(
        &self,
        p: &Principal,
        id: Uuid,
        input: UpdateEvent,
    ) -> Result<Event, EventError> {
        p.ensure_any_role(&["event_manager"])?;
        if !p.is_admin() && self.repository.event_manager(id).await? != p.user_id {
            return Err(EventError::Forbidden);
        }
        if input
            .name
            .as_ref()
            .is_some_and(|name| name.trim().is_empty() || name.chars().count() > 200)
        {
            return Err(EventError::Validation(
                "name must contain 1 to 200 characters".into(),
            ));
        }
        if input.guest_count.is_some_and(|count| count <= 0)
            || input.budget.is_some_and(|amount| amount < 0)
        {
            return Err(EventError::Validation(
                "guest_count must be positive and budget cannot be negative".into(),
            ));
        }
        let current = self.repository.get_event(id).await?;
        let start = input.start_time.or(current.start_time);
        let end = input.end_time.or(current.end_time);
        if start.zip(end).is_some_and(|(start, end)| end <= start) {
            return Err(EventError::Validation(
                "end_time must be later than start_time".into(),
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
        p.ensure_any_role(&["event_manager"])?;
        if input
            .event_manager_id
            .is_some_and(|manager| manager != p.user_id)
            && !p.is_admin()
        {
            return Err(EventError::Forbidden);
        }
        if self.repository.quotation_request(quotation_id).await? != request_id
            || self.repository.quotation_status(quotation_id).await? != QuotationStatus::Accepted
        {
            return Err(EventError::Conflict);
        }
        if !p.is_admin() && self.repository.request_manager(request_id).await? != Some(p.user_id) {
            return Err(EventError::Forbidden);
        }
        let name = clean_required(&input.name, "name", 200)?;
        if input.guest_count.is_some_and(|count| count <= 0)
            || input.budget.is_some_and(|amount| amount < 0)
        {
            return Err(EventError::Validation(
                "guest_count must be positive and budget cannot be negative".into(),
            ));
        }
        if input
            .start_time
            .zip(input.end_time)
            .is_some_and(|(start, end)| end <= start)
        {
            return Err(EventError::Validation(
                "end_time must be later than start_time".into(),
            ));
        }
        self.repository
            .create_event(
                request_id,
                quotation_id,
                p.user_id,
                CreateEvent { name, ..input },
            )
            .await
    }

    pub async fn transition_event(
        &self,
        p: &Principal,
        id: Uuid,
        input: EventTransition,
    ) -> Result<Event, EventError> {
        p.ensure_any_role(&["event_manager"])?;
        let current = self.repository.get_event(id).await?.status;
        if !valid_event_transition(&current, &input.status) {
            return Err(EventError::Conflict);
        }
        if input.status == EventStatus::Completed {
            let tasks = self
                .repository
                .list_tasks(id, p.user_id, p.is_admin())
                .await?;
            if tasks.iter().any(|task| task.status != TaskStatus::Done) {
                return Err(EventError::Conflict);
            }
        }
        self.repository.transition_event(id, p.user_id, input).await
    }
    pub async fn get_event(&self, p: &Principal, id: Uuid) -> Result<Event, EventError> {
        if !p.is_admin() && !self.repository.can_view_event(id, p.user_id).await? {
            return Err(EventError::Forbidden);
        }
        self.repository.get_event(id).await
    }
