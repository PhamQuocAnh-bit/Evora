use super::*;

pub(super) fn money(value: i64) -> String {
    let digits = value.abs().to_string();
    let mut out = String::new();
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push('.');
        }
        out.push(ch);
    }
    format!("{}{} ₫", if value < 0 { "-" } else { "" }, out)
}

fn trimmed(value: &mut Option<String>, field: &str, max: usize) -> Result<(), EventError> {
    if let Some(v) = value.as_deref().map(str::trim) {
        if v.chars().count() > max {
            return Err(EventError::Validation(format!("{} tối đa {max} ký tự", field_label(field))));
        }
        *value = (!v.is_empty()).then(|| v.to_owned());
    }
    Ok(())
}

/// UC-06 7a: báo Quản lý (người lập) + CSKH phụ trách khi báo giá hết hiệu lực
fn expiry_outbox(item: &ExpiredQuotation) -> Vec<OutboxEvent> {
    let manager = item.assigned_manager_id.unwrap_or(item.created_by);
    let mut recipients = vec![manager];
    if let Some(sales) = item.received_by.filter(|sales| *sales != manager) {
        recipients.push(sales);
    }
    let body = if item.request_moved { "Hồ sơ đã chuyển về \"Chờ lập báo giá\" – vui lòng lập phiên bản mới" } else { "Khách hàng không còn phản hồi được báo giá này" };
    let mut event = OutboxEvent::new("quotation.expired", "quotation", item.quotation_id);
    for recipient in recipients {
        event = event.notify(NewNotification {
            recipient_id: Some(recipient),
            recipient_permission: None,
            title: format!("Báo giá {} đã hết hiệu lực", item.quotation_code),
            body: Some(body.into()),
            link: Some(format!("/app/quotations/{}", item.quotation_id)),
        });
    }
    vec![event]
}

/// UC-05 bước 15-16: thông báo trên tài khoản khách (nếu có) + email báo giá
fn quotation_sent_outbox(request: &EventRequest, sent: &Quotation) -> OutboxEvent {
    let id = sent.id;
    let customer = request.requester_user_id.or(request.customer_id);
    let mut event = OutboxEvent::new("quotation.sent", "quotation", id);
    if let Some(customer) = customer {
        event = event.notify(NewNotification {
            recipient_id: Some(customer),
            recipient_permission: None,
            title: "Bạn có báo giá mới cần xác nhận".into(),
            body: Some(format!("{} – {} · hiệu lực đến {}", request.event_type, money(sent.total_amount), sent.valid_until.map(|d| d.format("%d/%m/%Y").to_string()).unwrap_or_default())),
            link: Some(format!("/khach-hang/bao-gia/{id}")),
        });
    }
    let mut body = format!(
        "Kính gửi {},\n\nEvora gửi Quý khách báo giá {} (phiên bản {}) cho sự kiện \"{}\".\n\n",
        request.requester_name, sent.quotation_code, sent.version, request.event_type
    );
    for (index, item) in sent.items.iter().enumerate() {
        body.push_str(&format!("{}. {} – {} {} x {} = {}\n", index + 1, item.item_name, item.quantity, item.unit.clone().unwrap_or_default(), money(item.unit_price), money(item.total_price)));
    }
    body.push_str(&format!("\nTổng giá trị: {}\nHiệu lực đến: {}\nPhương thức thanh toán: {}\nGiai đoạn thanh toán: {}\n",
        money(sent.total_amount),
        sent.valid_until.map(|d| d.format("%d/%m/%Y").to_string()).unwrap_or_default(),
        sent.payment_method.clone().unwrap_or_default(),
        sent.payment_schedule.clone().or(sent.payment_terms.clone()).unwrap_or_default()));
    if let Some(conditions) = &sent.service_conditions { body.push_str(&format!("Điều kiện cung cấp dịch vụ: {conditions}\n")); }
    if let Some(notes) = &sent.customer_notes { body.push_str(&format!("Lưu ý: {notes}\n")); }
    body.push_str(if customer.is_some() {
        "\nQuý khách vui lòng đăng nhập Evora (mục Báo giá của tôi) để Đồng ý, Yêu cầu điều chỉnh hoặc Từ chối báo giá.\n"
    } else {
        "\nQuý khách vui lòng phản hồi qua email này hoặc liên hệ chuyên viên tư vấn của Evora.\n"
    });
    event.email(request.requester_email.clone(), format!("Báo giá {} – {}", sent.quotation_code, request.event_type), body)
}

