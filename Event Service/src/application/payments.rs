//! T-402 / UC-14: theo dõi và ghi nhận thanh toán (PM chốt Q-T402-1..6, 21/11/2026).
//! - QLSK phụ trách: lập kế hoạch đợt, ghi nhận thanh toán (kèm chứng từ của đợt), ghi kết quả trao đổi (3a5).
//! - Kế toán (`payment.confirm`): hàng đợi chờ xác nhận, xác nhận / từ chối (lý do; 12b số thực nhận). Chỉ thấy phần thanh toán.
//! - Quản lý (`event.supervise`): chỉ xem. Khách của sự kiện: xem lịch thanh toán (ẩn thông tin nội bộ), gửi chứng từ.
use super::costs::money;
use super::operations::notify;
use super::*;
use chrono::{Duration, NaiveDate, Utc};

fn vn_today() -> NaiveDate {
    (Utc::now() + Duration::hours(7)).date_naive()
}

fn payments_link(event_id: Uuid) -> String {
    format!("/app/events/{event_id}?tab=payments")
}

fn portal_link(event_id: Uuid) -> String {
    format!("/khach-hang/su-kien/{event_id}")
}

fn accountants(title: &str, body: String, link: String) -> NewNotification {
    NewNotification { recipient_id: None, recipient_permission: Some(perm::PAYMENT_CONFIRM), title: title.into(), body: Some(body), link: Some(link) }
}

#[derive(Clone, Copy, Debug)]
struct PayAccess {
    /// QLSK phụ trách: lập kế hoạch, ghi nhận
    owner: bool,
    customer: bool,
}

impl EventUseCases {
    async fn payment_access(&self, p: &Principal, event_id: Uuid) -> Result<(Event, PayAccess), EventError> {
        let event = self.repository.get_event(event_id).await?;
        let customer = event.customer_user_id == Some(p.user_id) || event.customer_id == Some(p.user_id);
        let owner = event.event_manager_id == p.user_id && p.has_permission(perm::EVENT_MANAGE);
        let reader = p.has_permission(perm::PAYMENT_CONFIRM) || p.is_supervisor();
        if !(customer || owner || reader) {
            return Err(EventError::Forbidden);
        }
        Ok((event, PayAccess { owner, customer: customer && !owner && !reader }))
    }

    async fn ensure_payment_owner(&self, p: &Principal, event_id: Uuid) -> Result<Event, EventError> {
        let (event, access) = self.payment_access(p, event_id).await?;
        if !access.owner {
            return Err(EventError::Forbidden);
        }
        if matches!(event.status, EventStatus::Cancelled) {
            return Err(EventError::Locked("Sự kiện đã hủy – không ghi nhận thanh toán".into()));
        }
        Ok(event)
    }

    /// Chứng từ: tệp đang hoạt động, gắn với đúng đợt (File Service, entity_type = payment)
    async fn check_payment_file(&self, installment_id: Uuid, file_id: Uuid) -> Result<(), EventError> {
        match self.evidence.file_links(file_id).await? {
            Some((status, links)) if status == "active" && links.iter().any(|(kind, id)| kind == "payment" && *id == installment_id) => Ok(()),
            _ => Err(EventError::Validation("Chứng từ không hợp lệ hoặc không thuộc đợt thanh toán này – vui lòng tải lên hoặc chọn chứng từ của đợt".into())),
        }
    }

    pub async fn payment_view(&self, p: &Principal, event_id: Uuid) -> Result<PaymentView, EventError> {
        let (event, access) = self.payment_access(p, event_id).await?;
        let view = self.repository.payment_view(event_id, event.name).await?;
        Ok(if access.customer { view.for_customer() } else { view })
    }

