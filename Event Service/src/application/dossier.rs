use super::*;

/// Trạng thái Hồ sơ mà Sales/CSKH còn được cập nhật / ghi nhận liên hệ / chuyển đánh giá (UC-03)
fn editable_by_sales(status: &RequestStatus) -> bool {
    matches!(status, RequestStatus::Received | RequestStatus::Consulting | RequestStatus::AwaitingCustomerUpdate)
}

fn clean(value: &Option<String>, field: &str, max: usize) -> Result<Option<String>, EventError> {
    match value.as_deref().map(str::trim) {
        None => Ok(None),
        Some(v) if v.chars().count() > max => Err(EventError::Validation(format!("{} tối đa {max} ký tự", field_label(field)))),
        Some(v) => Ok(Some(v.to_owned())),
    }
}

fn blank(value: &Option<String>) -> bool {
    value.as_deref().map(str::trim).unwrap_or_default().is_empty()
}

impl EventUseCases {
    /// Sales/CSKH phụ trách hồ sơ (hoặc người giám sát)
    pub(super) async fn sales_owned_request(&self, p: &Principal, id: Uuid) -> Result<EventRequest, EventError> {
        p.ensure_permission(perm::REQUEST_PROCESS)?;
        let request = self.repository.get_request(id).await?;
        if request.received_by != Some(p.user_id) && !p.is_supervisor() {
            return Err(EventError::Forbidden);
        }
        if !editable_by_sales(&request.status) {
            return Err(EventError::Conflict);
        }
        Ok(request)
    }

    /// Hồ sơ đang ở "Đã tiếp nhận" / "Chờ KH cập nhật" chuyển sang "Đang cập nhật" khi CSKH bắt đầu bổ sung
    async fn mark_updating(&self, p: &Principal, request: &EventRequest, note: &str) -> Result<(), EventError> {
        if matches!(request.status, RequestStatus::Received | RequestStatus::AwaitingCustomerUpdate) {
            self.repository
                .set_request_status(
                    request.id,
                    p.user_id,
                    RequestTransition { status: RequestStatus::Consulting, note: Some(note.into()), assigned_manager_id: None, customer_id: None, expected: Some(request.status.clone()) },
                    &no_outbox,
                )
                .await?;
        }
        Ok(())
    }