/// GĐ6: doanh thu trước VAT (tạm tính − chiết khấu) so với tổng giá vốn của báo giá
pub(super) fn quotation_finance(q: &Quotation) -> FinanceCheck {
    let subtotal: i64 = q.items.iter().map(|item| item.total_price).sum();
    finance_check(subtotal + q.charges_total - q.discount_amount, q.cost_total.unwrap_or(0))
}

impl EventUseCases {
    /// UC-06 7a (T-004): đánh dấu báo giá hết hiệu lực – dùng chung cho job nền và mọi thao tác báo giá.
    /// Thông báo Quản lý + CSKH ghi outbox trong CÙNG giao dịch đổi trạng thái (T-310). Trả về số báo giá vừa hết hạn.
    pub async fn expire_due_quotations(&self, scope: ExpireScope) -> Result<usize, EventError> {
        let expired = self.repository.expire_quotations(vietnam_today(chrono::Utc::now()), scope.clone(), &expiry_outbox).await?;
        for item in &expired {
            if item.request_moved {
                if let Ok(request) = self.repository.get_request(item.request_id).await {
                    self.publish_request(&request, None);
                }
            }
        }
        if !expired.is_empty() {
            tracing::info!(count = expired.len(), ?scope, "quotations expired");
        }
        Ok(expired.len())
    }

    /// Quản lý được giao hồ sơ (hoặc người giám sát) mới được lập / sửa / gửi báo giá
    async fn ensure_quotation_owner(&self, p: &Principal, request_id: Uuid) -> Result<EventRequest, EventError> {
        p.ensure_permission(perm::QUOTATION_MANAGE)?;
        // Hết hạn được xác định trước khi kiểm trạng thái hồ sơ (không phụ thuộc job nền)
        self.expire_due_quotations(ExpireScope::Request(request_id)).await?;
        let request = self.repository.get_request(request_id).await?;
        if !p.is_supervisor() && request.assigned_manager_id != Some(p.user_id) {
            return Err(EventError::Forbidden);
        }
        Ok(request)
    }

    /// Kiểm tra / chuẩn hóa nội dung báo giá (UC-05 bước 8-12, 13a)
    fn clean_quotation(input: &mut CreateQuotation) -> Result<(), EventError> {
        if is_past_validity(input.valid_until, vietnam_today(chrono::Utc::now())) {
            return Err(EventError::Validation("Thời hạn hiệu lực không được ở quá khứ".into()));
        }
        for item in &mut input.items {
            item.item_name = clean_required(&item.item_name, "item_name", 200)?;
            item.unit = item.unit.as_ref().map(|unit| unit.trim().chars().take(30).collect()).filter(|unit: &String| !unit.is_empty());
            // GĐ6: nhóm hạng mục, chi tiết setup / nhân sự / vật tư
            item.category = item.category.as_ref().map(|c| c.trim().chars().take(100).collect()).filter(|c: &String| !c.is_empty());
            clean_details(&mut item.details)?;
            trimmed(&mut item.description, "description", 2000)?;
            trimmed(&mut item.note, "note", 1000)?;
        }
        input.template_code = input.template_code.as_ref().map(|c| c.trim().to_owned()).filter(|c| !c.is_empty());
        if input.extra_charges.len() > 20 || input.adjustments.len() > 20 {
            return Err(EventError::Validation("Tối đa 20 chi phí tổng hợp và 20 khoản điều chỉnh".into()));
        }
        for charge in &mut input.extra_charges {
            charge.name = clean_required(&charge.name, "Tên chi phí tổng hợp", 150)?;
        }
        for adjustment in &mut input.adjustments {
            adjustment.name = clean_required(&adjustment.name, "Tên khoản điều chỉnh", 150)?;
        }
        for (field, value) in [
            ("payment_terms", &mut input.payment_terms),
            ("payment_method", &mut input.payment_method),
            ("payment_schedule", &mut input.payment_schedule),
            ("service_conditions", &mut input.service_conditions),
            ("customer_notes", &mut input.customer_notes),
            ("included_costs", &mut input.included_costs),
            ("excluded_costs", &mut input.excluded_costs),
            ("note", &mut input.note),
        ] {
            trimmed(value, field, 5000)?;
        }
        if !input.items.is_empty() {
            let subtotal = calculate_quotation_total(&input.items)?;
            quotation_totals(subtotal, &mut input.extra_charges.clone(), input.discount_amount.unwrap_or(0), input.vat_rate.unwrap_or(0), &input.adjustments)?;
        }
        Ok(())
    }

