//! T-401 / UC-13: quản lý chi phí thực tế theo dự toán hạng mục (PM chốt Q-T401-1..4, 21/11/2026).
//! - QLSK phụ trách / Quản lý: dự toán (sinh từ báo giá, phát sinh, sửa), ghi khoản chi (duyệt ngay), duyệt / từ chối, gán hạng mục.
//! - Người được giao công việc: ghi / sửa khoản chi của gói mình ⇒ chờ duyệt. Khách: không thấy gì.
//! - Mọi khoản chi actual / extra: bắt buộc công việc + minh chứng nằm trong Báo cáo công việc của chính công việc đó.
use super::operations::notify;
use super::*;
use chrono::{Duration, NaiveDate, Utc};

fn vn_today() -> NaiveDate {
    (Utc::now() + Duration::hours(7)).date_naive()
}

fn costs_link(event_id: Uuid) -> String {
    format!("/app/events/{event_id}?tab=budget")
}

fn ensure_open(event: &Event) -> Result<(), EventError> {
    if matches!(event.status, EventStatus::Completed | EventStatus::Cancelled) {
        return Err(EventError::Locked("Sự kiện đã kết thúc – dự toán chỉ xem".into()));
    }
    Ok(())
}

pub(super) fn money(amount: i64) -> String {
    vnd(amount)
}

impl EventUseCases {
    /// Q-T401-1: tệp minh chứng phải đang hoạt động và được gắn với một báo cáo của đúng công việc của khoản chi
    async fn check_cost_evidence(&self, c: &CleanCost) -> Result<(), EventError> {
        let reports = self.repository.task_report_ids(c.task_id).await?;
        if reports.is_empty() {
            return Err(EventError::Validation(MSG_NO_REPORT.into()));
        }
        if !reports.contains(&c.evidence_report_id) {
            return Err(EventError::Validation(MSG_NEED_EVIDENCE.into()));
        }
        match self.evidence.file_links(c.evidence_file_id).await? {
            Some((status, links)) if evidence_matches(&status, &links, c.evidence_report_id) => Ok(()),
            _ => Err(EventError::Validation(MSG_NEED_EVIDENCE.into())),
        }
    }

    async fn check_estimate_item(&self, event_id: Uuid, item: Option<Uuid>) -> Result<(), EventError> {
        let Some(item) = item else { return Ok(()) };
        match self.repository.get_estimate_item(item).await {
            Ok(found) if found.event_id == event_id => Ok(()),
            Ok(_) | Err(EventError::NotFound) => Err(EventError::Validation("Hạng mục dự toán không thuộc sự kiện này".into())),
            Err(other) => Err(other),
        }
    }

    /// Ghi khoản chi đã kiểm: QLSK / Quản lý ⇒ duyệt ngay; nhân viên ⇒ chờ duyệt + báo QLSK phụ trách
    async fn save_cost(&self, p: &Principal, event: &Event, manage: bool, c: CleanCost) -> Result<EventCost, EventError> {
        self.check_estimate_item(event.id, c.cost_estimate_item_id).await?;
        self.check_cost_evidence(&c).await?;
        let status = if manage { "approved" } else { "pending" };
        let (manager, name) = (event.event_manager_id, event.name.clone());
        let outbox = move |cost: &EventCost| {
            if cost.status != "pending" {
                return Vec::new();
            }
            vec![OutboxEvent::new("cost.submitted", "event_cost", cost.id).notify(notify(
                manager,
                "Khoản chi chờ duyệt",
                format!("{name}: {} – {}", cost.cost_name, money(cost.amount)),
                costs_link(cost.event_id),
            ))]
        };
        self.repository.insert_cost(event.id, p.user_id, c, status, &outbox).await
    }

    /// `POST /tasks/{id}/costs`: người được giao gói (chờ duyệt) hoặc QLSK / Quản lý (duyệt ngay)
    pub async fn record_task_cost(&self, p: &Principal, task_id: Uuid, input: TaskCostInput) -> Result<EventCost, EventError> {
        let (event, access) = self.ensure_task_staff(p, task_id).await?;
        if !access.manage && !self.repository.is_task_assignee(task_id, p.user_id).await? {
            return Err(EventError::Forbidden);
        }
        if matches!(event.status, EventStatus::Cancelled) {
            return Err(EventError::Locked("Sự kiện đã hủy – không ghi thêm chi phí".into()));
        }
        let c = validate_cost(task_id, &input.cost_name, input.cost_type.as_deref(), input.amount, input.note.as_deref(), &input.detail, vn_today())?;
        self.save_cost(p, &event, access.manage, c).await
    }