    /// UC-03 bước 6-8: cập nhật / bổ sung Hồ sơ sự kiện ("Lưu nháp")
    pub async fn update_dossier(&self, p: &Principal, id: Uuid, mut u: DossierUpdate) -> Result<EventRequest, EventError> {
        let request = self.sales_owned_request(p, id).await?;
        // Luồng: Tiếp nhận → Liên hệ → Tạo hồ sơ – phải liên hệ được khách hàng trước khi lập hồ sơ
        if request.status == RequestStatus::Received {
            return Err(EventError::Validation("Cần ghi nhận liên hệ được với khách hàng trước khi lập hồ sơ sự kiện".into()));
        }
        u.requester_name = clean(&u.requester_name, "requester_name", 150)?;
        u.requester_phone = clean(&u.requester_phone, "requester_phone", 32)?;
        if let Some(phone) = &u.requester_phone {
            let digits: String = phone.chars().filter(|c| c.is_ascii_digit()).collect();
            if !(9..=12).contains(&digits.len()) {
                return Err(EventError::Validation("Số điện thoại người yêu cầu không hợp lệ".into()));
            }
        }
        u.requester_email = clean(&u.requester_email, "requester_email", 254)?.map(|e| e.to_ascii_lowercase());
        if u.requester_email.as_deref().is_some_and(|e| !e.contains('@') || e.starts_with('@') || e.ends_with('@')) {
            return Err(EventError::Validation("Email người yêu cầu không hợp lệ".into()));
        }
        u.customer_company = clean(&u.customer_company, "customer_company", 200)?;
        u.customer_address = clean(&u.customer_address, "customer_address", 255)?;
        validate_customer_profile(&mut u, vietnam_today(chrono::Utc::now()))?;
        // Đổi loại hình yêu cầu mà không gửi lại các phần ⇒ xóa các phần / chi tiết cũ (không còn hợp lệ với loại hình mới)
        if u.request_scope.is_some() && u.request_scope != request.request_scope && u.support_areas.is_none() {
            u.support_areas = Some(Vec::new());
            u.area_details = Some(Default::default());
        }
        validate_request_scope(&mut u, request.request_scope.as_deref())?;
        u.event_type = clean(&u.event_type, "event_type", 100)?;
        u.event_name = clean(&u.event_name, "event_name", 200)?;
        if u.expected_duration_hours.is_some_and(|h| !(1..=720).contains(&h)) {
            return Err(EventError::Validation("Thời gian kéo dài từ 1 giờ đến 30 ngày".into()));
        }
        u.expected_location = clean(&u.expected_location, "expected_location", 500)?;
        u.organization_format = clean(&u.organization_format, "organization_format", 100)?;
        for (field, value) in [
            ("objective", &mut u.objective),
            ("concept", &mut u.concept),
            ("audience", &mut u.audience),
            ("program_outline", &mut u.program_outline),
            ("setup_requirements", &mut u.setup_requirements),
            ("special_requirements", &mut u.special_requirements),
            ("constraints_note", &mut u.constraints_note),
        ] {
            *value = clean(value, field, 5000)?;
        }
        if u.guest_count.is_some_and(|n| n <= 0) || u.expected_budget.is_some_and(|b| b < 0) {
            return Err(EventError::Validation("Số khách phải lớn hơn 0 và ngân sách không được âm".into()));
        }
        if u.expected_start_time.is_some_and(|t| t < chrono::Utc::now()) {
            return Err(EventError::Validation("Thời gian dự kiến tổ chức không được ở quá khứ".into()));
        }
        if let Some(groups) = u.service_groups.take() {
            u.service_groups = Some(crate::domain::normalize_service_groups(groups)?);
        }
        let updated = self.repository.update_dossier(id, &u).await?;
        self.mark_updating(p, &request, "Cập nhật hồ sơ sự kiện").await?;
        self.repository.get_request(updated.id).await
    }

    /// UC-03 bước 3-5 / 2a: ghi nhận một lần liên hệ khách hàng
    pub async fn add_contact(&self, p: &Principal, id: Uuid, mut c: ContactLogInput) -> Result<Consultation, EventError> {
        let request = self.sales_owned_request(p, id).await?;
        let now = chrono::Utc::now();
        if c.contacted_at > now + chrono::Duration::minutes(5) || c.contacted_at < request.created_at - chrono::Duration::days(1) {
            return Err(EventError::Validation("Thời điểm liên hệ phải nằm trong khoảng từ ngày gửi yêu cầu đến hiện tại".into()));
        }
        if !matches!(c.channel.as_str(), "phone" | "email" | "zalo" | "meeting" | "other") {
            return Err(EventError::Validation("Kênh liên hệ phải là điện thoại, email, Zalo, gặp trực tiếp hoặc khác".into()));
        }
        if !matches!(c.result.as_str(), "reached" | "unreachable") {
            return Err(EventError::Validation("Kết quả liên hệ phải là liên hệ được hoặc không liên hệ được".into()));
        }
        c.note = clean(&c.note, "note", 5000)?.filter(|n| !n.is_empty());
        let saved = self.repository.add_contact(id, p.user_id, &c).await?;
        if c.result == "reached" {
            self.mark_updating(p, &request, "Đã liên hệ được khách hàng – lập hồ sơ sự kiện").await?;
        }
        Ok(saved)
    }

