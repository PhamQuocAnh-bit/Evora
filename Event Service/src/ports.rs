use async_trait::async_trait;
use uuid::Uuid;

use crate::domain::*;

/// Outbox (T-310): hàng đợi sự kiện chờ gửi sang Notification Service (tiến trình nền)
#[async_trait]
pub trait OutboxStore: Send + Sync {
    /// Lấy một lô sự kiện đến hạn (status pending, next_attempt_at ≤ now), theo thứ tự phát sinh
    async fn due_outbox(&self, limit: i64) -> Result<Vec<PendingOutbox>, EventError>;
    async fn outbox_sent(&self, id: Uuid) -> Result<(), EventError>;
    /// Ghi lỗi; `give_up` ⇒ failed, ngược lại hẹn lần sau `retry_minutes`
    async fn outbox_failed(&self, id: Uuid, error: &str, give_up: bool, retry_minutes: i64) -> Result<(), EventError>;
}

/// Kết quả gửi một sự kiện sang Notification
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeliveryError {
    /// Không kết nối được (service tắt / chưa cấu hình) – hẹn lại cả lô
    Unreachable(String),
    /// Lỗi tạm thời của riêng sự kiện (5xx…) – thử lại theo backoff
    Retry(String),
    /// Dữ liệu sai (422) – gửi lại cũng vô ích, đánh dấu failed
    Rejected(String),
}

/// EV-S12: AI đề xuất công việc còn thiếu cho kế hoạch. Chỉ là gợi ý; lỗi ⇒ `AiUnavailable`.
#[async_trait]
pub trait PlanAdvisor: Send + Sync {
    async fn suggest_tasks(&self, context: &AiPlanContext) -> Result<Vec<AiTaskIdea>, EventError>;
}

/// T-304: hỏi File Service số tệp minh chứng (document_type = evidence) đang hoạt động của một báo cáo công việc.
/// Không hỏi được ⇒ `FileServiceUnavailable` (fail-closed).
#[async_trait]
pub trait EvidenceCounter: Send + Sync {
    async fn evidence_count(&self, report_id: Uuid) -> Result<i64, EventError>;
    /// T-401: trạng thái tệp + các đối tượng nó được gắn ((entity_type, entity_id)); tệp không tồn tại ⇒ None
    async fn file_links(&self, _file_id: Uuid) -> Result<Option<(String, Vec<(String, Uuid)>)>, EventError> {
        Err(EventError::FileServiceUnavailable)
    }
}

#[async_trait]
pub trait NotificationSender: Send + Sync {
    async fn deliver(&self, event: &PendingOutbox) -> Result<(), DeliveryError>;
}