    /// Q-T402-1: tổng các đợt = báo giá đã chấp nhận (gồm VAT) + phát sinh đã chấp nhận; đợt phát sinh gắn yêu cầu thay đổi
    pub async fn set_payment_plan(&self, p: &Principal, event_id: Uuid, input: SetPaymentPlan) -> Result<PaymentView, EventError> {
        let event = self.ensure_payment_owner(p, event_id).await?;
        let (quotation_total, change_total, _) = self.repository.payment_required(event_id).await?;
        let lines = validate_plan(&input.installments, quotation_total + change_total)?;
        let mut seen = Vec::new();
        for change_id in lines.iter().filter_map(|l| l.change_request_id) {
            if seen.contains(&change_id) {
                return Err(EventError::Validation("Mỗi yêu cầu thay đổi chỉ gắn một đợt phát sinh".into()));
            }
            seen.push(change_id);
            match self.repository.get_change_request(change_id).await {
                Ok(c) if c.event_id == event_id && c.status == "accepted" && c.cost_impact.is_some_and(|v| v > 0) => {}
                Ok(_) | Err(EventError::NotFound) => return Err(EventError::Validation("Đợt phát sinh phải gắn yêu cầu thay đổi đã chấp nhận, có chi phí phát sinh, của sự kiện này".into())),
                Err(other) => return Err(other),
            }
        }
        self.repository.set_payment_plan(event_id, p.user_id, lines).await?;
        self.repository.payment_view(event_id, event.name).await
    }

    /// Bước 5–11: QLSK ghi nhận ⇒ "Chờ xác nhận", báo Kế toán
    pub async fn record_payment(&self, p: &Principal, installment_id: Uuid, input: NewPayment) -> Result<PaymentRecord, EventError> {
        let inst = self.repository.get_installment(installment_id).await?;
        let event = self.ensure_payment_owner(p, inst.event_id).await?;
        let clean = validate_payment(&input, vn_today())?;
        self.check_payment_file(installment_id, clean.evidence_file_id).await?;
        let (name, label) = (event.name.clone(), inst.name.clone());
        let outbox = move |r: &PaymentRecord| {
            vec![OutboxEvent::new("payment.submitted", "payment", r.id).notify(accountants(
                "Khoản thanh toán cần xác nhận",
                format!("{name} · {label}: {}", money(r.amount)),
                "/app/payments".into(),
            ))]
        };
        self.repository.insert_payment(installment_id, p.user_id, clean, &outbox).await
    }

    async fn payment_for_accountant(&self, p: &Principal, id: Uuid) -> Result<(PaymentRecord, Event, Installment), EventError> {
        p.ensure_permission(perm::PAYMENT_CONFIRM)?;
        let record = self.repository.get_payment_record(id).await?;
        let event = self.repository.get_event(record.event_id).await?;
        let inst = self.repository.get_installment(record.installment_id).await?;
        Ok((record, event, inst))
    }

    /// Bước 12–17: Kế toán xác nhận số tiền đã nhận ⇒ báo QLSK + khách
    pub async fn confirm_payment(&self, p: &Principal, id: Uuid) -> Result<PaymentRecord, EventError> {
        let (_, event, inst) = self.payment_for_accountant(p, id).await?;
        let (manager, customer, name, label) = (event.event_manager_id, event.customer_user_id, event.name.clone(), inst.name.clone());
        let outbox = move |r: &PaymentRecord| {
            let mut out = vec![OutboxEvent::new("payment.confirmed", "payment", r.id).notify(notify(
                manager,
                "Kế toán đã xác nhận thanh toán",
                format!("{name} · {label}: {}", money(r.amount)),
                payments_link(r.event_id),
            ))];
            if let Some(customer) = customer {
                out.push(OutboxEvent::new("payment.confirmed.customer", "payment", r.id).notify(notify(
                    customer,
                    "Evora đã nhận thanh toán",
                    format!("{name} · {label}: {}", money(r.amount)),
                    portal_link(r.event_id),
                )));
            }
            out
        };
        self.repository.decide_payment(id, p.user_id, true, None, None, &outbox).await
    }

    /// 12a / 12b: từ chối (bắt buộc lý do; số thực nhận nếu không khớp) ⇒ "Cần kiểm tra", báo QLSK
    pub async fn reject_payment(&self, p: &Principal, id: Uuid, input: RejectPayment) -> Result<PaymentRecord, EventError> {
        let (_, event, inst) = self.payment_for_accountant(p, id).await?;
        let reason = input.reason.map(|r| r.trim().chars().take(1000).collect::<String>()).filter(|r| !r.is_empty())
            .ok_or_else(|| EventError::Validation("Từ chối xác nhận phải có lý do".into()))?;
        if input.received_amount.is_some_and(|v| !(0..=CHANGE_COST_LIMIT).contains(&v)) {
            return Err(EventError::Validation("Số tiền thực nhận không hợp lệ".into()));
        }
        let (manager, name, label) = (event.event_manager_id, event.name.clone(), inst.name.clone());
        let outbox = move |r: &PaymentRecord| {
            let received = r.received_amount.map(|v| format!(" (thực nhận {})", money(v))).unwrap_or_default();
            vec![OutboxEvent::new("payment.rejected", "payment", r.id).notify(notify(
                manager,
                "Khoản thanh toán cần kiểm tra",
                format!("{name} · {label}: {}{received} – {}", money(r.amount), r.reject_reason.clone().unwrap_or_default()),
                payments_link(r.event_id),
            ))]
        };
        self.repository.decide_payment(id, p.user_id, false, Some(reason), input.received_amount, &outbox).await
    }

