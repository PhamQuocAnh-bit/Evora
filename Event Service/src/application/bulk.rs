//! T-705: dữ liệu kèm theo danh sách hồ sơ / sự kiện trong MỘT lời gọi (Front-end trước đây gọi N+1 → 429).
//! Phạm vi giữ nguyên như các endpoint từng mục: chỉ hồ sơ trong `/requests` (RequestScope), chỉ sự kiện trong `/events`.

use serde::Serialize;

use super::*;

#[derive(Debug, Serialize)]
pub struct RequestRelated {
    pub quotations: Vec<Quotation>,
    /// Chỉ người có `request.view_all` (như `/requests/{id}/consultations`); khách nhận danh sách rỗng
    pub consultations: Vec<Consultation>,
    pub evaluations: Vec<RequestEvaluation>,
}

#[derive(Debug, Serialize)]
pub struct EventRelated {
    pub tasks: Vec<EventTask>,
    /// Chi phí chỉ của sự kiện mình phụ trách (Quản lý/Admin: mọi sự kiện) – như `/events/{id}/costs`
    pub costs: Vec<EventCost>,
}

impl EventUseCases {
    pub async fn request_related(&self, p: &Principal, limit: i64, offset: i64) -> Result<RequestRelated, EventError> {
        let scope = Self::request_scope(p)?;
        let requests = self.repository.list_requests(scope, limit.clamp(1, 100), offset.max(0)).await?;
        let ids: Vec<Uuid> = requests.iter().map(|r| r.id).collect();
        let staff = p.has_permission(perm::REQUEST_VIEW_ALL);
        // Như lời gọi từng hồ sơ: đánh dấu báo giá quá hạn của ĐÚNG các hồ sơ đang trả về (T-309 (4) – không quét toàn bảng
        // mỗi lần đọc; job nền vẫn quét định kỳ)
        if !ids.is_empty() {
            self.expire_due_quotations(ExpireScope::Requests(ids.clone())).await?;
        }
        Ok(RequestRelated {
            // Khách (không có view_all) không thấy bản nháp
            // GĐ6: khách hàng không thấy giá vốn
            quotations: self.repository.quotations_for(&ids, !staff).await?.into_iter().map(|q| if staff { q } else { q.hide_costs() }).collect(),
            consultations: if staff { self.repository.consultations_for(&ids).await? } else { Vec::new() },
            evaluations: if staff { self.repository.evaluations_for(&ids).await? } else { Vec::new() },
        })
    }

    pub async fn event_related(&self, p: &Principal, limit: i64, offset: i64) -> Result<EventRelated, EventError> {
        let events = self.list_events(p, limit, offset).await?;
        let ids: Vec<Uuid> = events.iter().map(|e| e.id).collect();
        let supervisor = p.is_supervisor();
        let managed: Vec<Uuid> = events.iter().filter(|e| supervisor || e.event_manager_id == p.user_id).map(|e| e.id).collect();
        let mut tasks = if ids.is_empty() { Vec::new() } else { self.repository.tasks_for(&ids, p.user_id, supervisor).await? };
        if !p.has_any_staff_permission() {
            tasks = tasks.into_iter().map(EventTask::customer_view).collect();
        }
        Ok(EventRelated {
            tasks,
            costs: if managed.is_empty() { Vec::new() } else { self.repository.costs_for(&managed).await? },
        })
    }
}
