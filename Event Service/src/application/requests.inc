    pub async fn list_requests(
        &self,
        principal: &Principal,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<EventRequest>, EventError> {
        if principal.is_admin()
            || principal
                .ensure_any_role(&["sales", "cskh", "event_manager"])
                .is_ok()
        {
            self.repository
                .list_requests(None, limit.clamp(1, 100), offset.max(0))
                .await
        } else if principal.has_role("customer") {
            self.repository
                .list_requests(Some(principal.user_id), limit.clamp(1, 100), offset.max(0))
                .await
        } else {
            Err(EventError::Forbidden)
        }
    }

    pub async fn transition_request(
        &self,
        p: &Principal,
        id: Uuid,
        input: RequestTransition,
    ) -> Result<EventRequest, EventError> {
        let current = self.repository.request_status(id).await?;
        let allowed_actor = match input.status {
            RequestStatus::Received
            | RequestStatus::Consulting
            | RequestStatus::Qualified
            | RequestStatus::AssignedToManager
            | RequestStatus::Rejected
            | RequestStatus::Closed => p.ensure_any_role(&["sales", "cskh"]),
            RequestStatus::Quoted
            | RequestStatus::AwaitingCustomer
            | RequestStatus::Accepted
            | RequestStatus::EventCreated
            | RequestStatus::RevisionRequested => Err(EventError::Forbidden),
            RequestStatus::New => Err(EventError::Forbidden),
        };
        allowed_actor?;
        if !valid_transition(&current, &input.status) {
            return Err(EventError::Conflict);
        }
        if input.status == RequestStatus::AssignedToManager && input.assigned_manager_id.is_none() {
            return Err(EventError::Validation(
                "assigned_manager_id is required when assigning to manager".into(),
            ));
        }
        self.repository
            .set_request_status(id, p.user_id, input)
            .await
    }

    pub async fn add_evaluation(
        &self,
        p: &Principal,
        id: Uuid,
        input: CreateEvaluation,
    ) -> Result<RequestEvaluation, EventError> {
        p.ensure_any_role(&["event_manager"])?;
        if !p.is_admin() && self.repository.request_manager(id).await? != Some(p.user_id) {
            return Err(EventError::Forbidden);
        }
        if !matches!(
            input.feasibility.as_str(),
            "feasible" | "need_more_info" | "not_feasible"
        ) {
            return Err(EventError::Validation(
                "feasibility must be feasible, need_more_info, or not_feasible".into(),
            ));
        }
        if input.estimated_cost.is_some_and(|amount| amount < 0) {
            return Err(EventError::Validation(
                "estimated_cost cannot be negative".into(),
            ));
        }
        self.repository.add_evaluation(id, p.user_id, input).await
    }

    pub async fn list_consultations(
        &self,
        p: &Principal,
        id: Uuid,
    ) -> Result<Vec<Consultation>, EventError> {
        self.get_request(p, id).await?;
        if !p.is_admin()
            && !p.has_role("sales")
            && !p.has_role("cskh")
            && !p.has_role("event_manager")
        {
            return Err(EventError::Forbidden);
        }
        self.repository.list_consultations(id).await
    }

    pub async fn add_consultation(
        &self,
        p: &Principal,
        id: Uuid,
        input: CreateConsultation,
    ) -> Result<Consultation, EventError> {
        p.ensure_any_role(&["sales", "cskh"])?;
        let input = CreateConsultation {
            content: clean_required(&input.content, "content", 10000)?,
            customer_feedback: input.customer_feedback,
            next_action: input.next_action,
            next_follow_up_at: input.next_follow_up_at,
            status_after: input.status_after,
        };
        self.repository.add_consultation(id, p.user_id, input).await
    }

    pub async fn get_request(
        &self,
        principal: &Principal,
        id: Uuid,
    ) -> Result<EventRequest, EventError> {
        let request = self.repository.get_request(id).await?;
        if principal.is_admin()
            || principal
                .ensure_any_role(&["sales", "cskh", "event_manager"])
                .is_ok()
            || self
                .repository
                .can_view_request(id, principal.user_id)
                .await?
        {
            Ok(request)
        } else {
            Err(EventError::Forbidden)
        }
    }

    pub async fn list_evaluations(
        &self,
        p: &Principal,
        id: Uuid,
    ) -> Result<Vec<RequestEvaluation>, EventError> {
        p.ensure_any_role(&["event_manager", "sales", "cskh"])?;
        self.repository.get_request(id).await?;
        self.repository.list_evaluations(id).await
    }

    pub async fn create_request(
        &self,
        principal: Option<&Principal>,
        mut input: CreateRequest,
    ) -> Result<EventRequest, EventError> {
        if let Some(p) = principal {
            p.ensure_any_role(&["customer", "sales", "cskh"])?;
            if p.has_role("customer") {
                input.customer_id = None;
                input.source = Some("website".into());
            }
        } else if input.customer_id.is_some() {
            return Err(EventError::Unauthorized);
        }
        input.requester_name = clean_required(&input.requester_name, "requester_name", 150)?;
        input.requester_email = input.requester_email.trim().to_ascii_lowercase();
        if !input.requester_email.contains('@') || input.requester_email.len() > 254 {
            return Err(EventError::Validation("requester_email is invalid".into()));
        }
        input.requester_phone = clean_required(&input.requester_phone, "requester_phone", 32)?;
        input.event_type = clean_required(&input.event_type, "event_type", 100)?;
        let source = input.source.as_deref().unwrap_or("website");
        if !matches!(source, "website" | "phone" | "email" | "fanpage" | "direct") {
            return Err(EventError::Validation("source is not supported".into()));
        }
        if input.guest_count.is_some_and(|count| count <= 0)
            || input.expected_budget.is_some_and(|amount| amount < 0)
        {
            return Err(EventError::Validation(
                "guest_count must be positive and budget cannot be negative".into(),
            ));
        }
        if input
            .expected_start_time
            .is_some_and(|time| time < chrono::Utc::now())
        {
            return Err(EventError::Validation(
                "expected_start_time cannot be in the past".into(),
            ));
        }
        input.expected_location = input
            .expected_location
            .map(|v| v.trim().to_owned())
            .filter(|v| !v.is_empty());
        input.special_requirements = input
            .special_requirements
            .map(|v| v.trim().to_owned())
            .filter(|v| !v.is_empty());
        Ok(self
            .repository
            .create_request(input, principal.map(|p| p.user_id))
            .await?)
    }

