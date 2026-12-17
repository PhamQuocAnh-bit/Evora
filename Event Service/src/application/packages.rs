//! Gói sự kiện cố định – xem (CSKH / Quản lý / QLSK), soạn (Quản lý + admin), áp dụng vào hồ sơ (CSKH phụ trách).
use super::*;

impl EventUseCases {
    /// Soạn / sửa / ngừng bán gói: cần cả quyền báo giá và quyền giám sát (Quản lý, admin)
    fn can_manage_packages(p: &Principal) -> bool {
        p.has_permission(perm::QUOTATION_MANAGE) && p.is_supervisor()
    }

    fn ensure_package_viewer(p: &Principal) -> Result<(), EventError> {
        p.ensure_any_permission(&[perm::REQUEST_PROCESS, perm::QUOTATION_MANAGE, perm::EVENT_SUPERVISE, perm::EVENT_MANAGE])
    }

    /// Danh sách gói: người soạn gói thấy cả gói ngừng bán; giá vốn chỉ người có quyền báo giá thấy
    pub async fn list_packages(&self, p: &Principal) -> Result<Vec<EventPackage>, EventError> {
        if !p.has_any_staff_permission() {
            return Ok(self.repository.list_packages(false).await?.into_iter().map(EventPackage::customer_view).collect());
        }
        Self::ensure_package_viewer(p)?;
        let all = self.repository.list_packages(Self::can_manage_packages(p)).await?;
        let show_cost = p.has_permission(perm::QUOTATION_MANAGE);
        Ok(all.into_iter().map(|pkg| if show_cost { pkg } else { pkg.hide_costs() }).collect())
    }

    pub async fn get_package(&self, p: &Principal, id: Uuid) -> Result<EventPackage, EventError> {
        let customer = !p.has_any_staff_permission();
        if !customer {
            Self::ensure_package_viewer(p)?;
        }
        let pkg = self.repository.get_package(id).await?.ok_or(EventError::NotFound)?;
        if !pkg.is_active && !Self::can_manage_packages(p) {
            return Err(EventError::NotFound);
        }
        if customer {
            return Ok(pkg.customer_view());
        }
        Ok(if p.has_permission(perm::QUOTATION_MANAGE) { pkg } else { pkg.hide_costs() })
    }

    pub async fn save_package(&self, p: &Principal, id: Option<Uuid>, mut input: PackageInput) -> Result<EventPackage, EventError> {
        if !Self::can_manage_packages(p) {
            return Err(EventError::Forbidden);
        }
        validate_package(&mut input)?;
        let id = self.repository.save_package(id, p.user_id, &input).await?;
        self.repository.get_package(id).await?.ok_or(EventError::NotFound)
    }

    /// CSKH phụ trách áp dụng / bỏ gói cho hồ sơ đang lập (cùng điều kiện như sửa hồ sơ). Chỉ gói đang bán.
    pub async fn apply_package(&self, p: &Principal, request_id: Uuid, input: ApplyPackageInput) -> Result<EventRequest, EventError> {
        let request = self.sales_owned_request(p, request_id).await?;
        if !matches!(request.status, RequestStatus::Consulting | RequestStatus::AwaitingCustomerUpdate) {
            return Err(EventError::Validation("Chỉ áp dụng gói khi đang lập hồ sơ sự kiện (đã liên hệ được khách hàng)".into()));
        }
        let package = match input.package_id {
            Some(id) => Some(self.repository.get_package(id).await?.filter(|pkg| pkg.is_active).ok_or_else(|| EventError::Validation("Gói không tồn tại hoặc đã ngừng bán".into()))?),
            None => None,
        };
        let saved = self.repository.set_request_package(request_id, package.as_ref()).await?;
        self.publish_request(&saved, None);
        Ok(saved)
    }

    /// Khách đồng ý gói đã áp dụng (đã xem báo giá chi tiết của gói lúc tư vấn): CSKH chuyển Quản lý xác nhận –
    /// hồ sơ "Chờ duyệt" ngay (không qua lập / gửi báo giá). Quản lý duyệt ⇒ báo giá gói ghi "đã chấp nhận", hồ sơ "Đã duyệt".
    pub async fn accept_package(&self, p: &Principal, request_id: Uuid, s: SubmitForEvaluation) -> Result<EventRequest, EventError> {
        let request = self.sales_owned_request(p, request_id).await?;
        if !matches!(request.status, RequestStatus::Consulting | RequestStatus::AwaitingCustomerUpdate) {
            return Err(EventError::Validation("Chỉ chốt gói khi đang lập hồ sơ sự kiện".into()));
        }
        let package_id = request.package_id.ok_or_else(|| EventError::Validation("Hồ sơ chưa áp dụng gói sự kiện nào".into()))?;
        let package = self
            .repository
            .get_package(package_id)
            .await?
            .filter(|pkg| pkg.is_active && !pkg.items.is_empty())
            .ok_or_else(|| EventError::Validation("Gói không tồn tại, đã ngừng bán hoặc chưa có hạng mục báo giá".into()))?;
        let missing = self.missing_for_evaluation(&request).await?;
        if !missing.is_empty() {
            return Err(EventError::Validation(format!("Hồ sơ còn thiếu: {}", missing.join("; "))));
        }
        if s.manager_id == p.user_id {
            return Err(EventError::Validation("manager_id must be another user (Quản lý)".into()));
        }
        let note = format!("Khách đồng ý gói {} – {}: chuyển Quản lý xác nhận", package.code, package.name);
        let manager = s.manager_id;
        let title = format!("{} · {}", request.event_type, request.requester_name);
        // Chụp lại gói khách vừa đồng ý: gói bị sửa trước khi duyệt thì báo giá vẫn đúng hạng mục và giá khách đã xem
        self.repository.save_package_snapshot(request_id, &package).await?;
        let updated = self
            .repository
            .set_request_status(
                request_id,
                p.user_id,
                RequestTransition { status: RequestStatus::Accepted, note: Some(note), assigned_manager_id: Some(manager), customer_id: None, expected: Some(request.status.clone()) },
                &|_: &EventRequest| {
                    vec![OutboxEvent::new("request.package_accepted", "event_request", request_id).notify(NewNotification {
                        recipient_id: Some(manager),
                        recipient_permission: None,
                        title: "Khách đồng ý gói – chờ duyệt hồ sơ".into(),
                        body: Some(title.clone()),
                        link: Some(format!("/app/requests/{request_id}")),
                    })]
                },
            )
            .await?;
        self.publish_request(&updated, None);
        Ok(updated)
    }
}