#[async_trait]
pub trait EventRepository: Send + Sync {
    /// `outbox`: dựng sự kiện từ hồ sơ vừa tạo, ghi trong cùng giao dịch (T-310)
    async fn create_request(
        &self,
        input: CreateRequest,
        actor: Option<Uuid>,
        outbox: Outbox<'_, EventRequest>,
    ) -> Result<EventRequest, EventError>;
    async fn get_request(&self, id: Uuid) -> Result<EventRequest, EventError>;
    // ---- Giai đoạn 2 (UC-05..07)
    async fn update_quotation(&self, _id: Uuid, _input: CreateQuotation) -> Result<Quotation, EventError> {
        Err(EventError::Internal)
    }
    async fn get_quotation(&self, _id: Uuid) -> Result<Quotation, EventError> {
        Err(EventError::Internal)
    }
    // ---- Checklist cá nhân trong công việc (chỉ dòng của `owner`)
    async fn list_checklist(&self, _task_id: Uuid, _owner: Uuid) -> Result<Vec<ChecklistItem>, EventError> {
        Err(EventError::Internal)
    }
    async fn add_checklist_item(&self, _task_id: Uuid, _owner: Uuid, _content: &str) -> Result<ChecklistItem, EventError> {
        Err(EventError::Internal)
    }
    async fn update_checklist_item(&self, _id: Uuid, _owner: Uuid, _content: Option<&str>, _done: Option<bool>) -> Result<Option<ChecklistItem>, EventError> {
        Err(EventError::Internal)
    }
    async fn delete_checklist_item(&self, _id: Uuid, _owner: Uuid) -> Result<bool, EventError> {
        Err(EventError::Internal)
    }
    /// Duyệt hồ sơ "Chờ duyệt" trong một giao dịch; `package` = báo giá gói cần ghi "khách đã chấp nhận" (luồng gói)
    async fn approve_request(&self, _id: Uuid, _actor: Uuid, _package: Option<PackageAcceptance>, _outbox: Outbox<'_, EventRequest>) -> Result<EventRequest, EventError> {
        Err(EventError::Internal)
    }
    /// Bản chụp gói (hạng mục, giá) đúng lúc khách đồng ý
    async fn save_package_snapshot(&self, _request_id: Uuid, _package: &EventPackage) -> Result<(), EventError> {
        Err(EventError::Internal)
    }
    async fn package_snapshot(&self, _request_id: Uuid) -> Result<Option<EventPackage>, EventError> {
        Ok(None)
    }
    /// Công việc chứa dòng checklist của `owner` (không phải của mình ⇒ None)
    async fn checklist_task(&self, _id: Uuid, _owner: Uuid) -> Result<Option<Uuid>, EventError> {
        Err(EventError::Internal)
    }
    /// UC-06 7a: đánh dấu báo giá `sent` quá hạn (theo `today` giờ Việt Nam) thành `expired` trong giao dịch;
    /// idempotent – chỉ trả về các báo giá vừa được đổi ở lần gọi này
    async fn expire_quotations(&self, _today: chrono::NaiveDate, _scope: ExpireScope, _outbox: Outbox<'_, ExpiredQuotation>) -> Result<Vec<ExpiredQuotation>, EventError> {
        Ok(vec![])
    }
    /// FR-30: báo cáo tổng quan tổng hợp ở database (range.owner = chỉ sự kiện của QLSK)
    async fn report_overview(&self, _range: &ReportRange) -> Result<ReportOverview, EventError> {
        Err(EventError::Internal)
    }
    /// T-703: lịch sử trạng thái mới nhất trước (owner = chỉ phạm vi sự kiện của QLSK)
    async fn recent_activity(&self, _owner: Option<Uuid>, _filter: &ActivityFilter, _limit: i64, _offset: i64) -> Result<(Vec<ActivityItem>, i64), EventError> {
        Err(EventError::Internal)
    }
    /// UC-10: hoàn tất phân công trong giao dịch (mọi công việc đã có người; sự kiện 'assigned' chưa hoàn tất)
    async fn complete_staffing(&self, _event_id: Uuid, _actor: Uuid, _outbox: Outbox<'_, StaffingResult>) -> Result<StaffingResult, EventError> {
        Err(EventError::Internal)
    }
    // ---- Giai đoạn 3 (UC-08): kế hoạch tổ chức
    async fn latest_plan(&self, _event_id: Uuid) -> Result<Option<EventPlan>, EventError> {
        Err(EventError::Internal)
    }
    async fn list_plan_phases(&self, _event_id: Uuid) -> Result<Vec<PlanPhase>, EventError> {
        Err(EventError::Internal)
    }
    /// Team dự án của sự kiện
    async fn list_team(&self, _event_id: Uuid) -> Result<Vec<TeamMember>, EventError> {
        Ok(Vec::new())
    }
    // ---- Danh mục do Admin quản lý
    async fn list_catalogs(&self, _include_hidden: bool) -> Result<Vec<CatalogItem>, EventError> {
        Ok(Vec::new())
    }
    async fn get_catalog(&self, _id: Uuid) -> Result<Option<CatalogItem>, EventError> {
        Ok(None)
    }
    async fn create_catalog(&self, _actor: Uuid, _kind: CatalogKind, _input: &CatalogInput) -> Result<CatalogItem, EventError> {
        Err(EventError::Internal)
    }
    async fn update_catalog(&self, _id: Uuid, _actor: Uuid, _input: &CatalogInput) -> Result<CatalogItem, EventError> {
        Err(EventError::Internal)
    }
    async fn catalog_in_use(&self, _item: &CatalogItem) -> Result<bool, EventError> {
        Ok(true)
    }
    async fn delete_catalog(&self, _id: Uuid) -> Result<(), EventError> {
        Err(EventError::Internal)
    }
    // ---- Gói sự kiện cố định
    async fn list_packages(&self, _include_inactive: bool) -> Result<Vec<EventPackage>, EventError> {
        Ok(Vec::new())
    }
    async fn get_package(&self, _id: Uuid) -> Result<Option<EventPackage>, EventError> {
        Ok(None)
    }
    async fn save_package(&self, _id: Option<Uuid>, _actor: Uuid, _input: &PackageInput) -> Result<Uuid, EventError> {
        Err(EventError::Internal)
    }
    async fn set_request_package(&self, _request_id: Uuid, _package: Option<&EventPackage>) -> Result<EventRequest, EventError> {
        Err(EventError::Internal)
    }
    /// Lưu nháp trong giao dịch; chỉ khi sự kiện "new"; không đổi trạng thái sự kiện
    async fn save_plan_draft(&self, _event_id: Uuid, _actor: Uuid, _input: SavePlanInput) -> Result<(), EventError> {
        Err(EventError::Internal)
    }
    /// Gửi duyệt trong giao dịch: kế hoạch → pending_approval (ảnh chụp), sự kiện new → planning, ghi lịch sử
    async fn submit_plan(&self, _event_id: Uuid, _actor: Uuid, _outbox: Outbox<'_, PlanSubmitted>) -> Result<PlanSubmitted, EventError> {
        Err(EventError::Internal)
    }
    /// UC-09 trong giao dịch: kế hoạch pending_approval → approved | revision_requested, sự kiện planning → assigned | new
    async fn review_plan(&self, _event_id: Uuid, _actor: Uuid, _decision: PlanDecision, _note: Option<String>, _outbox: Outbox<'_, PlanReviewed>) -> Result<PlanReviewed, EventError> {
        Err(EventError::Internal)
    }
    // ---- GĐ6 (góp ý GVHD 16/11/2026): mẫu báo giá, milestone, yêu cầu thay đổi, ghi chú công việc, ngân sách gói, lịch
    async fn list_templates(&self) -> Result<Vec<EventTemplate>, EventError> {
        Err(EventError::Internal)
    }
    async fn get_template(&self, _code: &str) -> Result<Option<EventTemplate>, EventError> {
        Err(EventError::Internal)
    }
    async fn list_milestones(&self, _event_id: Uuid) -> Result<Vec<Milestone>, EventError> {
        Err(EventError::Internal)
    }
    async fn create_milestones(&self, _event_id: Uuid, _actor: Uuid, _items: Vec<MilestoneInput>) -> Result<Vec<Milestone>, EventError> {
        Err(EventError::Internal)
    }
    /// Sự kiện của milestone (NotFound nếu không có)
    async fn milestone_event(&self, _id: Uuid) -> Result<Uuid, EventError> {
        Err(EventError::Internal)
    }
    async fn update_milestone(&self, _id: Uuid, _actor: Uuid, _update: MilestoneUpdate) -> Result<Milestone, EventError> {
        Err(EventError::Internal)
    }
    async fn delete_milestone(&self, _id: Uuid) -> Result<(), EventError> {
        Err(EventError::Internal)
    }
    async fn list_change_requests(&self, _event_id: Uuid) -> Result<Vec<ChangeRequest>, EventError> {
        Err(EventError::Internal)
    }
    async fn get_change_request(&self, _id: Uuid) -> Result<ChangeRequest, EventError> {
        Err(EventError::Internal)
    }
    async fn create_change_request(&self, _event_id: Uuid, _actor: Uuid, _from_customer: bool, _input: NewChangeRequest, _outbox: Outbox<'_, ChangeRequest>) -> Result<ChangeRequest, EventError> {
        Err(EventError::Internal)
    }
    async fn change_messages(&self, _id: Uuid) -> Result<Vec<ChangeMessage>, EventError> {
        Err(EventError::Internal)
    }
    async fn add_change_message(&self, _id: Uuid, _actor: Uuid, _from_customer: bool, _content: String, _outbox: Outbox<'_, ChangeMessage>) -> Result<ChangeMessage, EventError> {
        Err(EventError::Internal)
    }
    /// Đổi trạng thái trong giao dịch (khóa dòng, Conflict nếu trạng thái đã khác `expected`), ghi dòng lưu vết vào trao đổi
    async fn decide_change_request(&self, _id: Uuid, _actor: Uuid, _from_customer: bool, _expected: &str, _decision: ChangeDecision, _outbox: Outbox<'_, ChangeRequest>) -> Result<ChangeRequest, EventError> {
        Err(EventError::Internal)
    }
    async fn list_task_notes(&self, _task_id: Uuid) -> Result<Vec<TaskNote>, EventError> {
        Err(EventError::Internal)
    }
    // ---- T-403 / UC-15: sổ vấn đề
    /// `reporter`: chỉ vấn đề người này báo (nhân viên không quản lý)
    async fn list_issues(&self, _event_id: Uuid, _reporter: Option<Uuid>, _status: Option<&str>) -> Result<Vec<Issue>, EventError> {
        Err(EventError::Internal)
    }
    async fn get_issue(&self, _id: Uuid) -> Result<Issue, EventError> {
        Err(EventError::Internal)
    }
    async fn issue_resolutions(&self, _id: Uuid) -> Result<Vec<IssueResolution>, EventError> {
        Err(EventError::Internal)
    }
    async fn create_issue(&self, _event_id: Uuid, _actor: Uuid, _input: NewIssue, _outbox: Outbox<'_, Issue>) -> Result<Issue, EventError> {
        Err(EventError::Internal)
    }
    /// Đổi mức độ trong giao dịch, ghi status_histories (ghi chú đổi mức độ)
    async fn update_issue_severity(&self, _id: Uuid, _actor: Uuid, _severity: &str) -> Result<Issue, EventError> {
        Err(EventError::Internal)
    }
    /// Lưu lần xử lý + đổi trạng thái (resolved / mở lại) + lịch sử + outbox trong 1 giao dịch
    async fn add_issue_resolution(&self, _id: Uuid, _actor: Uuid, _input: NewResolution, _outbox: Outbox<'_, Issue>) -> Result<Issue, EventError> {
        Err(EventError::Internal)
    }
    /// Locked nếu ghi chú đã được chuyển
    async fn promote_task_note(&self, _note_id: Uuid, _event_id: Uuid, _actor: Uuid, _input: NewIssue, _outbox: Outbox<'_, Issue>) -> Result<(Issue, TaskNote), EventError> {
        Err(EventError::Internal)
    }
    async fn get_task_note(&self, _id: Uuid) -> Result<TaskNote, EventError> {
        Err(EventError::Internal)
    }
    async fn add_task_note(&self, _task_id: Uuid, _actor: Uuid, _input: NewTaskNote, _outbox: Outbox<'_, TaskNote>) -> Result<TaskNote, EventError> {
        Err(EventError::Internal)
    }
    /// Conflict nếu ghi chú đã được xử lý
    async fn resolve_task_note(&self, _id: Uuid, _actor: Uuid, _resolution: String) -> Result<TaskNote, EventError> {
        Err(EventError::Internal)
    }
    async fn budget_view(&self, _event_id: Uuid) -> Result<BudgetView, EventError> {
        Err(EventError::Internal)
    }
    /// Ghi dự toán gói trong giao dịch; kiểm công việc thuộc sự kiện và tổng ≤ 80% giá trị hợp đồng trước VAT
    async fn set_budgets(&self, _event_id: Uuid, _items: &[BudgetLine]) -> Result<(), EventError> {
        Err(EventError::Internal)
    }
    // ---- Góp ý của khách hàng trong công việc
    async fn task_comments(&self, _task_id: Uuid) -> Result<Vec<TaskComment>, EventError> {
        Err(EventError::Internal)
    }
    async fn add_task_comment(&self, _task_id: Uuid, _actor: Uuid, _role: &str, _input: NewTaskComment, _outbox: Outbox<'_, TaskComment>) -> Result<TaskComment, EventError> {
        Err(EventError::Internal)
    }
    // ---- T-501 / UC-16..18
    async fn list_event_updates(&self, _event_id: Uuid) -> Result<Vec<EventUpdate>, EventError> {
        Err(EventError::Internal)
    }
    async fn insert_event_update(&self, _event_id: Uuid, _actor: Uuid, _title: &str, _content: &str, _outbox: Outbox<'_, EventUpdate>) -> Result<EventUpdate, EventError> {
        Err(EventError::Internal)
    }
    async fn get_closure(&self, _event_id: Uuid) -> Result<Option<EventClosure>, EventError> {
        Err(EventError::Internal)
    }
    async fn closure_facts(&self, _event_id: Uuid) -> Result<(i64, i64), EventError> {
        Err(EventError::Internal)
    }
    async fn event_team(&self, _event_id: Uuid) -> Result<Vec<Uuid>, EventError> {
        Err(EventError::Internal)
    }
    async fn service_scope(&self, _event_id: Uuid) -> Result<Vec<ServiceScopeItem>, EventError> {
        Err(EventError::Internal)
    }
    async fn complete_event(&self, _event_id: Uuid, _actor: Uuid, _note: &str, _money: ClosureMoney, _warnings: &[String], _snapshot: &serde_json::Value, _outbox: Outbox<'_, Event>) -> Result<Event, EventError> {
        Err(EventError::Internal)
    }
    // ---- Góp ý GVHD 17/12/2026: báo cáo tổng kết, dự toán công việc, kết quả công bố cho khách
    async fn event_report(&self, _event_id: Uuid) -> Result<Option<EventReport>, EventError> {
        Err(EventError::Internal)
    }
    async fn save_event_report(&self, _event_id: Uuid, _actor: Uuid, _content: &ReportContent) -> Result<EventReport, EventError> {
        Err(EventError::Internal)
    }
    async fn move_event_report(&self, _event_id: Uuid, _actor: Uuid, _to: &str, _note: Option<String>, _outbox: Outbox<'_, EventReport>) -> Result<EventReport, EventError> {
        Err(EventError::Internal)
    }
    async fn report_tasks(&self, _event_id: Uuid) -> Result<Vec<TaskFact>, EventError> {
        Err(EventError::Internal)
    }
    async fn report_counts(&self, _event_id: Uuid) -> Result<ReportCounts, EventError> {
        Err(EventError::Internal)
    }
    async fn task_estimates(&self, _event_id: Uuid, _task: Option<Uuid>) -> Result<Vec<TaskEstimate>, EventError> {
        Err(EventError::Internal)
    }
    async fn get_task_estimate(&self, _id: Uuid) -> Result<TaskEstimate, EventError> {
        Err(EventError::Internal)
    }
    async fn suggest_estimate(&self, _task_id: Uuid) -> Result<Option<EstimateSuggestion>, EventError> {
        Err(EventError::Internal)
    }
    #[allow(clippy::too_many_arguments)]
    async fn insert_task_estimate(&self, _event_id: Uuid, _task_id: Uuid, _actor: Uuid, _input: &NewTaskEstimate, _amount: i64, _approved: bool, _outbox: Outbox<'_, TaskEstimate>) -> Result<TaskEstimate, EventError> {
        Err(EventError::Internal)
    }
    async fn review_task_estimate(&self, _id: Uuid, _actor: Uuid, _approve: bool, _reason: Option<String>, _outbox: Outbox<'_, TaskEstimate>) -> Result<TaskEstimate, EventError> {
        Err(EventError::Internal)
    }
    async fn share_task(&self, _task_id: Uuid, _visible: bool, _output: Option<String>) -> Result<(), EventError> {
        Err(EventError::Internal)
    }
    // ---- T-402 / UC-14: thanh toán
    async fn get_installment(&self, _id: Uuid) -> Result<Installment, EventError> {
        Err(EventError::Internal)
    }
    async fn get_payment_record(&self, _id: Uuid) -> Result<PaymentRecord, EventError> {
        Err(EventError::Internal)
    }
    /// (tổng báo giá gồm VAT, tổng phát sinh đã chấp nhận, điều kiện thanh toán dạng chữ)
    async fn payment_required(&self, _event_id: Uuid) -> Result<(i64, i64, Option<String>), EventError> {
        Err(EventError::Internal)
    }
    async fn payment_view(&self, _event_id: Uuid, _event_name: String) -> Result<PaymentView, EventError> {
        Err(EventError::Internal)
    }
    async fn set_payment_plan(&self, _event_id: Uuid, _actor: Uuid, _lines: Vec<PlanLine>) -> Result<(), EventError> {
        Err(EventError::Internal)
    }
    async fn insert_payment(&self, _installment_id: Uuid, _actor: Uuid, _payment: CleanPayment, _outbox: Outbox<'_, PaymentRecord>) -> Result<PaymentRecord, EventError> {
        Err(EventError::Internal)
    }
    async fn decide_payment(&self, _id: Uuid, _actor: Uuid, _confirm: bool, _reason: Option<String>, _received: Option<i64>, _outbox: Outbox<'_, PaymentRecord>) -> Result<PaymentRecord, EventError> {
        Err(EventError::Internal)
    }
    async fn pending_payments(&self, _limit: i64) -> Result<Vec<PendingPayment>, EventError> {
        Err(EventError::Internal)
    }
    async fn add_installment_note(&self, _id: Uuid, _actor: Uuid, _note: &str) -> Result<Installment, EventError> {
        Err(EventError::Internal)
    }
    async fn set_customer_proof(&self, _id: Uuid, _file_id: Uuid, _outbox: Outbox<'_, Installment>) -> Result<Installment, EventError> {
        Err(EventError::Internal)
    }
    async fn overdue_installments(&self, _limit: i64) -> Result<Vec<OverdueInstallment>, EventError> {
        Err(EventError::Internal)
    }
    async fn mark_installment_overdue(&self, _item: &OverdueInstallment, _outbox: Outbox<'_, OverdueInstallment>) -> Result<bool, EventError> {
        Err(EventError::Internal)
    }
    // ---- T-401 / UC-13: khoản chi + dự toán theo hạng mục
    async fn task_report_ids(&self, _task_id: Uuid) -> Result<Vec<Uuid>, EventError> {
        Err(EventError::Internal)
    }
    async fn get_cost(&self, _id: Uuid) -> Result<EventCost, EventError> {
        Err(EventError::Internal)
    }
    async fn insert_cost(&self, _event_id: Uuid, _actor: Uuid, _cost: CleanCost, _status: &str, _outbox: Outbox<'_, EventCost>) -> Result<EventCost, EventError> {
        Err(EventError::Internal)
    }
    async fn resubmit_cost(&self, _id: Uuid, _cost: CleanCost, _status: &str, _outbox: Outbox<'_, EventCost>) -> Result<EventCost, EventError> {
        Err(EventError::Internal)
    }
    async fn review_cost(&self, _id: Uuid, _actor: Uuid, _approve: bool, _reason: Option<String>, _outbox: Outbox<'_, EventCost>) -> Result<EventCost, EventError> {
        Err(EventError::Internal)
    }
    async fn assign_cost_item(&self, _id: Uuid, _item: Option<Uuid>) -> Result<EventCost, EventError> {
        Err(EventError::Internal)
    }
    async fn get_estimate_item(&self, _id: Uuid) -> Result<CostEstimateItem, EventError> {
        Err(EventError::Internal)
    }
    async fn generate_estimate(&self, _event_id: Uuid, _actor: Uuid) -> Result<u64, EventError> {
        Err(EventError::Internal)
    }
    async fn add_estimate_item(&self, _event_id: Uuid, _actor: Uuid, _name: &str, _amount: i64, _parent: Option<Uuid>, _change_request: Option<Uuid>) -> Result<CostEstimateItem, EventError> {
        Err(EventError::Internal)
    }
    async fn update_estimate_item(&self, _id: Uuid, _name: Option<String>, _amount: Option<i64>) -> Result<CostEstimateItem, EventError> {
        Err(EventError::Internal)
    }
    async fn estimate_view(&self, _event_id: Uuid) -> Result<CostEstimateView, EventError> {
        Err(EventError::Internal)
    }
    async fn task_costs(&self, _task_id: Uuid) -> Result<(Option<i64>, Vec<EventCost>), EventError> {
        Err(EventError::Internal)
    }
    /// Lịch / Gantt: sự kiện giao nhau với [from, to] + hồ sơ đang tiếp nhận có ngày dự kiến trong khoảng; owner = chỉ của QLSK
    async fn schedule(&self, _from: chrono::DateTime<chrono::Utc>, _to: chrono::DateTime<chrono::Utc>, _owner: Option<Uuid>) -> Result<ScheduleView, EventError> {
        Err(EventError::Internal)
    }
    // ---- Giai đoạn 1 (UC-01..04): hồ sơ, liên hệ, đánh giá, thông báo
    async fn update_dossier(&self, _id: Uuid, _update: &DossierUpdate) -> Result<EventRequest, EventError> {
        Err(EventError::Internal)
    }
    async fn add_contact(&self, _id: Uuid, _actor: Uuid, _contact: &ContactLogInput) -> Result<Consultation, EventError> {
        Err(EventError::Internal)
    }
    async fn has_reached_contact(&self, _id: Uuid) -> Result<bool, EventError> {
        Err(EventError::Internal)
    }
    async fn evaluation_draft(&self, _id: Uuid) -> Result<Option<RequestEvaluation>, EventError> {
        Err(EventError::Internal)
    }
    async fn save_evaluation_draft(&self, _id: Uuid, _actor: Uuid, _input: &EvaluationInput) -> Result<RequestEvaluation, EventError> {
        Err(EventError::Internal)
    }
    async fn finalize_evaluation(&self, _id: Uuid, _actor: Uuid, _input: &EvaluationInput, _result: &str, _next: &RequestStatus, _expected: &RequestStatus, _outbox: Outbox<'_, RequestEvaluation>) -> Result<RequestEvaluation, EventError> {
        Err(EventError::Internal)
    }
    /// Lịch sử trạng thái của `event_request` hoặc `event`, mới nhất trước
    async fn status_history(&self, _entity_type: &str, _entity_id: Uuid) -> Result<Vec<StatusHistory>, EventError> {
        Ok(vec![])
    }
    /// Danh sách yêu cầu có lọc/sắp xếp/phân trang ở database; customer = chỉ yêu cầu của khách đó
    async fn search_requests(&self, _scope: RequestScope, _search: &RequestSearch, _limit: i64, _offset: i64) -> Result<RequestPage, EventError> {
        Err(EventError::Internal)
    }
    async fn list_requests(
        &self,
        scope: RequestScope,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<EventRequest>, EventError>;
    async fn set_request_status(
        &self,
        id: Uuid,
        actor: Uuid,
        input: RequestTransition,
        outbox: Outbox<'_, EventRequest>,
    ) -> Result<EventRequest, EventError>;
    async fn add_consultation(
        &self,
        id: Uuid,
        actor: Uuid,
        input: CreateConsultation,
    ) -> Result<Consultation, EventError>;
    async fn list_consultations(&self, id: Uuid) -> Result<Vec<Consultation>, EventError>;
    async fn list_evaluations(&self, id: Uuid) -> Result<Vec<RequestEvaluation>, EventError>;
    async fn create_quotation(
        &self,
        id: Uuid,
        actor: Uuid,
        input: CreateQuotation,
    ) -> Result<Quotation, EventError>;
    async fn list_quotations(
        &self,
        id: Uuid,
        customer_view: bool,
    ) -> Result<Vec<Quotation>, EventError>;
    async fn send_quotation(&self, id: Uuid, actor: Uuid, outbox: Outbox<'_, Quotation>) -> Result<Quotation, EventError>;
    async fn respond_quotation(
        &self,
        id: Uuid,
        actor: Uuid,
        input: QuotationResponseInput,
        outbox: Outbox<'_, QuotationResponse>,
    ) -> Result<QuotationResponse, EventError>;
    async fn create_event(
        &self,
        request_id: Uuid,
        quotation_id: Uuid,
        actor: Uuid,
        input: CreateEvent,
        outbox: Outbox<'_, Event>,
    ) -> Result<Event, EventError>;
    async fn get_event(&self, id: Uuid) -> Result<Event, EventError>;
    async fn update_event(
        &self,
        id: Uuid,
        actor: Uuid,
        input: UpdateEvent,
    ) -> Result<Event, EventError>;
    async fn list_events(
        &self,
        customer_id: Option<Uuid>,
        member_id: Option<Uuid>,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<Event>, EventError>;
    async fn transition_event(
        &self,
        id: Uuid,
        actor: Uuid,
        input: EventTransition,
        outbox: Outbox<'_, Event>,
    ) -> Result<Event, EventError>;
    async fn add_member(&self, id: Uuid, actor: Uuid, input: AddMember) -> Result<(), EventError>;
    async fn create_task(
        &self,
        event_id: Uuid,
        actor: Uuid,
        input: CreateTask,
    ) -> Result<EventTask, EventError>;
    async fn assign_task(
        &self,
        task_id: Uuid,
        actor: Uuid,
        input: AssignTask,
        outbox: Outbox<'_, ()>,
    ) -> Result<(), EventError>;
    /// EV-S11: việc chưa xong của `users` ở sự kiện khác (không phải `exclude_event`) còn hoạt động, có khoảng thời gian chạm [from, to]
    async fn busy_tasks(&self, users: &[Uuid], exclude_event: Uuid, from: chrono::DateTime<chrono::Utc>, to: chrono::DateTime<chrono::Utc>) -> Result<Vec<BusyTask>, EventError>;
    // ---- UC-11 (T-304): nhân viên thực hiện công việc. Hàm ghi khóa dòng công việc, kiểm trạng thái trong giao dịch.
    /// "Công việc của tôi": công việc được giao cho `user` (kèm sự kiện, thời điểm bắt đầu / gửi xác nhận)
    async fn my_tasks(&self, user: Uuid) -> Result<Vec<TaskDetail>, EventError>;
    async fn task_detail(&self, task_id: Uuid) -> Result<Option<TaskDetail>, EventError>;
    /// Lịch sử cập nhật (mới nhất trước)
    async fn task_updates(&self, task_id: Uuid) -> Result<Vec<TaskUpdate>, EventError>;
    /// assigned → in_progress (Conflict nếu không còn assigned)
    async fn start_task(&self, task_id: Uuid, actor: Uuid, note: Option<String>, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError>;
    /// Giữ in_progress, ghi tiến độ (Conflict nếu không ở in_progress)
    async fn progress_task(&self, task_id: Uuid, actor: Uuid, progress: i16, note: String, interim_result: Option<String>) -> Result<EventTask, EventError>;
    /// Tạo event_issues gắn công việc (assigned / in_progress), công việc giữ nguyên trạng thái
    async fn report_task_issue(&self, task_id: Uuid, actor: Uuid, title: String, description: Option<String>, outbox: Outbox<'_, EventIssue>) -> Result<EventIssue, EventError>;
    /// Báo cáo nháp (kind = report) khi in_progress – minh chứng gắn vào id này
    async fn create_task_report(&self, task_id: Uuid, actor: Uuid, result: Option<String>) -> Result<TaskReport, EventError>;
    /// Người tạo báo cáo nháp `report_id` của công việc (None nếu không phải báo cáo của công việc này)
    async fn task_report_author(&self, task_id: Uuid, report_id: Uuid) -> Result<Option<Uuid>, EventError>;
    /// in_progress → pending_review, ghi kết quả (Conflict nếu không còn in_progress)
    async fn submit_task(&self, task_id: Uuid, actor: Uuid, report_id: Uuid, result: String, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError>;
    // ---- UC-12 (T-305): QLSK theo dõi & xác nhận. Ghi lịch sử (task_progress_updates) + outbox trong cùng giao dịch.
    /// Báo cáo kết quả (kind = report) gần nhất của công việc – để kiểm lại minh chứng trước khi xác nhận
    async fn latest_task_report(&self, task_id: Uuid) -> Result<Option<Uuid>, EventError>;
    /// pending_review → done (100%) hoặc → in_progress (yêu cầu làm lại); Conflict nếu không còn pending_review
    async fn review_task(&self, task_id: Uuid, actor: Uuid, approve: bool, note: Option<String>, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError>;
    /// Nhắc nhở (assigned / in_progress), không đổi trạng thái
    async fn remind_task(&self, task_id: Uuid, actor: Uuid, note: Option<String>, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError>;
    /// Đổi hạn (chưa done), lịch sử ghi hạn cũ → mới + lý do
    async fn change_task_due(&self, task_id: Uuid, actor: Uuid, due: chrono::DateTime<chrono::Utc>, reason: String, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError>;
    /// Thay người thực hiện `from` bằng `to` (không ở pending_review / done)
    async fn reassign_task(&self, task_id: Uuid, actor: Uuid, from: Uuid, to: Uuid, reason: String, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError>;
    /// Job 7b: công việc đã quá hạn, sự kiện đang thực hiện, chưa được báo cho hạn hiện tại
    async fn overdue_unnotified(&self, limit: i64) -> Result<Vec<OverdueTask>, EventError>;
    /// Ghi "đã báo trễ" cho hạn này + outbox (cùng giao dịch); false nếu đã báo (chạy song song) hoặc hạn đã đổi
    async fn mark_overdue_notified(&self, task: &OverdueTask, outbox: Outbox<'_, OverdueTask>) -> Result<bool, EventError>;
    async fn list_tasks(
        &self,
        event_id: Uuid,
        actor: Uuid,
        can_view_all: bool,
    ) -> Result<Vec<EventTask>, EventError>;
    async fn record_cost(
        &self,
        event_id: Uuid,
        actor: Uuid,
        input: RecordCost,
    ) -> Result<EventCost, EventError>;
    async fn list_costs(&self, event_id: Uuid) -> Result<Vec<EventCost>, EventError>;
    async fn get_event_summary(&self, event_id: Uuid) -> Result<EventSummary, EventError>;
    async fn create_event_review(
        &self,
        event_id: Uuid,
        customer_user_id: Uuid,
        input: CreateEventReview,
    ) -> Result<EventReview, EventError>;
    async fn get_event_review(&self, event_id: Uuid) -> Result<Option<EventReview>, EventError>;
    async fn can_view_event(&self, event_id: Uuid, actor: Uuid) -> Result<bool, EventError>;
    async fn can_view_request(&self, request_id: Uuid, actor: Uuid) -> Result<bool, EventError>;
    async fn is_task_assignee(&self, task_id: Uuid, actor: Uuid) -> Result<bool, EventError>;
    async fn event_manager(&self, event_id: Uuid) -> Result<Uuid, EventError>;
    async fn task_event(&self, task_id: Uuid) -> Result<Uuid, EventError>;
    async fn request_manager(&self, request_id: Uuid) -> Result<Option<Uuid>, EventError>;
    async fn quotation_request(&self, quotation_id: Uuid) -> Result<Uuid, EventError>;
    async fn quotation_status(&self, quotation_id: Uuid) -> Result<QuotationStatus, EventError>;
    /// T-300: sự kiện chứa đối tượng được gắn tệp + quan hệ của người dùng với sự kiện đó (None = không tồn tại)
    async fn file_target(&self, entity: FileEntity, entity_id: Uuid, actor: Uuid) -> Result<Option<FileTarget>, EventError>;
    // T-705: đọc gom theo danh sách id đã lọc quyền (thay N+1 lời gọi của Front-end)
    async fn quotations_for(&self, request_ids: &[Uuid], customer_view: bool) -> Result<Vec<Quotation>, EventError>;
    async fn consultations_for(&self, request_ids: &[Uuid]) -> Result<Vec<Consultation>, EventError>;
    async fn evaluations_for(&self, request_ids: &[Uuid]) -> Result<Vec<RequestEvaluation>, EventError>;
    async fn tasks_for(&self, event_ids: &[Uuid], actor: Uuid, can_view_all: bool) -> Result<Vec<EventTask>, EventError>;
    async fn costs_for(&self, event_ids: &[Uuid]) -> Result<Vec<EventCost>, EventError>;
}

#[async_trait]
pub trait IdentityProvider: Send + Sync {
    async fn authenticate(&self, bearer_token: &str) -> Result<Principal, EventError>;
}

/// Kho "giữ xác minh" có thời hạn (Redis: SET NX EX; dự phòng: bộ nhớ). Thao tác phải nguyên tử.
#[async_trait]
pub trait HoldStore: Send + Sync {
    /// Giữ nếu chưa ai giữ / đã hết hạn; người đang giữ gọi lại thì giữ nguyên
    async fn acquire(&self, request_id: Uuid, user_id: Uuid, ttl_secs: u64) -> Result<HoldOutcome, EventError>;
    /// Gia hạn (chỉ người đang giữ, tối đa max_extensions lần)
    async fn extend(&self, request_id: Uuid, user_id: Uuid, ttl_secs: u64, max_extensions: u32) -> Result<HoldOutcome, EventError>;
    /// Nhả (chỉ người đang giữ)
    async fn release(&self, request_id: Uuid, user_id: Uuid) -> Result<(), EventError>;
    async fn get(&self, request_id: Uuid) -> Result<Option<Hold>, EventError>;
    async fn list(&self) -> Result<Vec<Hold>, EventError>;
}

/// Kênh cập nhật tức thì tới các màn hình đang mở (Redis Pub/Sub khi có, nội bộ khi không)
pub trait LiveBus: Send + Sync {
    fn publish(&self, message: LiveMessage);
    fn subscribe(&self) -> tokio::sync::broadcast::Receiver<String>;
}

/// Dịch vụ của Identity Service gọi nội bộ (khóa X-Internal-Service-Key)
#[async_trait]
pub trait Company: Send + Sync {
    /// Chức danh của một nhân viên; None nếu không tra cứu được (Identity chưa cấu hình)
    async fn staff_roles(&self, user_id: Uuid) -> Result<Option<Vec<String>>, EventError>;
    /// Email của nhân viên đang hoạt động có một trong các chức danh
    async fn staff_emails(&self, roles: &[&str]) -> Result<Vec<String>, EventError>;
}
