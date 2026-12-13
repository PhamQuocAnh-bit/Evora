//! Luồng rút gọn (06/12/2026): Quản lý duyệt hồ sơ đã được khách đồng ý (báo giá hoặc gói) ⇒ "Đã duyệt" ⇒ tạo sự kiện;
//! trả hồ sơ về CSKH hoặc từ chối khi không nhận.
use super::*;

impl EventUseCases {
    /// Quản lý phụ trách hồ sơ (hoặc người giám sát) có quyền báo giá
    async fn managed_request(&self, p: &Principal, id: Uuid) -> Result<EventRequest, EventError> {
        p.ensure_permission(perm::QUOTATION_MANAGE)?;
        let request = self.repository.get_request(id).await?;
        if !p.is_supervisor() && request.assigned_manager_id != Some(p.user_id) {
            return Err(EventError::Forbidden);
        }
        Ok(request)
    }

    async fn has_accepted_quotation(&self, id: Uuid) -> Result<bool, EventError> {
        Ok(self.repository.list_quotations(id, false).await?.iter().any(|q| q.status == QuotationStatus::Accepted))
    }

    fn required_note(note: &Option<String>, message: &str) -> Result<String, EventError> {
        match note.as_deref().map(str::trim) {
            Some(n) if !n.is_empty() && n.chars().count() <= 2000 => Ok(n.to_owned()),
            Some(n) if !n.is_empty() => Err(EventError::Validation("Nội dung tối đa 2000 ký tự".into())),
            _ => Err(EventError::Validation(message.into())),
        }
    }

    /// Duyệt hồ sơ "Chờ duyệt": luồng gói chưa có báo giá ⇒ dựng báo giá từ gói, ghi khách đã chấp nhận; hồ sơ ⇒ "Đã duyệt"
    pub async fn approve_request(&self, p: &Principal, id: Uuid) -> Result<EventRequest, EventError> {
        let request = self.managed_request(p, id).await?;
        if request.status != RequestStatus::Accepted {
            return Err(EventError::Conflict);
        }
        let package = if self.has_accepted_quotation(id).await? {
            None
        } else {
            let package_id = request.package_id.ok_or_else(|| EventError::Validation("Chưa có báo giá được khách chấp nhận".into()))?;
            // Bản chụp lúc khách đồng ý; hồ sơ cũ chưa có bản chụp thì dùng gói hiện tại
            let package = match self.repository.package_snapshot(id).await?.filter(|snapshot| snapshot.id == package_id) {
                Some(snapshot) => snapshot,
                None => self.repository.get_package(package_id).await?.ok_or_else(|| EventError::Validation("Gói sự kiện không còn tồn tại".into()))?,
            };
            Some(PackageAcceptance {
                quotation: package_quotation(&package, vietnam_today(chrono::Utc::now())),
                note: format!("Khách đồng ý gói {} – {} khi tư vấn", package.code, package.name),
            })
        };
        let (customer, sales) = (request.requester_user_id.or(request.customer_id), request.received_by);
        let body = format!("{} · {}", request.event_type, request.requester_name);
        let updated = self
            .repository
            .approve_request(
                id,
                p.user_id,
                package,
                &|_: &EventRequest| {
                    let mut event = OutboxEvent::new("request.approved", "event_request", id);
                    for (recipient, title, link) in [
                        (sales, "Hồ sơ đã được duyệt – chờ tạo sự kiện", format!("/app/requests/{id}")),
                        (customer, "Sự kiện của bạn đã được duyệt", "/khach-hang/yeu-cau".to_owned()),
                    ] {
                        if let Some(recipient) = recipient {
                            event = event.notify(NewNotification { recipient_id: Some(recipient), recipient_permission: None, title: title.into(), body: Some(body.clone()), link: Some(link) });
                        }
                    }
                    vec![event]
                },
            )
            .await?;
        self.publish_request(&updated, None);
        Ok(updated)
    }

    /// Trả hồ sơ về CSKH bổ sung (chưa lập báo giá, hoặc hồ sơ gói chờ duyệt). Khách đã chấp nhận báo giá thì không trả về.
    pub async fn return_to_sales(&self, p: &Principal, id: Uuid, d: ManagerDecision) -> Result<EventRequest, EventError> {
        let request = self.managed_request(p, id).await?;
        if !matches!(request.status, RequestStatus::AwaitingQuotation | RequestStatus::Accepted) {
            return Err(EventError::Conflict);
        }
        if request.status == RequestStatus::Accepted && self.has_accepted_quotation(id).await? {
            return Err(EventError::Validation("Khách đã chấp nhận báo giá – chỉ duyệt hoặc từ chối hồ sơ".into()));
        }
        let note = Self::required_note(&d.note, "Vui lòng nhập nội dung CSKH cần bổ sung")?;
        let sales = request.received_by;
        let body = format!("{} · {} – {}", request.event_type, request.requester_name, note);
        let updated = self
            .repository
            .set_request_status(
                id,
                p.user_id,
                RequestTransition { status: RequestStatus::AwaitingCustomerUpdate, note: Some(note.clone()), assigned_manager_id: None, customer_id: None, expected: Some(request.status.clone()) },
                &|_: &EventRequest| {
                    let mut event = OutboxEvent::new("request.returned", "event_request", id);
                    if let Some(sales) = sales {
                        event = event.notify(NewNotification { recipient_id: Some(sales), recipient_permission: None, title: "Quản lý trả hồ sơ – cần bổ sung".into(), body: Some(body.clone()), link: Some(format!("/app/requests/{id}")) });
                    }
                    vec![event]
                },
            )
            .await?;
        self.publish_request(&updated, None);
        Ok(updated)
    }

    /// Từ chối hồ sơ (chờ lập báo giá / chờ duyệt) – bắt buộc lý do, khách xem được
    pub async fn reject_request(&self, p: &Principal, id: Uuid, d: ManagerDecision) -> Result<EventRequest, EventError> {
        let request = self.managed_request(p, id).await?;
        if !matches!(request.status, RequestStatus::AwaitingQuotation | RequestStatus::Accepted) {
            return Err(EventError::Conflict);
        }
        let reason = Self::required_note(&d.note, "Vui lòng nhập lý do từ chối (khách hàng sẽ xem được lý do này)")?;
        let (customer, sales) = (request.requester_user_id.or(request.customer_id), request.received_by);
        let event_type = request.event_type.clone();
        let updated = self
            .repository
            .set_request_status(
                id,
                p.user_id,
                RequestTransition { status: RequestStatus::Rejected, note: Some(reason.clone()), assigned_manager_id: None, customer_id: None, expected: Some(request.status.clone()) },
                &|_: &EventRequest| {
                    let mut event = OutboxEvent::new("request.rejected", "event_request", id);
                    if let Some(customer) = customer {
                        event = event.notify(NewNotification { recipient_id: Some(customer), recipient_permission: None, title: "Yêu cầu tổ chức sự kiện không được tiếp nhận".into(), body: Some(format!("{event_type} – Lý do: {reason}")), link: Some("/khach-hang/yeu-cau".into()) });
                    }
                    if let Some(sales) = sales {
                        event = event.notify(NewNotification { recipient_id: Some(sales), recipient_permission: None, title: "Hồ sơ sự kiện bị từ chối".into(), body: Some(format!("{event_type} – {reason}")), link: Some(format!("/app/requests/{id}")) });
                    }
                    vec![event]
                },
            )
            .await?;
        self.publish_request(&updated, None);
        Ok(updated)
    }
}
