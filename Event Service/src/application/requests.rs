use super::*;

impl EventUseCases {
    /// Danh sách yêu cầu theo thời gian gửi / số tiền: người có quyền xem mọi yêu cầu thấy tất cả, khách hàng chỉ thấy của mình
    pub async fn search_requests(&self, principal: &Principal, search: RequestSearch) -> Result<RequestPage, EventError> {
        let scope = Self::request_scope(principal)?;
        if search.min_amount.zip(search.max_amount).is_some_and(|(min, max)| min > max)
            || search.from.zip(search.to).is_some_and(|(from, to)| from >= to)
        {
            return Err(EventError::Validation("Khoảng số tiền hoặc khoảng ngày không hợp lệ".into()));
        }
        if search.stage.as_deref().is_some_and(|stage| stage != "all" && !LIFECYCLE_STAGES.contains(&stage)) {
            return Err(EventError::Validation("Giai đoạn không hợp lệ".into()));
        }
        let limit = search.limit.unwrap_or(20).clamp(1, 100);
        let offset = search.offset.unwrap_or(0).max(0);
        self.repository.search_requests(scope, &search, limit, offset).await
    }

    pub async fn list_requests(
        &self,
        principal: &Principal,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<EventRequest>, EventError> {
        let scope = Self::request_scope(principal)?;
        self.repository.list_requests(scope, limit.clamp(1, 100), offset.max(0)).await
    }

    /// Ai xem được hồ sơ nào: Quản lý/Admin xem hết; CSKH/Sales chỉ xem hồ sơ chờ tiếp nhận và hồ sơ mình phụ trách;
    /// khách xem hồ sơ của mình
    pub(super) fn request_scope(principal: &Principal) -> Result<RequestScope, EventError> {
        if principal.is_supervisor() {
            Ok(RequestScope::All)
        } else if principal.has_permission(perm::REQUEST_VIEW_ALL) {
            Ok(RequestScope::Handler(principal.user_id))
        } else if principal.has_role("customer") {
            Ok(RequestScope::Customer(principal.user_id))
        } else {
            Err(EventError::Forbidden)
        }
    }

    pub async fn transition_request(
        &self,
        p: &Principal,
        id: Uuid,
        mut input: RequestTransition,
    ) -> Result<EventRequest, EventError> {
        let request = self.repository.get_request(id).await?;
        let current = request.status.clone();
        let note = input.note.as_deref().map(str::trim).filter(|note| !note.is_empty()).map(str::to_owned);
        let is_owner_customer = p.has_role("customer")
            && !p.has_permission(perm::REQUEST_VIEW_ALL)
            && (request.requester_user_id == Some(p.user_id) || request.customer_id == Some(p.user_id));

        match input.status {
            // Khách hàng tự hủy yêu cầu của mình khi chưa chuyển Quản lý; bắt buộc ghi lý do
            RequestStatus::Closed if is_owner_customer => {
                if !matches!(current, RequestStatus::New | RequestStatus::Received | RequestStatus::Consulting) {
                    return Err(EventError::Conflict);
                }
                if note.is_none() {
                    return Err(EventError::Validation("Vui lòng nhập lý do hủy yêu cầu".into()));
                }
            }
            RequestStatus::Received
            | RequestStatus::Consulting
            | RequestStatus::Qualified
            | RequestStatus::AssignedToManager
            | RequestStatus::Rejected
            | RequestStatus::Closed => {
                p.ensure_permission(perm::REQUEST_PROCESS)?;
                // Sau khi tiếp nhận, chỉ người phụ trách (hoặc người giám sát) được tiếp tục xử lý
                if request.received_by.is_some_and(|owner| owner != p.user_id) && !p.is_supervisor() {
                    return Err(EventError::Forbidden);
                }
                // Hủy / từ chối đều bắt buộc lý do – khách hàng xem được lý do này
                if matches!(input.status, RequestStatus::Rejected | RequestStatus::Closed) && note.is_none() {
                    return Err(EventError::Validation("Vui lòng nhập lý do hủy / từ chối (khách hàng sẽ xem được lý do này)".into()));
                }
            }
            // Báo giá, chấp nhận, tạo sự kiện… đi theo use case riêng
            _ => return Err(EventError::Forbidden),
        }
        if !valid_transition(&current, &input.status) {
            return Err(EventError::Conflict);
        }
        if input.status == RequestStatus::AssignedToManager {
            let missing = self.missing_for_evaluation(&request).await?;
            if !missing.is_empty() {
                return Err(EventError::Validation(format!("Hồ sơ còn thiếu: {}", missing.join("; "))));
            }
        }
        if input.status == RequestStatus::AssignedToManager && input.assigned_manager_id.is_none() {
            return Err(EventError::Validation(
                "Cần chọn Quản lý khi chuyển hồ sơ cho Quản lý".into(),
            ));
        }
        if current == RequestStatus::New && !is_owner_customer {
            self.ensure_not_held_by_other(p, id).await?;
        }
        input.note = note.clone();
        input.expected = Some(current.clone());
        let closing = matches!(input.status, RequestStatus::Closed | RequestStatus::Rejected);
        // Thông báo khi hủy / từ chối – ghi outbox cùng giao dịch đổi trạng thái (T-310)
        let mut event = OutboxEvent::new("request.closed", "event_request", id);
        if closing {
            let reason = note.unwrap_or_default();
            let customer = request.requester_user_id.or(request.customer_id).filter(|c| *c != p.user_id);
            if let Some(customer) = customer {
                // Khách hàng biết vì sao yêu cầu bị hủy
                event = event.notify(NewNotification {
                    recipient_id: Some(customer),
                    recipient_permission: None,
                    title: "Yêu cầu tổ chức sự kiện đã bị hủy".into(),
                    body: Some(format!("{} – Lý do: {reason}", request.event_type)),
                    link: Some("/khach-hang/yeu-cau".into()),
                });
            } else if let Some(owner) = request.received_by.filter(|o| *o != p.user_id) {
                // Khách tự hủy: báo Sales/CSKH phụ trách
                event = event.notify(NewNotification {
                    recipient_id: Some(owner),
                    recipient_permission: None,
                    title: "Khách hàng đã hủy yêu cầu".into(),
                    body: Some(format!("{} · {} – Lý do: {reason}", request.event_type, request.requester_name)),
                    link: Some(format!("/app/requests/{id}")),
                });
            }
        }
        let updated = self.repository.set_request_status(id, p.user_id, input, &move |_: &EventRequest| vec![event.clone()]).await?;
        if current == RequestStatus::New {
            self.finish_hold(p, &updated).await;
        } else {
            self.publish_request(&updated, None);
        }
        Ok(updated)
    }

    /// UC Tiếp nhận yêu cầu: CSKH nhận yêu cầu mới và trở thành người phụ trách tư vấn.
    /// Hai người bấm cùng lúc: người sau nhận lỗi Conflict (đã có người tiếp nhận).
    pub async fn receive_request(&self, p: &Principal, id: Uuid, note: Option<String>) -> Result<EventRequest, EventError> {
        p.ensure_permission(perm::REQUEST_PROCESS)?;
        let request = self.repository.get_request(id).await?;
        if request.received_by.is_some() || matches!(request.status, RequestStatus::Received | RequestStatus::Consulting) {
            return Err(EventError::AlreadyReceived);
        }
        if request.status != RequestStatus::New {
            return Err(EventError::Conflict);
        }
        // Đang được nhân viên khác giữ để xác minh → không tiếp nhận thay được
        self.ensure_not_held_by_other(p, id).await?;
        let note = note.map(|n| n.trim().to_owned()).filter(|n| !n.is_empty()).or_else(|| Some("Tiếp nhận yêu cầu".into()));
        let received = self.repository
            .set_request_status(
                id,
                p.user_id,
                RequestTransition {
                    status: RequestStatus::Received,
                    note,
                    assigned_manager_id: None,
                    // Yêu cầu khách gửi khi đã đăng nhập: gắn luôn hồ sơ khách hàng
                    customer_id: request.customer_id.or(request.requester_user_id),
                    expected: Some(RequestStatus::New),
                },
                &no_outbox,
            )
            .await
            // Người khác vừa tiếp nhận giữa lúc kiểm tra và lúc ghi (khóa dòng trong giao dịch phát hiện)
            .map_err(|error| if error == EventError::Conflict { EventError::AlreadyReceived } else { error })?;
        self.finish_hold(p, &received).await;
        Ok(received)
    }

    /// Lịch sử trạng thái yêu cầu (người xem được yêu cầu thì xem được lịch sử)
    pub async fn request_history(&self, p: &Principal, id: Uuid) -> Result<Vec<StatusHistory>, EventError> {
        self.get_request(p, id).await?;
        self.repository.status_history("event_request", id).await
    }

    pub async fn add_evaluation(
        &self,
        p: &Principal,
        id: Uuid,
        input: EvaluationInput,
    ) -> Result<RequestEvaluation, EventError> {
        // UC-04: cùng một luồng cho API cũ (feasibility) và phiếu đánh giá v2.0
        self.evaluate_request(p, id, input).await
    }

    pub async fn list_consultations(
        &self,
        p: &Principal,
        id: Uuid,
    ) -> Result<Vec<Consultation>, EventError> {
        self.get_request(p, id).await?;
        p.ensure_permission(perm::REQUEST_VIEW_ALL)?;
        self.repository.list_consultations(id).await
    }

    pub async fn add_consultation(
        &self,
        p: &Principal,
        id: Uuid,
        input: CreateConsultation,
    ) -> Result<Consultation, EventError> {
        p.ensure_permission(perm::REQUEST_PROCESS)?;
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
        // Hồ sơ đã có người tiếp nhận: chỉ người phụ trách (và Quản lý/Admin) xem được – CSKH khác không xem được
        if principal.is_supervisor()
            || (principal.has_permission(perm::REQUEST_VIEW_ALL) && request.status == RequestStatus::New)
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
        p.ensure_permission(perm::REQUEST_VIEW_ALL)?;
        self.get_request(p, id).await?;
        self.repository.list_evaluations(id).await
    }

    pub async fn create_request(
        &self,
        principal: Option<&Principal>,
        mut input: CreateRequest,
    ) -> Result<EventRequest, EventError> {
        if let Some(p) = principal {
            p.ensure_permission(perm::REQUEST_CREATE)?;
            // Nhân viên (xem được mọi yêu cầu) tạo hộ khách; khách hàng gửi yêu cầu của chính mình
            if !p.has_permission(perm::REQUEST_VIEW_ALL) {
                input.customer_id = None;
                input.source = Some("website".into());
            } else if input.source.as_deref().unwrap_or("website") == "website" {
                input.source = Some("direct".into());
            }
        } else {
            // BR-01, BR-03: phải đăng nhập mới gửi được yêu cầu, yêu cầu luôn gắn với tài khoản
            return Err(EventError::Unauthorized);
        }
        input.requester_name = clean_required(&input.requester_name, "requester_name", 150)?;
        input.requester_email = input.requester_email.trim().to_ascii_lowercase();
        if !input.requester_email.contains('@') || input.requester_email.len() > 254 {
            return Err(EventError::Validation("Email người yêu cầu không hợp lệ".into()));
        }
        input.requester_phone = clean_required(&input.requester_phone, "requester_phone", 32)?;
        input.event_type = clean_required(&input.event_type, "event_type", 100)?;
        let source = input.source.as_deref().unwrap_or("website");
        if !matches!(source, "website" | "phone" | "email" | "fanpage" | "direct") {
            return Err(EventError::Validation("Nguồn yêu cầu không được hỗ trợ".into()));
        }
        if input.guest_count.is_some_and(|count| count <= 0)
            || input.expected_budget.is_some_and(|amount| amount < 0)
        {
            return Err(EventError::Validation(
                "Số khách phải lớn hơn 0 và ngân sách không được âm".into(),
            ));
        }
        if input
            .expected_start_time
            .is_some_and(|time| time < chrono::Utc::now())
        {
            return Err(EventError::Validation(
                "Thời gian dự kiến tổ chức không được ở quá khứ".into(),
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
        // Khách đã đăng nhập: email lấy từ tài khoản (UC-01 3a), không tin dữ liệu form
        let staff = principal.filter(|p| p.has_permission(perm::REQUEST_VIEW_ALL) && p.has_permission(perm::REQUEST_PROCESS));
        if let Some(p) = principal.filter(|_| staff.is_none()) {
            if !p.email.is_empty() {
                input.requester_email = p.email.to_ascii_lowercase();
            }
        }
        // UC-01 bước 9: báo Sales/CSKH có yêu cầu mới (chuông theo quyền + email) – ghi outbox CÙNG giao dịch tạo hồ sơ.
        // Danh bạ email tra trước giao dịch; Identity lỗi ⇒ chỉ bỏ email (ghi log), không chặn khách gửi yêu cầu.
        let recipients = if staff.is_none() { self.new_request_recipients().await } else { Vec::new() };
        let app_url = self.app_url.clone();
        let announce = move |created: &EventRequest| {
            if staff.is_some() {
                return Vec::new();
            }
            let (subject, body) = new_request_email(created, &app_url);
            let mut event = OutboxEvent::new("request.created", "event_request", created.id).notify(NewNotification {
                recipient_id: None,
                recipient_permission: Some(perm::REQUEST_PROCESS),
                title: "Yêu cầu tổ chức sự kiện mới".into(),
                body: Some(format!("{} · {}", created.event_type, created.requester_name)),
                link: Some(format!("/app/requests/{}", created.id)),
            });
            for to in &recipients {
                event = event.email(to.clone(), subject.clone(), body.clone());
            }
            vec![event]
        };
        let created = self.repository.create_request(input, principal.map(|p| p.user_id), &announce).await?;
        if let Some(p) = staff {
            // UC-02 1a: Sales/CSKH tạo Hồ sơ sự kiện từ kênh ngoài website → tiếp nhận luôn, là người phụ trách
            return self
                .repository
                .set_request_status(
                    created.id,
                    p.user_id,
                    RequestTransition {
                        status: RequestStatus::Received,
                        note: Some(format!("Tạo hồ sơ sự kiện (kênh: {})", created.source)),
                        assigned_manager_id: None,
                        customer_id: created.customer_id,
                        expected: Some(RequestStatus::New),
                    },
                    &no_outbox,
                )
                .await;
        }
        self.publish_request(&created, None);
        Ok(created)
    }

    /// Email CSKH / Sales đang hoạt động (danh bạ Identity); lỗi ⇒ danh sách rỗng
    async fn new_request_recipients(&self) -> Vec<String> {
        match self.company.staff_emails(&["cskh", "sales"]).await {
            Ok(list) => list,
            Err(error) => {
                tracing::warn!(?error, "không tải được email CSKH/Sales – bỏ email yêu cầu mới");
                Vec::new()
            }
        }
    }
}

/// Nội dung email "yêu cầu mới" gửi CSKH / Sales
fn new_request_email(request: &EventRequest, app_url: &str) -> (String, String) {
    let subject = format!("[Evora] Yêu cầu tổ chức sự kiện mới – {}", request.event_type);
    let optional = |label: &str, value: Option<String>| value.map(|v| format!("{label}: {v}\n")).unwrap_or_default();
    let body = format!(
        "Có yêu cầu tổ chức sự kiện mới đang chờ tiếp nhận.\n\nKhách hàng: {}\nSố điện thoại: {}\nEmail: {}\nLoại sự kiện: {}\n{}{}{}{}\nTiếp nhận yêu cầu: {}/app/requests/{}\n\nEmail tự động từ hệ thống Evora.",
        request.requester_name,
        request.requester_phone,
        request.requester_email,
        request.event_type,
        optional("Thời gian dự kiến", request.expected_start_time.map(|t| (t + chrono::Duration::hours(7)).format("%H:%M %d/%m/%Y").to_string())),
        optional("Địa điểm dự kiến", request.expected_location.clone()),
        optional("Số khách", request.guest_count.map(|n| n.to_string())),
        optional("Ngân sách dự kiến", request.expected_budget.map(super::quotations::money)),
        app_url,
        request.id,
    );
    (subject, body)
}
