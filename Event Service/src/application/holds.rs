use super::*;

/// Giữ xác minh hồ sơ "Chờ tiếp nhận" – giống giữ ghế khi đặt vé:
/// một nhân viên giữ trong `HOLD_SECONDS` để xem và quyết định (tiếp nhận / hủy yêu cầu giả);
/// người khác thấy "đang được … xác minh" và không tiếp nhận / hủy được cho tới khi nhả hoặc hết hạn.
impl EventUseCases {
    pub(super) fn publish_request(&self, request: &EventRequest, hold: Option<&Hold>) {
        self.live.publish(LiveMessage {
            kind: "request",
            id: request.id,
            status: Some(request.status.as_str().to_owned()),
            held_by: hold.map(|h| h.user_id),
            held_until: hold.map(|h| h.until),
        });
    }

    fn status_of(&self, hold: Option<Hold>, me: Uuid) -> HoldStatus {
        HoldStatus {
            mine: hold.as_ref().is_some_and(|h| h.user_id == me),
            hold,
            hold_seconds: self.hold_config.seconds,
            max_extensions: self.hold_config.max_extensions,
        }
    }

    /// Hồ sơ đang được người khác giữ (còn hạn) thì chặn thao tác tiếp nhận / hủy
    pub(super) async fn ensure_not_held_by_other(&self, p: &Principal, request_id: Uuid) -> Result<(), EventError> {
        match self.holds.get(request_id).await? {
            Some(hold) if hold.user_id != p.user_id && hold.until > chrono::Utc::now() => Err(EventError::RequestHeld),
            _ => Ok(()),
        }
    }

    /// Xong việc (tiếp nhận / hủy) thì nhả giữ ngay và báo các màn hình khác
    pub(super) async fn finish_hold(&self, p: &Principal, request: &EventRequest) {
        if let Err(error) = self.holds.release(request.id, p.user_id).await {
            tracing::warn!(?error, "release hold failed");
        }
        self.publish_request(request, None);
    }

    pub async fn hold_request(&self, p: &Principal, id: Uuid) -> Result<HoldStatus, EventError> {
        p.ensure_permission(perm::REQUEST_PROCESS)?;
        let request = self.repository.get_request(id).await?;
        if request.status != RequestStatus::New {
            return Err(EventError::AlreadyReceived);
        }
        match self.holds.acquire(id, p.user_id, self.hold_config.seconds).await? {
            HoldOutcome::Held(hold) => {
                self.publish_request(&request, Some(&hold));
                Ok(self.status_of(Some(hold), p.user_id))
            }
            HoldOutcome::HeldByOther(_) => Err(EventError::RequestHeld),
            _ => Err(EventError::Internal),
        }
    }

    pub async fn extend_hold(&self, p: &Principal, id: Uuid) -> Result<HoldStatus, EventError> {
        p.ensure_permission(perm::REQUEST_PROCESS)?;
        let request = self.repository.get_request(id).await?;
        match self.holds.extend(id, p.user_id, self.hold_config.seconds, self.hold_config.max_extensions).await? {
            HoldOutcome::Held(hold) => {
                self.publish_request(&request, Some(&hold));
                Ok(self.status_of(Some(hold), p.user_id))
            }
            HoldOutcome::HeldByOther(_) => Err(EventError::RequestHeld),
            HoldOutcome::MaxExtended(_) => Err(EventError::Validation(format!(
                "Đã giữ hồ sơ quá {} phút – vui lòng tiếp nhận hoặc trả hồ sơ cho đồng nghiệp",
                self.hold_config.seconds * (self.hold_config.max_extensions as u64 + 1) / 60
            ))),
            HoldOutcome::NotHeld => Err(EventError::Validation("Hết thời gian giữ – vui lòng giữ lại hồ sơ".into())),
        }
    }

    pub async fn release_hold(&self, p: &Principal, id: Uuid) -> Result<HoldStatus, EventError> {
        p.ensure_permission(perm::REQUEST_PROCESS)?;
        let request = self.repository.get_request(id).await?;
        self.holds.release(id, p.user_id).await?;
        let hold = self.holds.get(id).await?;
        self.publish_request(&request, hold.as_ref());
        Ok(self.status_of(hold, p.user_id))
    }

    pub async fn hold_status(&self, p: &Principal, id: Uuid) -> Result<HoldStatus, EventError> {
        p.ensure_permission(perm::REQUEST_VIEW_ALL)?;
        Ok(self.status_of(self.holds.get(id).await?, p.user_id))
    }

    /// Toàn bộ hồ sơ đang được giữ (cho danh sách "Chờ tiếp nhận")
    pub async fn list_holds(&self, p: &Principal) -> Result<Vec<Hold>, EventError> {
        p.ensure_permission(perm::REQUEST_VIEW_ALL)?;
        self.holds.list().await
    }

    /// Kênh cập nhật tức thì chỉ dành cho nhân viên xem được mọi yêu cầu
    pub fn live_subscribe(&self, p: &Principal) -> Result<tokio::sync::broadcast::Receiver<String>, EventError> {
        p.ensure_permission(perm::REQUEST_VIEW_ALL)?;
        Ok(self.live.subscribe())
    }
}