    pub async fn pending_payments(&self, p: &Principal) -> Result<Vec<PendingPayment>, EventError> {
        p.ensure_any_permission(&[perm::PAYMENT_CONFIRM, perm::EVENT_SUPERVISE])?;
        self.repository.pending_payments(200).await
    }

    /// 3a5: QLSK ghi kết quả trao đổi với khách về đợt (nội bộ)
    pub async fn add_installment_note(&self, p: &Principal, id: Uuid, input: InstallmentNote) -> Result<Installment, EventError> {
        let inst = self.repository.get_installment(id).await?;
        self.ensure_payment_owner(p, inst.event_id).await?;
        let note = clean_required(&input.note, "note", 1000)?;
        self.repository.add_installment_note(id, p.user_id, &note).await
    }

    /// Q-T402-5: khách báo đã gửi chứng từ (tệp đã tải lên đợt) ⇒ báo Kế toán + QLSK; hiển thị "Khách đã gửi chứng từ – chờ ghi nhận"
    pub async fn customer_proof(&self, p: &Principal, id: Uuid, input: CustomerProof) -> Result<Installment, EventError> {
        let inst = self.repository.get_installment(id).await?;
        let (event, access) = self.payment_access(p, inst.event_id).await?;
        if !access.customer {
            return Err(EventError::Forbidden);
        }
        if inst.status == "confirmed" {
            return Err(EventError::Locked("Đợt đã thu đủ".into()));
        }
        self.check_payment_file(id, input.file_id).await?;
        let (manager, name) = (event.event_manager_id, event.name.clone());
        let outbox = move |i: &Installment| {
            let body = format!("{name} · {}: khách đã gửi chứng từ – chờ ghi nhận", i.name);
            vec![
                OutboxEvent::new("payment.customer_proof", "payment_installment", i.id).notify(accountants("Khách đã gửi chứng từ thanh toán", body.clone(), "/app/payments".into())),
                OutboxEvent::new("payment.customer_proof.manager", "payment_installment", i.id).notify(notify(manager, "Khách đã gửi chứng từ thanh toán", body, payments_link(i.event_id))),
            ]
        };
        self.repository.set_customer_proof(id, input.file_id, &outbox).await
    }

    /// Job 3a (cùng chu kỳ OVERDUE_SCAN_SECONDS): đợt quá hạn ⇒ trạng thái "Quá hạn" + báo QLSK, Kế toán, khách – 1 lần mỗi hạn
    pub async fn notify_overdue_payments(&self) -> Result<usize, EventError> {
        let mut notified = 0;
        for item in self.repository.overdue_installments(200).await? {
            let announce = |i: &OverdueInstallment| {
                let body = format!("{} · {}: còn {} – hạn {}", i.event_name, i.name, money(i.amount - i.paid_amount), i.due_date.format("%d/%m/%Y"));
                let mut out = vec![
                    OutboxEvent::new("payment.overdue", "payment_installment", i.id).notify(notify(i.event_manager_id, "Đợt thanh toán quá hạn", body.clone(), payments_link(i.event_id))),
                    OutboxEvent::new("payment.overdue.accounting", "payment_installment", i.id).notify(accountants("Đợt thanh toán quá hạn", body.clone(), "/app/payments".into())),
                ];
                if let Some(customer) = i.customer_user_id {
                    out.push(OutboxEvent::new("payment.overdue.customer", "payment_installment", i.id).notify(notify(customer, "Nhắc thanh toán: đợt đã quá hạn", body, portal_link(i.event_id))));
                }
                out
            };
            if self.repository.mark_installment_overdue(&item, &announce).await? {
                notified += 1;
            }
        }
        Ok(notified)
    }
}
