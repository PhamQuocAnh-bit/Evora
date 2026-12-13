    pub async fn create_quotation(
        &self,
        p: &Principal,
        id: Uuid,
        mut input: CreateQuotation,
    ) -> Result<Quotation, EventError> {
        p.ensure_any_role(&["event_manager"])?;
        if !p.is_admin() && self.repository.request_manager(id).await? != Some(p.user_id) {
            return Err(EventError::Forbidden);
        }
        if input
            .valid_until
            .is_some_and(|date| date < chrono::Utc::now().date_naive())
        {
            return Err(EventError::Validation(
                "valid_until cannot be in the past".into(),
            ));
        }
        for item in &mut input.items {
            item.item_name = clean_required(&item.item_name, "item_name", 200)?;
        }
        calculate_quotation_total(&input.items)?;
        self.repository.create_quotation(id, p.user_id, input).await
    }

    pub async fn send_quotation(&self, p: &Principal, id: Uuid) -> Result<Quotation, EventError> {
        p.ensure_any_role(&["event_manager"])?;
        let request_id = self.repository.quotation_request(id).await?;
        if !p.is_admin() && self.repository.request_manager(request_id).await? != Some(p.user_id) {
            return Err(EventError::Forbidden);
        }
        if self.repository.quotation_status(id).await? != QuotationStatus::Draft {
            return Err(EventError::Conflict);
        }
        self.repository.send_quotation(id, p.user_id).await
    }

    pub async fn respond_quotation(
        &self,
        p: &Principal,
        id: Uuid,
        input: QuotationResponseInput,
    ) -> Result<QuotationResponse, EventError> {
        p.ensure_any_role(&["customer"])?;
        if self.repository.quotation_status(id).await? != QuotationStatus::Sent {
            return Err(EventError::Conflict);
        }
        if !matches!(
            input.response_type.as_str(),
            "accepted" | "revision_requested" | "rejected"
        ) {
            return Err(EventError::Validation(
                "response_type must be accepted, revision_requested, or rejected".into(),
            ));
        }
        let request_id = self.repository.quotation_request(id).await?;
        let customer_id = self.repository.request_customer(request_id).await?;
        if customer_id != Some(p.user_id) {
            return Err(EventError::Forbidden);
        }
        self.repository
            .respond_quotation(id, p.user_id, input)
            .await
    }

    pub async fn list_quotations(
        &self,
        p: &Principal,
        id: Uuid,
    ) -> Result<Vec<Quotation>, EventError> {
        self.get_request(p, id).await?;
        self.repository
            .list_quotations(id, p.has_role("customer"))
            .await
    }