    /// `POST /events/{id}/costs` (Q-T401-2): actual / extra bắt buộc công việc thuộc sự kiện, rồi đi chung luật UC-13
    pub(super) async fn record_event_cost(&self, p: &Principal, event: &Event, input: RecordCost) -> Result<EventCost, EventError> {
        let task_id = input.task_id.ok_or_else(|| EventError::Validation("Khoản chi thực tế / phát sinh phải chọn công việc liên quan".into()))?;
        if self.repository.task_event(task_id).await.ok() != Some(event.id) {
            return Err(EventError::Validation("Công việc không thuộc sự kiện này".into()));
        }
        if matches!(event.status, EventStatus::Cancelled) {
            return Err(EventError::Locked("Sự kiện đã hủy – không ghi thêm chi phí".into()));
        }
        let c = validate_cost(task_id, &input.cost_name, Some(&input.cost_type), input.amount, input.note.as_deref(), &input.detail, vn_today())?;
        self.save_cost(p, event, true, c).await
    }

    /// Người ghi sửa khoản chi đang chờ / bị từ chối và gửi lại (Q-T401-3)
    pub async fn resubmit_cost(&self, p: &Principal, id: Uuid, input: CostResubmit) -> Result<EventCost, EventError> {
        let cost = self.repository.get_cost(id).await?;
        let (event, access) = self.event_access(p, cost.event_id).await?;
        if !access.staff {
            return Err(EventError::Forbidden);
        }
        if cost.recorded_by != p.user_id {
            return Err(EventError::Forbidden);
        }
        let task_id = cost.task_id.ok_or_else(|| EventError::Validation("Khoản chi cũ không gắn công việc – không sửa được".into()))?;
        let c = validate_cost(task_id, &input.cost_name, input.cost_type.as_deref(), input.amount, input.note.as_deref(), &input.detail, vn_today())?;
        self.check_estimate_item(event.id, c.cost_estimate_item_id).await?;
        self.check_cost_evidence(&c).await?;
        let status = if access.manage { "approved" } else { "pending" };
        let (manager, name) = (event.event_manager_id, event.name.clone());
        let outbox = move |cost: &EventCost| {
            if cost.status != "pending" {
                return Vec::new();
            }
            vec![OutboxEvent::new("cost.resubmitted", "event_cost", cost.id).notify(notify(
                manager,
                "Khoản chi gửi lại chờ duyệt",
                format!("{name}: {} – {}", cost.cost_name, money(cost.amount)),
                costs_link(cost.event_id),
            ))]
        };
        self.repository.resubmit_cost(id, c, status, &outbox).await
    }

    /// QLSK / Quản lý duyệt hoặc từ chối (bắt buộc lý do); báo người ghi
    pub async fn review_cost(&self, p: &Principal, id: Uuid, input: CostReview) -> Result<EventCost, EventError> {
        let cost = self.repository.get_cost(id).await?;
        let event = self.ensure_manage(p, cost.event_id).await?;
        let approve = match input.decision.as_str() {
            "approve" => true,
            "reject" => false,
            _ => return Err(EventError::Validation("Quyết định phải là duyệt hoặc từ chối".into())),
        };
        let reason = input.reason.map(|r| r.trim().chars().take(1000).collect::<String>()).filter(|r| !r.is_empty());
        if !approve && reason.is_none() {
            return Err(EventError::Validation("Từ chối khoản chi phải có lý do".into()));
        }
        let (actor, name) = (p.user_id, event.name.clone());
        let outbox = move |cost: &EventCost| {
            if cost.recorded_by == actor {
                return Vec::new();
            }
            let (title, body) = if cost.status == "approved" {
                ("Khoản chi đã được duyệt", format!("{name}: {} – {}", cost.cost_name, money(cost.amount)))
            } else {
                ("Khoản chi bị từ chối", format!("{name}: {} – lý do: {}", cost.cost_name, cost.reject_reason.clone().unwrap_or_default()))
            };
            let link = cost.task_id.map(|t| format!("/app/events/{}?task={t}", cost.event_id)).unwrap_or_else(|| costs_link(cost.event_id));
            vec![OutboxEvent::new("cost.reviewed", "event_cost", cost.id).notify(notify(cost.recorded_by, title, body, link))]
        };
        self.repository.review_cost(id, p.user_id, approve, reason, &outbox).await
    }

