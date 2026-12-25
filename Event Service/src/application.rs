use std::sync::Arc;
use uuid::Uuid;

use crate::{domain::*, ports::{Company, EventRepository, EvidenceCounter, HoldStore, LiveBus, PlanAdvisor}};

/// Cấu hình giữ xác minh hồ sơ
#[derive(Clone, Copy, Debug)]
pub struct HoldConfig {
    pub seconds: u64,
    pub max_extensions: u32,
}

pub struct EventUseCases {
    repository: Arc<dyn EventRepository>,
    holds: Arc<dyn HoldStore>,
    live: Arc<dyn LiveBus>,
    hold_config: HoldConfig,
    company: Arc<dyn Company>,
    /// Địa chỉ giao diện web (dùng cho link trong email)
    app_url: String,
    /// T-304: đếm minh chứng ở File Service (mặc định: không hỏi được ⇒ từ chối gửi xác nhận)
    evidence: Arc<dyn EvidenceCounter>,
    /// EV-S12: AI gợi ý kế hoạch (mặc định: không có ⇒ báo AI chưa sẵn sàng)
    plan_advisor: Option<Arc<dyn PlanAdvisor>>,
}
impl EventUseCases {
    pub fn new(repository: Arc<dyn EventRepository>) -> Self {
        Self {
            repository,
            holds: Arc::new(crate::adapters::realtime::MemoryHoldStore::default()),
            live: crate::adapters::realtime::Live::new(None),
            hold_config: HoldConfig { seconds: 120, max_extensions: 2 },
            company: Arc::new(crate::adapters::identity_client::NoCompany),
            app_url: "http://localhost:5173".into(),
            evidence: Arc::new(crate::adapters::file_client::NoFiles),
            plan_advisor: None,
        }
    }

    /// Identity nội bộ: danh bạ nhân viên + gửi email
    pub fn with_company(mut self, company: Arc<dyn Company>, app_url: String) -> Self {
        self.company = company;
        self.app_url = app_url.trim_end_matches('/').to_owned();
        self
    }

    /// T-304: File Service nội bộ – đếm minh chứng khi "Gửi xác nhận hoàn thành"
    pub fn with_evidence(mut self, evidence: Arc<dyn EvidenceCounter>) -> Self {
        self.evidence = evidence;
        self
    }

    /// EV-S12: bật AI gợi ý công việc cho kế hoạch
    pub fn with_plan_advisor(mut self, advisor: Arc<dyn PlanAdvisor>) -> Self {
        self.plan_advisor = Some(advisor);
        self
    }

    /// Giữ xác minh bằng Redis (hoặc bộ nhớ) và kênh cập nhật tức thì
    pub fn with_realtime(mut self, holds: Arc<dyn HoldStore>, live: Arc<dyn LiveBus>, hold_config: HoldConfig) -> Self {
        self.holds = holds;
        self.live = live;
        self.hold_config = hold_config;
        self
    }

}

#[path = "application/holds.rs"]
mod holds;
#[path = "application/dossier.rs"]
mod dossier;
#[path = "application/events.rs"]
mod events;
#[path = "application/plans.rs"]
mod plans;
mod packages;
mod catalogs;
#[path = "application/approval.rs"]
mod approval;
#[path = "application/quotations.rs"]
mod quotations;
#[path = "application/reporting.rs"]
mod reporting;
#[path = "application/requests.rs"]
mod requests;
#[path = "application/tasks.rs"]
mod tasks;
#[path = "application/file_access.rs"]
mod file_access;
#[path = "application/bulk.rs"]
mod bulk;
pub use bulk::{EventRelated, RequestRelated};
#[path = "application/task_execution.rs"]
mod task_execution;
#[path = "application/task_tracking.rs"]
mod task_tracking;
#[path = "application/operations.rs"]
mod operations;
pub use operations::TaskCosts;
#[path = "application/issues.rs"]
mod issues;
#[path = "application/costs.rs"]
mod costs;
#[path = "application/payments.rs"]
mod payments;
#[path = "application/closure.rs"]
mod closure;
#[path = "application/event_reports.rs"]
mod event_reports;
#[path = "application/task_comments.rs"]
mod task_comments;
#[path = "application/outbox.rs"]
mod outbox;
pub use outbox::OutboxDispatcher;