    /// UC-05: lập báo giá (lưu nháp). Chỉ khi hồ sơ "Chờ lập báo giá" (hoặc "Chờ điều chỉnh báo giá" – lập phiên bản mới).
    pub async fn create_quotation(&self, p: &Principal, id: Uuid, mut input: CreateQuotation) -> Result<Quotation, EventError> {
        let request = self.ensure_quotation_owner(p, id).await?;
        if !quotation_creation_allowed(&request.status) {
            return Err(EventError::Conflict);
        }
        Self::clean_quotation(&mut input)?;
        if input.items.is_empty() {
            return Err(EventError::Validation("Báo giá cần ít nhất 1 hạng mục".into()));
        }
        self.ensure_template(&input).await?;
        self.repository.create_quotation(id, p.user_id, input).await
    }

    /// UC-05 8a: sửa bản nháp
    pub async fn update_quotation(&self, p: &Principal, id: Uuid, mut input: CreateQuotation) -> Result<Quotation, EventError> {
        let request_id = self.repository.quotation_request(id).await?;
        self.ensure_quotation_owner(p, request_id).await?;
        Self::clean_quotation(&mut input)?;
        if input.items.is_empty() {
            return Err(EventError::Validation("Báo giá cần ít nhất 1 hạng mục".into()));
        }
        self.ensure_template(&input).await?;
        self.repository.update_quotation(id, input).await
    }

    /// UC-05 bước 12-18: kiểm tra đầy đủ → gửi (tài khoản + email) → báo giá "Chờ xác nhận", hồ sơ "Chờ phản hồi báo giá"
    pub async fn send_quotation(&self, p: &Principal, id: Uuid) -> Result<Quotation, EventError> {
        let request_id = self.repository.quotation_request(id).await?;
        let request = self.ensure_quotation_owner(p, request_id).await?;
        let draft = self.repository.get_quotation(id).await?;
        if draft.status != QuotationStatus::Draft {
            return Err(EventError::Conflict);
        }
        let mut missing = Vec::new();
        if draft.items.is_empty() { missing.push("Hạng mục dịch vụ"); }
        if draft.items.iter().any(|i| i.unit_price <= 0) { missing.push("Đơn giá của mọi hạng mục"); }
        match draft.valid_until {
            None => missing.push("Thời hạn hiệu lực"),
            Some(date) if is_past_validity(Some(date), vietnam_today(chrono::Utc::now())) => missing.push("Thời hạn hiệu lực (đã qua)"),
            _ => {}
        }
        if draft.payment_method.is_none() { missing.push("Phương thức thanh toán"); }
        if draft.payment_schedule.is_none() && draft.payment_terms.is_none() { missing.push("Các giai đoạn / thời hạn thanh toán"); }
        if !missing.is_empty() {
            return Err(EventError::Validation(format!("Báo giá còn thiếu: {}", missing.join("; "))));
        }
        // T-800: lập từ mẫu / đã nhập giá vốn ⇒ mọi hạng mục phải có giá vốn (không lách kiểm tra biên bằng dòng trống)
        let costs: Vec<(&str, i64)> = draft.items.iter().map(|i| (i.item_name.as_str(), i.unit_cost.unwrap_or(0))).collect();
        if let Some(error) = quotation_cost_error(draft.template_code.is_some(), &costs) {
            return Err(EventError::Validation(error));
        }
        // GĐ6 (góp ý GVHD): đã nhập giá vốn thì biên lợi nhuận gộp phải ≥ 20% giá trị trước VAT
        if let Some(error) = quotation_margin_error(&quotation_finance(&draft)) {
            return Err(EventError::Validation(error));
        }
        // Kênh 1 (tài khoản, nếu khách có) + kênh 2 (email – luôn gửi; khách chưa có tài khoản thì là kênh duy nhất,
        // UC-05 16a): ghi outbox CÙNG giao dịch gửi báo giá (T-310)
        let sent = self.repository.send_quotation(id, p.user_id, &|sent: &Quotation| vec![quotation_sent_outbox(&request, sent)]).await?;
        self.publish_request(&self.repository.get_request(request_id).await?, None);
        Ok(sent)
    }