    pub async fn assign_cost_item(&self, p: &Principal, id: Uuid, input: CostItemAssign) -> Result<EventCost, EventError> {
        let cost = self.repository.get_cost(id).await?;
        self.ensure_manage(p, cost.event_id).await?;
        self.check_estimate_item(cost.event_id, input.cost_estimate_item_id).await?;
        self.repository.assign_cost_item(id, input.cost_estimate_item_id).await
    }

    // ------------------------------------------------------------ dự toán theo hạng mục
    pub async fn cost_estimate(&self, p: &Principal, event_id: Uuid) -> Result<CostEstimateView, EventError> {
        self.ensure_manage(p, event_id).await?;
        self.repository.estimate_view(event_id).await
    }

    /// Sinh từ báo giá đã chấp nhận (chỉ thêm dòng còn thiếu – chạy lại an toàn)
    pub async fn generate_estimate(&self, p: &Principal, event_id: Uuid) -> Result<CostEstimateView, EventError> {
        let event = self.ensure_manage(p, event_id).await?;
        ensure_open(&event)?;
        self.repository.generate_estimate(event_id, p.user_id).await?;
        self.repository.estimate_view(event_id).await
    }

    /// 7a: hạng mục phát sinh – con của một hạng mục cấp 1 hoặc độc lập
    pub async fn add_estimate_item(&self, p: &Principal, event_id: Uuid, input: NewEstimateItem) -> Result<CostEstimateItem, EventError> {
        let event = self.ensure_manage(p, event_id).await?;
        ensure_open(&event)?;
        let name = clean_required(&input.name, "name", 200)?;
        let amount = clean_estimate_amount(input.estimated_amount)?;
        if let Some(parent) = input.parent_id {
            match self.repository.get_estimate_item(parent).await {
                Ok(found) if found.event_id == event_id && found.parent_id.is_none() => {}
                Ok(found) if found.event_id == event_id => return Err(EventError::Validation("Chỉ thêm hạng mục con vào hạng mục cấp 1".into())),
                Ok(_) | Err(EventError::NotFound) => return Err(EventError::Validation("Hạng mục dự toán không thuộc sự kiện này".into())),
                Err(other) => return Err(other),
            }
        }
        self.repository.add_estimate_item(event_id, p.user_id, &name, amount, input.parent_id, None).await
    }

    pub async fn update_estimate_item(&self, p: &Principal, id: Uuid, input: EstimateItemUpdate) -> Result<CostEstimateItem, EventError> {
        let item = self.repository.get_estimate_item(id).await?;
        let event = self.ensure_manage(p, item.event_id).await?;
        ensure_open(&event)?;
        let name = input.name.as_deref().map(|n| clean_required(n, "name", 200)).transpose()?;
        let amount = input.estimated_amount.map(clean_estimate_amount).transpose()?;
        self.repository.update_estimate_item(id, name, amount).await
    }

    /// Q-T401-4: "Tạo hạng mục phát sinh" từ yêu cầu thay đổi đã chấp nhận có chi phí; mỗi yêu cầu 1 lần (lần sau 409)
    pub async fn extra_from_change(&self, p: &Principal, change_id: Uuid) -> Result<CostEstimateItem, EventError> {
        let change = self.repository.get_change_request(change_id).await?;
        let event = self.ensure_manage(p, change.event_id).await?;
        ensure_open(&event)?;
        let amount = change.cost_impact.filter(|c| *c > 0);
        let (true, Some(amount)) = (change.status == "accepted", amount) else {
            return Err(EventError::Validation("Chỉ tạo hạng mục phát sinh từ yêu cầu thay đổi đã chấp nhận có chi phí phát sinh".into()));
        };
        let name: String = format!("Phát sinh: {}", change.title).chars().take(200).collect();
        self.repository.add_estimate_item(event.id, p.user_id, &name, clean_estimate_amount(amount)?, None, Some(change_id)).await
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn money_format() {
        assert_eq!(super::money(12_500_000), "12.500.000 ₫");
        assert_eq!(super::money(-900), "-900 ₫");
    }
}