    /// Các thông tin bắt buộc còn thiếu để chuyển Quản lý đánh giá (UC-03 bước 10-11)
    pub(super) async fn missing_for_evaluation(&self, r: &EventRequest) -> Result<Vec<&'static str>, EventError> {
        let mut missing = Vec::new();
        let text = |v: &str| v.trim().is_empty();
        if text(&r.requester_name) { missing.push("Họ tên khách hàng"); }
        if text(&r.requester_phone) { missing.push("Số điện thoại"); }
        if text(&r.requester_email) { missing.push("Email"); }
        if text(&r.event_type) { missing.push("Loại sự kiện"); }
        match r.expected_start_time {
            None => missing.push("Thời gian dự kiến"),
            Some(t) if t < chrono::Utc::now() => missing.push("Thời gian dự kiến (đã qua)"),
            _ => {}
        }
        if r.guest_count.is_none() { missing.push("Số lượng khách"); }
        if r.expected_budget.is_none() { missing.push("Ngân sách dự kiến"); }
        if blank(&r.objective) { missing.push("Mục tiêu tổ chức"); }
        if blank(&r.organization_format) { missing.push("Hình thức tổ chức"); }
        if blank(&r.expected_location) { missing.push("Địa điểm / yêu cầu địa điểm"); }
        if blank(&r.audience) { missing.push("Đối tượng tham dự"); }
        if r.request_scope.is_none() { missing.push("Loại hình yêu cầu (trọn gói / từng mảng)"); }
        if r.support_areas.is_empty() { missing.push("Các phần cần hỗ trợ"); }
        if r.service_groups.is_empty() { missing.push("Chi tiết dịch vụ khách hàng cần"); }
        if !self.repository.has_reached_contact(r.id).await? { missing.push("Ít nhất 1 lần liên hệ được với khách hàng"); }
        Ok(missing)
    }

    /// UC-03 bước 9-12: "Chuyển đánh giá" – kiểm tra đủ thông tin, chuyển Quản lý, trạng thái "Chờ đánh giá"
    pub async fn submit_for_evaluation(&self, p: &Principal, id: Uuid, s: SubmitForEvaluation) -> Result<EventRequest, EventError> {
        let request = self.sales_owned_request(p, id).await?;
        let missing = self.missing_for_evaluation(&request).await?;
        if !missing.is_empty() {
            return Err(EventError::Validation(format!("Hồ sơ còn thiếu: {}", missing.join("; "))));
        }
        if s.manager_id == p.user_id {
            return Err(EventError::Validation("manager_id must be another user (Quản lý)".into()));
        }
        let note = clean(&s.note, "note", 2000)?.filter(|n| !n.is_empty()).or_else(|| Some("Chuyển Quản lý lập báo giá".into()));
        let updated = self
            .repository
            .set_request_status(
                id,
                p.user_id,
                // 06/12/2026: bỏ bước đánh giá – Quản lý nhận hồ sơ là lập báo giá ngay (trả về / từ chối nếu không nhận)
                RequestTransition { status: RequestStatus::AwaitingQuotation, note, assigned_manager_id: Some(s.manager_id), customer_id: None, expected: Some(request.status.clone()) },
                &|updated: &EventRequest| {
                    vec![OutboxEvent::new("request.submitted_for_evaluation", "event_request", id).notify(NewNotification {
                        recipient_id: Some(s.manager_id),
                        recipient_permission: None,
                        title: "Hồ sơ sự kiện chờ lập báo giá".into(),
                        body: Some(format!("{} · {}", updated.event_type, updated.requester_name)),
                        link: Some(format!("/app/requests/{id}")),
                    })]
                },
            )
            .await?;
        Ok(updated)
    }

    /// UC-04: Quản lý đánh giá – lưu nháp hoặc chốt kết quả (Đồng ý tiếp nhận / Cần KH xác nhận / Từ chối)
    pub async fn evaluate_request(&self, p: &Principal, id: Uuid, mut e: EvaluationInput) -> Result<RequestEvaluation, EventError> {
        p.ensure_permission(perm::REQUEST_EVALUATE)?;
        let request = self.repository.get_request(id).await?;
        if !p.is_supervisor() && request.assigned_manager_id != Some(p.user_id) {
            return Err(EventError::Forbidden);
        }
        if !matches!(request.status, RequestStatus::AssignedToManager | RequestStatus::Evaluating) {
            return Err(EventError::Conflict);
        }
        // API cũ: feasibility → kết quả
        if e.result.is_none() {
            e.result = e.feasibility.as_deref().map(|f| match f {
                "feasible" => "accept",
                "not_feasible" => "reject",
                _ => "need_customer",
            }.to_owned());
            if e.feasibility.is_some() && e.priority.is_none() {
                e.priority = Some("medium".into());
            }
            if e.result.as_deref() == Some("reject") && blank(&e.notes) {
                e.notes = e.conclusion.clone();
            }
            if e.result.as_deref() == Some("need_customer") && blank(&e.customer_requests) {
                e.customer_requests = e.conclusion.clone();
            }
        }
        for (field, value) in [
            ("scope_note", &mut e.scope_note),
            ("conditions", &mut e.conditions),
            ("notes", &mut e.notes),
            ("risk_note", &mut e.risk_note),
            ("customer_requests", &mut e.customer_requests),
            ("conclusion", &mut e.conclusion),
            ("resource_note", &mut e.resource_note),
        ] {
            *value = clean(value, field, 5000)?.filter(|v| !v.is_empty());
        }
        if e.priority.as_deref().is_some_and(|v| !matches!(v, "low" | "medium" | "high")) {
            return Err(EventError::Validation("Mức ưu tiên phải là thấp, trung bình hoặc cao".into()));
        }
        if e.result.as_deref().is_some_and(|v| !matches!(v, "accept" | "need_customer" | "reject")) {
            return Err(EventError::Validation("Kết quả đánh giá phải là chấp nhận, cần bổ sung từ khách hàng hoặc từ chối".into()));
        }
        if e.estimated_cost.is_some_and(|c| c < 0) {
            return Err(EventError::Validation("Chi phí dự kiến không được âm".into()));
        }
        if e.draft {
            return self.repository.save_evaluation_draft(id, p.user_id, &e).await;
        }
        // Kiểm tra đầy đủ theo kết quả (UC-04 bước 8 / 7a / 7c)
        let mut missing = Vec::new();
        if e.priority.is_none() { missing.push("Mức độ ưu tiên"); }
        let result = e.result.clone().unwrap_or_default();
        match result.as_str() {
            "accept" => if e.scope_note.is_none() { missing.push("Phạm vi dịch vụ/hạng mục có thể đáp ứng") },
            "need_customer" => if e.customer_requests.is_none() { missing.push("Thông tin cần khách hàng xác nhận/cập nhật") },
            "reject" => if e.notes.is_none() { missing.push("Lý do từ chối") },
            _ => missing.push("Kết quả đánh giá"),
        }
        if !missing.is_empty() {
            return Err(EventError::Validation(format!("Phiếu đánh giá còn thiếu: {}", missing.join("; "))));
        }
        let next = match result.as_str() {
            "accept" => RequestStatus::AwaitingQuotation,
            "need_customer" => RequestStatus::AwaitingCustomerUpdate,
            _ => RequestStatus::Rejected,
        };
        // Thông báo kết quả đánh giá – ghi outbox cùng giao dịch chốt phiếu (T-310)
        let mut event = OutboxEvent::new("request.evaluated", "event_request", id);
        if let (Some(customer), "reject") = (request.requester_user_id.or(request.customer_id), result.as_str()) {
            event = event.notify(NewNotification {
                recipient_id: Some(customer),
                recipient_permission: None,
                title: "Yêu cầu tổ chức sự kiện không được tiếp nhận".into(),
                body: Some(format!("{} – Lý do: {}", request.event_type, e.notes.as_deref().unwrap_or_default())),
                link: Some("/khach-hang/yeu-cau".into()),
            });
        }
        if let (Some(owner), true) = (request.received_by, result != "accept") {
            event = event.notify(NewNotification {
                recipient_id: Some(owner),
                recipient_permission: None,
                title: if result == "reject" { "Hồ sơ sự kiện bị từ chối".into() } else { "Cần khách hàng xác nhận/cập nhật thông tin".into() },
                body: Some(format!("{} · {}", request.event_type, request.requester_name)),
                link: Some(format!("/app/requests/{id}")),
            });
        }
        self.repository.finalize_evaluation(id, p.user_id, &e, &result, &next, &request.status, &move |_: &RequestEvaluation| vec![event.clone()]).await
    }

    pub async fn evaluation_draft(&self, p: &Principal, id: Uuid) -> Result<Option<RequestEvaluation>, EventError> {
        p.ensure_any_permission(&[perm::REQUEST_EVALUATE, perm::EVENT_SUPERVISE])?;
        self.repository.evaluation_draft(id).await
    }
}