    /// UC-06: khách phản hồi báo giá của mình
    pub async fn respond_quotation(&self, p: &Principal, id: Uuid, mut input: QuotationResponseInput) -> Result<QuotationResponse, EventError> {
        p.ensure_permission(perm::QUOTATION_RESPOND)?;
        let request_id = self.repository.quotation_request(id).await?;
        let request = self.repository.get_request(request_id).await?;
        if request.requester_user_id != Some(p.user_id) && request.customer_id != Some(p.user_id) {
            return Err(EventError::Forbidden);
        }
        // UC-06 7a: quá hạn → đánh dấu hết hiệu lực (hồ sơ về "Chờ lập báo giá") và không cho phản hồi
        if self.expire_due_quotations(ExpireScope::Quotation(id)).await? > 0 {
            return Err(EventError::QuotationExpired);
        }
        trimmed(&mut input.message, "message", 5000)?;
        match input.response_type.as_str() {
            "accepted" => input.revisions.clear(),
            "revision_requested" => {
                input.revisions.retain(|r| !r.request.trim().is_empty());
                if input.revisions.is_empty() {
                    return Err(EventError::Validation("Vui lòng chọn hạng mục và nhập nội dung muốn điều chỉnh".into()));
                }
                if input.revisions.iter().any(|r| r.request.chars().count() > 2000) {
                    return Err(EventError::Validation("Nội dung điều chỉnh tối đa 2000 ký tự mỗi hạng mục".into()));
                }
            }
            "rejected" => {
                input.revisions.clear();
                if input.message.is_none() {
                    return Err(EventError::Validation("Vui lòng nhập lý do từ chối báo giá".into()));
                }
            }
            _ => return Err(EventError::Validation("Phản hồi báo giá phải là đồng ý, yêu cầu chỉnh sửa hoặc từ chối".into())),
        }
        // UC-06 bước 15 / 11a8 / 11b6: thông báo Quản lý – ghi outbox CÙNG giao dịch phản hồi (T-310).
        // Mã báo giá / người lập không đổi nên đọc trước giao dịch.
        let quotation = self.repository.get_quotation(id).await?;
        let manager = request.assigned_manager_id.unwrap_or(quotation.created_by);
        let (title, detail) = match input.response_type.as_str() {
            "accepted" => ("Khách hàng đã xác nhận báo giá", "Hồ sơ chờ tạo sự kiện".to_owned()),
            "revision_requested" => ("Khách hàng yêu cầu điều chỉnh báo giá", format!("{} hạng mục cần điều chỉnh", input.revisions.len())),
            _ => ("Khách hàng từ chối báo giá", format!("Lý do: {}", input.message.clone().unwrap_or_default())),
        };
        let event = OutboxEvent::new("quotation.responded", "quotation", id).notify(NewNotification {
            recipient_id: Some(manager),
            recipient_permission: None,
            title: title.into(),
            body: Some(format!("{} · {} – {detail}", quotation.quotation_code, request.event_type)),
            link: Some(format!("/app/quotations/{id}")),
        });
        let response = match self.repository.respond_quotation(id, p.user_id, input.clone(), &move |_: &QuotationResponse| vec![event.clone()]).await {
            // Vừa qua nửa đêm giữa hai bước: chạy luồng hết hạn dùng chung rồi báo khách
            Err(EventError::QuotationExpired) => {
                self.expire_due_quotations(ExpireScope::Quotation(id)).await?;
                return Err(EventError::QuotationExpired);
            }
            other => other?,
        };
        self.publish_request(&self.repository.get_request(request_id).await?, None);
        Ok(response)
    }

    pub async fn list_quotations(&self, p: &Principal, id: Uuid) -> Result<Vec<Quotation>, EventError> {
        self.get_request(p, id).await?;
        self.expire_due_quotations(ExpireScope::Request(id)).await?;
        // Người không xem được mọi yêu cầu (khách hàng) chỉ thấy báo giá đã gửi, không thấy bản nháp – và không thấy giá vốn (GĐ6)
        let customer_view = !p.has_permission(perm::REQUEST_VIEW_ALL);
        let list = self.repository.list_quotations(id, customer_view).await?;
        Ok(if customer_view { list.into_iter().map(Quotation::hide_costs).collect() } else { list })
    }

    /// GĐ6: mã mẫu báo giá phải tồn tại
    async fn ensure_template(&self, input: &CreateQuotation) -> Result<(), EventError> {
        if let Some(code) = &input.template_code {
            if self.repository.get_template(code).await?.is_none() {
                return Err(EventError::Validation("Mẫu báo giá không tồn tại".into()));
            }
        }
        Ok(())
    }
}
