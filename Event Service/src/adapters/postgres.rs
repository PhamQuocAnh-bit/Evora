use async_trait::async_trait;
use sqlx::{PgPool, Row, postgres::PgRow};
use uuid::Uuid;

use crate::{domain::*, ports::EventRepository};

pub struct PgEventRepository {
    pool: PgPool,
}
impl PgEventRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

mod mapping;
use mapping::*;

mod access;
mod bulk;
mod file_access;
mod activity;
mod events;
mod expiry;
mod overview;
mod plans;
mod packages;
mod catalogs;
mod quotations;
mod reporting;
mod dossier;
mod history;
mod request_search;
mod requests;
mod tasks;
mod outbox;
use outbox::write_outbox;
mod task_execution;
mod checklists;
mod task_tracking;
mod operations;
mod collaboration;
mod issues;
mod costs;
mod payments;
mod closure;
mod task_comments;
mod event_reports;

#[async_trait]
impl EventRepository for PgEventRepository {
    async fn list_templates(&self) -> Result<Vec<EventTemplate>, EventError> {
        PgEventRepository::list_templates(self).await
    }
    async fn get_template(&self, code: &str) -> Result<Option<EventTemplate>, EventError> {
        PgEventRepository::get_template(self, code).await
    }
    async fn list_milestones(&self, event_id: Uuid) -> Result<Vec<Milestone>, EventError> {
        PgEventRepository::list_milestones(self, event_id).await
    }
    async fn create_milestones(&self, event_id: Uuid, actor: Uuid, items: Vec<MilestoneInput>) -> Result<Vec<Milestone>, EventError> {
        PgEventRepository::create_milestones(self, event_id, actor, items).await
    }
    async fn milestone_event(&self, id: Uuid) -> Result<Uuid, EventError> {
        PgEventRepository::milestone_event(self, id).await
    }
    async fn update_milestone(&self, id: Uuid, actor: Uuid, update: MilestoneUpdate) -> Result<Milestone, EventError> {
        PgEventRepository::update_milestone(self, id, actor, update).await
    }
    async fn delete_milestone(&self, id: Uuid) -> Result<(), EventError> {
        PgEventRepository::delete_milestone(self, id).await
    }
    async fn list_change_requests(&self, event_id: Uuid) -> Result<Vec<ChangeRequest>, EventError> {
        PgEventRepository::list_change_requests(self, event_id).await
    }
    async fn get_change_request(&self, id: Uuid) -> Result<ChangeRequest, EventError> {
        PgEventRepository::get_change_request(self, id).await
    }
    async fn create_change_request(&self, event_id: Uuid, actor: Uuid, from_customer: bool, input: NewChangeRequest, outbox: Outbox<'_, ChangeRequest>) -> Result<ChangeRequest, EventError> {
        PgEventRepository::create_change_request(self, event_id, actor, from_customer, input, outbox).await
    }
    async fn change_messages(&self, id: Uuid) -> Result<Vec<ChangeMessage>, EventError> {
        PgEventRepository::change_messages(self, id).await
    }
    async fn add_change_message(&self, id: Uuid, actor: Uuid, from_customer: bool, content: String, outbox: Outbox<'_, ChangeMessage>) -> Result<ChangeMessage, EventError> {
        PgEventRepository::add_change_message(self, id, actor, from_customer, content, outbox).await
    }
    async fn decide_change_request(&self, id: Uuid, actor: Uuid, from_customer: bool, expected: &str, decision: ChangeDecision, outbox: Outbox<'_, ChangeRequest>) -> Result<ChangeRequest, EventError> {
        PgEventRepository::decide_change_request(self, id, actor, from_customer, expected, decision, outbox).await
    }
    async fn list_task_notes(&self, task_id: Uuid) -> Result<Vec<TaskNote>, EventError> {
        PgEventRepository::list_task_notes(self, task_id).await
    }
    async fn list_issues(&self, event_id: Uuid, reporter: Option<Uuid>, status: Option<&str>) -> Result<Vec<Issue>, EventError> {
        PgEventRepository::list_issues(self, event_id, reporter, status).await
    }
    async fn get_issue(&self, id: Uuid) -> Result<Issue, EventError> {
        PgEventRepository::get_issue(self, id).await
    }
    async fn issue_resolutions(&self, id: Uuid) -> Result<Vec<IssueResolution>, EventError> {
        PgEventRepository::issue_resolutions(self, id).await
    }
    async fn create_issue(&self, event_id: Uuid, actor: Uuid, input: NewIssue, outbox: Outbox<'_, Issue>) -> Result<Issue, EventError> {
        PgEventRepository::create_issue(self, event_id, actor, input, outbox).await
    }
    async fn update_issue_severity(&self, id: Uuid, actor: Uuid, severity: &str) -> Result<Issue, EventError> {
        PgEventRepository::update_issue_severity(self, id, actor, severity).await
    }
    async fn add_issue_resolution(&self, id: Uuid, actor: Uuid, input: NewResolution, outbox: Outbox<'_, Issue>) -> Result<Issue, EventError> {
        PgEventRepository::add_issue_resolution(self, id, actor, input, outbox).await
    }
    async fn promote_task_note(&self, note_id: Uuid, event_id: Uuid, actor: Uuid, input: NewIssue, outbox: Outbox<'_, Issue>) -> Result<(Issue, TaskNote), EventError> {
        PgEventRepository::promote_task_note(self, note_id, event_id, actor, input, outbox).await
    }
    async fn get_task_note(&self, id: Uuid) -> Result<TaskNote, EventError> {
        PgEventRepository::get_task_note(self, id).await
    }
    async fn add_task_note(&self, task_id: Uuid, actor: Uuid, input: NewTaskNote, outbox: Outbox<'_, TaskNote>) -> Result<TaskNote, EventError> {
        PgEventRepository::add_task_note(self, task_id, actor, input, outbox).await
    }
    async fn resolve_task_note(&self, id: Uuid, actor: Uuid, resolution: String) -> Result<TaskNote, EventError> {
        PgEventRepository::resolve_task_note(self, id, actor, resolution).await
    }
    async fn budget_view(&self, event_id: Uuid) -> Result<BudgetView, EventError> {
        PgEventRepository::budget_view(self, event_id).await
    }
    async fn set_budgets(&self, event_id: Uuid, items: &[BudgetLine]) -> Result<(), EventError> {
        PgEventRepository::set_budgets(self, event_id, items).await
    }
    async fn task_comments(&self, task_id: Uuid) -> Result<Vec<TaskComment>, EventError> {
        PgEventRepository::task_comments(self, task_id).await
    }
    async fn add_task_comment(&self, task_id: Uuid, actor: Uuid, role: &str, input: NewTaskComment, outbox: Outbox<'_, TaskComment>) -> Result<TaskComment, EventError> {
        PgEventRepository::add_task_comment(self, task_id, actor, role, input, outbox).await
    }
    async fn list_event_updates(&self, event_id: Uuid) -> Result<Vec<EventUpdate>, EventError> {
        PgEventRepository::list_event_updates(self, event_id).await
    }
    async fn insert_event_update(&self, event_id: Uuid, actor: Uuid, title: &str, content: &str, outbox: Outbox<'_, EventUpdate>) -> Result<EventUpdate, EventError> {
        PgEventRepository::insert_event_update(self, event_id, actor, title, content, outbox).await
    }
    async fn get_closure(&self, event_id: Uuid) -> Result<Option<EventClosure>, EventError> {
        PgEventRepository::get_closure(self, event_id).await
    }
    async fn closure_facts(&self, event_id: Uuid) -> Result<(i64, i64), EventError> {
        PgEventRepository::closure_facts(self, event_id).await
    }
    async fn event_team(&self, event_id: Uuid) -> Result<Vec<Uuid>, EventError> {
        PgEventRepository::event_team(self, event_id).await
    }
    async fn service_scope(&self, event_id: Uuid) -> Result<Vec<ServiceScopeItem>, EventError> {
        PgEventRepository::service_scope(self, event_id).await
    }
    async fn complete_event(&self, event_id: Uuid, actor: Uuid, note: &str, money: ClosureMoney, warnings: &[String], snapshot: &serde_json::Value, outbox: Outbox<'_, Event>) -> Result<Event, EventError> {
        PgEventRepository::complete_event(self, event_id, actor, note, money, warnings, snapshot, outbox).await
    }
    async fn event_report(&self, event_id: Uuid) -> Result<Option<EventReport>, EventError> {
        PgEventRepository::event_report(self, event_id).await
    }
    async fn save_event_report(&self, event_id: Uuid, actor: Uuid, content: &ReportContent) -> Result<EventReport, EventError> {
        PgEventRepository::save_event_report(self, event_id, actor, content).await
    }
    async fn move_event_report(&self, event_id: Uuid, actor: Uuid, to: &str, note: Option<String>, outbox: Outbox<'_, EventReport>) -> Result<EventReport, EventError> {
        PgEventRepository::move_event_report(self, event_id, actor, to, note, outbox).await
    }
    async fn report_tasks(&self, event_id: Uuid) -> Result<Vec<TaskFact>, EventError> {
        PgEventRepository::report_tasks(self, event_id).await
    }
    async fn report_counts(&self, event_id: Uuid) -> Result<ReportCounts, EventError> {
        PgEventRepository::report_counts(self, event_id).await
    }
    async fn task_estimates(&self, event_id: Uuid, task: Option<Uuid>) -> Result<Vec<TaskEstimate>, EventError> {
        PgEventRepository::task_estimates(self, event_id, task).await
    }
    async fn get_task_estimate(&self, id: Uuid) -> Result<TaskEstimate, EventError> {
        PgEventRepository::get_task_estimate(self, id).await
    }
    async fn suggest_estimate(&self, task_id: Uuid) -> Result<Option<EstimateSuggestion>, EventError> {
        PgEventRepository::suggest_estimate(self, task_id).await
    }
    async fn insert_task_estimate(&self, event_id: Uuid, task_id: Uuid, actor: Uuid, input: &NewTaskEstimate, amount: i64, approved: bool, outbox: Outbox<'_, TaskEstimate>) -> Result<TaskEstimate, EventError> {
        PgEventRepository::insert_task_estimate(self, event_id, task_id, actor, input, amount, approved, outbox).await
    }
    async fn review_task_estimate(&self, id: Uuid, actor: Uuid, approve: bool, reason: Option<String>, outbox: Outbox<'_, TaskEstimate>) -> Result<TaskEstimate, EventError> {
        PgEventRepository::review_task_estimate(self, id, actor, approve, reason, outbox).await
    }
    async fn share_task(&self, task_id: Uuid, visible: bool, output: Option<String>) -> Result<(), EventError> {
        PgEventRepository::share_task(self, task_id, visible, output).await
    }
    async fn get_installment(&self, id: Uuid) -> Result<Installment, EventError> {
        PgEventRepository::get_installment(self, id).await
    }
    async fn get_payment_record(&self, id: Uuid) -> Result<PaymentRecord, EventError> {
        PgEventRepository::get_payment_record(self, id).await
    }
    async fn payment_required(&self, event_id: Uuid) -> Result<(i64, i64, Option<String>), EventError> {
        PgEventRepository::payment_required(self, event_id).await
    }
    async fn payment_view(&self, event_id: Uuid, event_name: String) -> Result<PaymentView, EventError> {
        PgEventRepository::payment_view(self, event_id, event_name).await
    }
    async fn set_payment_plan(&self, event_id: Uuid, actor: Uuid, lines: Vec<PlanLine>) -> Result<(), EventError> {
        PgEventRepository::set_payment_plan(self, event_id, actor, lines).await
    }
    async fn insert_payment(&self, installment_id: Uuid, actor: Uuid, payment: CleanPayment, outbox: Outbox<'_, PaymentRecord>) -> Result<PaymentRecord, EventError> {
        PgEventRepository::insert_payment(self, installment_id, actor, payment, outbox).await
    }
    async fn decide_payment(&self, id: Uuid, actor: Uuid, confirm: bool, reason: Option<String>, received: Option<i64>, outbox: Outbox<'_, PaymentRecord>) -> Result<PaymentRecord, EventError> {
        PgEventRepository::decide_payment(self, id, actor, confirm, reason, received, outbox).await
    }
    async fn pending_payments(&self, limit: i64) -> Result<Vec<PendingPayment>, EventError> {
        PgEventRepository::pending_payments(self, limit).await
    }
    async fn add_installment_note(&self, id: Uuid, actor: Uuid, note: &str) -> Result<Installment, EventError> {
        PgEventRepository::add_installment_note(self, id, actor, note).await
    }
    async fn set_customer_proof(&self, id: Uuid, file_id: Uuid, outbox: Outbox<'_, Installment>) -> Result<Installment, EventError> {
        PgEventRepository::set_customer_proof(self, id, file_id, outbox).await
    }
    async fn overdue_installments(&self, limit: i64) -> Result<Vec<OverdueInstallment>, EventError> {
        PgEventRepository::overdue_installments(self, limit).await
    }
    async fn mark_installment_overdue(&self, item: &OverdueInstallment, outbox: Outbox<'_, OverdueInstallment>) -> Result<bool, EventError> {
        PgEventRepository::mark_installment_overdue(self, item, outbox).await
    }
    async fn task_report_ids(&self, task_id: Uuid) -> Result<Vec<Uuid>, EventError> {
        PgEventRepository::task_report_ids(self, task_id).await
    }
    async fn get_cost(&self, id: Uuid) -> Result<EventCost, EventError> {
        PgEventRepository::get_cost(self, id).await
    }
    async fn insert_cost(&self, event_id: Uuid, actor: Uuid, cost: CleanCost, status: &str, outbox: Outbox<'_, EventCost>) -> Result<EventCost, EventError> {
        PgEventRepository::insert_cost(self, event_id, actor, cost, status, outbox).await
    }
    async fn resubmit_cost(&self, id: Uuid, cost: CleanCost, status: &str, outbox: Outbox<'_, EventCost>) -> Result<EventCost, EventError> {
        PgEventRepository::resubmit_cost(self, id, cost, status, outbox).await
    }
    async fn review_cost(&self, id: Uuid, actor: Uuid, approve: bool, reason: Option<String>, outbox: Outbox<'_, EventCost>) -> Result<EventCost, EventError> {
        PgEventRepository::review_cost(self, id, actor, approve, reason, outbox).await
    }
    async fn assign_cost_item(&self, id: Uuid, item: Option<Uuid>) -> Result<EventCost, EventError> {
        PgEventRepository::assign_cost_item(self, id, item).await
    }
    async fn get_estimate_item(&self, id: Uuid) -> Result<CostEstimateItem, EventError> {
        PgEventRepository::get_estimate_item(self, id).await
    }
    async fn generate_estimate(&self, event_id: Uuid, actor: Uuid) -> Result<u64, EventError> {
        PgEventRepository::generate_estimate(self, event_id, actor).await
    }
    async fn add_estimate_item(&self, event_id: Uuid, actor: Uuid, name: &str, amount: i64, parent: Option<Uuid>, change_request: Option<Uuid>) -> Result<CostEstimateItem, EventError> {
        PgEventRepository::add_estimate_item(self, event_id, actor, name, amount, parent, change_request).await
    }
    async fn update_estimate_item(&self, id: Uuid, name: Option<String>, amount: Option<i64>) -> Result<CostEstimateItem, EventError> {
        PgEventRepository::update_estimate_item(self, id, name, amount).await
    }
    async fn estimate_view(&self, event_id: Uuid) -> Result<CostEstimateView, EventError> {
        PgEventRepository::estimate_view(self, event_id).await
    }
    async fn task_costs(&self, task_id: Uuid) -> Result<(Option<i64>, Vec<EventCost>), EventError> {
        PgEventRepository::task_costs(self, task_id).await
    }
    async fn schedule(&self, from: chrono::DateTime<chrono::Utc>, to: chrono::DateTime<chrono::Utc>, owner: Option<Uuid>) -> Result<ScheduleView, EventError> {
        PgEventRepository::schedule(self, from, to, owner).await
    }
    async fn update_quotation(&self, id: Uuid, input: CreateQuotation) -> Result<Quotation, EventError> {
        PgEventRepository::update_quotation(self, id, input).await
    }
    async fn get_quotation(&self, id: Uuid) -> Result<Quotation, EventError> {
        PgEventRepository::get_quotation(self, id).await
    }
    async fn expire_quotations(&self, today: chrono::NaiveDate, scope: ExpireScope, outbox: Outbox<'_, ExpiredQuotation>) -> Result<Vec<ExpiredQuotation>, EventError> {
        PgEventRepository::expire_quotations(self, today, scope, outbox).await
    }
    async fn complete_staffing(&self, event_id: Uuid, actor: Uuid, outbox: Outbox<'_, StaffingResult>) -> Result<StaffingResult, EventError> {
        PgEventRepository::complete_staffing(self, event_id, actor, outbox).await
    }
    async fn report_overview(&self, range: &ReportRange) -> Result<ReportOverview, EventError> {
        PgEventRepository::report_overview(self, range).await
    }
    async fn recent_activity(&self, owner: Option<Uuid>, filter: &ActivityFilter, limit: i64, offset: i64) -> Result<(Vec<ActivityItem>, i64), EventError> {
        PgEventRepository::recent_activity(self, owner, filter, limit, offset).await
    }
    async fn latest_plan(&self, event_id: Uuid) -> Result<Option<EventPlan>, EventError> {
        PgEventRepository::latest_plan(self, event_id).await
    }
    async fn list_plan_phases(&self, event_id: Uuid) -> Result<Vec<PlanPhase>, EventError> {
        PgEventRepository::list_plan_phases(self, event_id).await
    }
    async fn list_team(&self, event_id: Uuid) -> Result<Vec<TeamMember>, EventError> {
        PgEventRepository::list_team(self, event_id).await
    }
    async fn list_catalogs(&self, include_hidden: bool) -> Result<Vec<CatalogItem>, EventError> {
        PgEventRepository::list_catalogs(self, include_hidden).await
    }
    async fn get_catalog(&self, id: Uuid) -> Result<Option<CatalogItem>, EventError> {
        PgEventRepository::get_catalog(self, id).await
    }
    async fn create_catalog(&self, actor: Uuid, kind: CatalogKind, input: &CatalogInput) -> Result<CatalogItem, EventError> {
        PgEventRepository::create_catalog(self, actor, kind, input).await
    }
    async fn update_catalog(&self, id: Uuid, actor: Uuid, input: &CatalogInput) -> Result<CatalogItem, EventError> {
        PgEventRepository::update_catalog(self, id, actor, input).await
    }
    async fn catalog_in_use(&self, item: &CatalogItem) -> Result<bool, EventError> {
        PgEventRepository::catalog_in_use(self, item).await
    }
    async fn delete_catalog(&self, id: Uuid) -> Result<(), EventError> {
        PgEventRepository::delete_catalog(self, id).await
    }
    async fn list_packages(&self, include_inactive: bool) -> Result<Vec<EventPackage>, EventError> {
        PgEventRepository::list_packages(self, include_inactive).await
    }
    async fn get_package(&self, id: Uuid) -> Result<Option<EventPackage>, EventError> {
        PgEventRepository::get_package(self, id).await
    }
    async fn save_package(&self, id: Option<Uuid>, actor: Uuid, input: &PackageInput) -> Result<Uuid, EventError> {
        PgEventRepository::save_package(self, id, actor, input).await
    }
    async fn set_request_package(&self, request_id: Uuid, package: Option<&EventPackage>) -> Result<EventRequest, EventError> {
        PgEventRepository::set_request_package(self, request_id, package).await
    }
    async fn save_plan_draft(&self, event_id: Uuid, actor: Uuid, input: SavePlanInput) -> Result<(), EventError> {
        PgEventRepository::save_plan_draft(self, event_id, actor, input).await
    }
    async fn submit_plan(&self, event_id: Uuid, actor: Uuid, outbox: Outbox<'_, PlanSubmitted>) -> Result<PlanSubmitted, EventError> {
        PgEventRepository::submit_plan(self, event_id, actor, outbox).await
    }
    async fn review_plan(&self, event_id: Uuid, actor: Uuid, decision: PlanDecision, note: Option<String>, outbox: Outbox<'_, PlanReviewed>) -> Result<PlanReviewed, EventError> {
        PgEventRepository::review_plan(self, event_id, actor, decision, note, outbox).await
    }
    async fn update_dossier(&self, id: Uuid, update: &DossierUpdate) -> Result<EventRequest, EventError> {
        PgEventRepository::update_dossier(self, id, update).await
    }
    async fn add_contact(&self, id: Uuid, actor: Uuid, contact: &ContactLogInput) -> Result<Consultation, EventError> {
        PgEventRepository::add_contact(self, id, actor, contact).await
    }
    async fn has_reached_contact(&self, id: Uuid) -> Result<bool, EventError> {
        PgEventRepository::has_reached_contact(self, id).await
    }
    async fn evaluation_draft(&self, id: Uuid) -> Result<Option<RequestEvaluation>, EventError> {
        PgEventRepository::evaluation_draft(self, id).await
    }
    async fn save_evaluation_draft(&self, id: Uuid, actor: Uuid, input: &EvaluationInput) -> Result<RequestEvaluation, EventError> {
        PgEventRepository::save_evaluation_draft(self, id, actor, input).await
    }
    async fn finalize_evaluation(&self, id: Uuid, actor: Uuid, input: &EvaluationInput, result: &str, next: &RequestStatus, expected: &RequestStatus, outbox: Outbox<'_, RequestEvaluation>) -> Result<RequestEvaluation, EventError> {
        PgEventRepository::finalize_evaluation(self, id, actor, input, result, next, expected, outbox).await
    }
    async fn status_history(&self, entity_type: &str, entity_id: Uuid) -> Result<Vec<StatusHistory>, EventError> {
        PgEventRepository::status_history(self, entity_type, entity_id).await
    }
    async fn search_requests(&self, scope: RequestScope, search: &RequestSearch, limit: i64, offset: i64) -> Result<RequestPage, EventError> {
        PgEventRepository::search_requests(self, scope, search, limit, offset).await
    }
    async fn create_request(
        &self,
        i: CreateRequest,
        actor: Option<Uuid>,
        outbox: Outbox<'_, EventRequest>,
    ) -> Result<EventRequest, EventError> {
        PgEventRepository::create_request(&self, i, actor, outbox).await
    }
    async fn get_request(&self, id: Uuid) -> Result<EventRequest, EventError> {
        PgEventRepository::get_request(&self, id).await
    }
    async fn list_requests(
        &self,
        c: RequestScope,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<EventRequest>, EventError> {
        PgEventRepository::list_requests(&self, c, limit, offset).await
    }
    async fn set_request_status(
        &self,
        id: Uuid,
        actor: Uuid,
        i: RequestTransition,
        outbox: Outbox<'_, EventRequest>,
    ) -> Result<EventRequest, EventError> {
        PgEventRepository::set_request_status(&self, id, actor, i, outbox).await
    }
    async fn add_consultation(
        &self,
        id: Uuid,
        actor: Uuid,
        i: CreateConsultation,
    ) -> Result<Consultation, EventError> {
        PgEventRepository::add_consultation(&self, id, actor, i).await
    }
    async fn list_consultations(&self, id: Uuid) -> Result<Vec<Consultation>, EventError> {
        PgEventRepository::list_consultations(&self, id).await
    }
    async fn list_evaluations(&self, id: Uuid) -> Result<Vec<RequestEvaluation>, EventError> {
        PgEventRepository::list_evaluations(&self, id).await
    }
    async fn create_quotation(
        &self,
        id: Uuid,
        actor: Uuid,
        i: CreateQuotation,
    ) -> Result<Quotation, EventError> {
        PgEventRepository::create_quotation(&self, id, actor, i).await
    }
    async fn list_quotations(
        &self,
        id: Uuid,
        customer_view: bool,
    ) -> Result<Vec<Quotation>, EventError> {
        PgEventRepository::list_quotations(&self, id, customer_view).await
    }
    async fn list_checklist(&self, task_id: Uuid, owner: Uuid) -> Result<Vec<ChecklistItem>, EventError> {
        PgEventRepository::list_checklist(&self, task_id, owner).await
    }
    async fn add_checklist_item(&self, task_id: Uuid, owner: Uuid, content: &str) -> Result<ChecklistItem, EventError> {
        PgEventRepository::add_checklist_item(&self, task_id, owner, content).await
    }
    async fn update_checklist_item(&self, id: Uuid, owner: Uuid, content: Option<&str>, done: Option<bool>) -> Result<Option<ChecklistItem>, EventError> {
        PgEventRepository::update_checklist_item(&self, id, owner, content, done).await
    }
    async fn delete_checklist_item(&self, id: Uuid, owner: Uuid) -> Result<bool, EventError> {
        PgEventRepository::delete_checklist_item(&self, id, owner).await
    }
    async fn approve_request(&self, id: Uuid, actor: Uuid, package: Option<PackageAcceptance>, outbox: Outbox<'_, EventRequest>) -> Result<EventRequest, EventError> {
        PgEventRepository::approve_request(&self, id, actor, package, outbox).await
    }
    async fn save_package_snapshot(&self, request_id: Uuid, package: &EventPackage) -> Result<(), EventError> {
        PgEventRepository::save_package_snapshot(&self, request_id, package).await
    }
    async fn package_snapshot(&self, request_id: Uuid) -> Result<Option<EventPackage>, EventError> {
        PgEventRepository::package_snapshot(&self, request_id).await
    }
    async fn checklist_task(&self, id: Uuid, owner: Uuid) -> Result<Option<Uuid>, EventError> {
        PgEventRepository::checklist_task(&self, id, owner).await
    }
    async fn send_quotation(&self, id: Uuid, actor: Uuid, outbox: Outbox<'_, Quotation>) -> Result<Quotation, EventError> {
        PgEventRepository::send_quotation(&self, id, actor, outbox).await
    }
    async fn respond_quotation(
        &self,
        id: Uuid,
        actor: Uuid,
        i: QuotationResponseInput,
        outbox: Outbox<'_, QuotationResponse>,
    ) -> Result<QuotationResponse, EventError> {
        PgEventRepository::respond_quotation(&self, id, actor, i, outbox).await
    }
    async fn create_event(
        &self,
        request_id: Uuid,
        quotation_id: Uuid,
        actor: Uuid,
        i: CreateEvent,
        outbox: Outbox<'_, Event>,
    ) -> Result<Event, EventError> {
        PgEventRepository::create_event(&self, request_id, quotation_id, actor, i, outbox).await
    }
    async fn get_event(&self, id: Uuid) -> Result<Event, EventError> {
        PgEventRepository::get_event(&self, id).await
    }
    async fn update_event(
        &self,
        id: Uuid,
        actor: Uuid,
        i: UpdateEvent,
    ) -> Result<Event, EventError> {
        PgEventRepository::update_event(&self, id, actor, i).await
    }
    async fn list_events(
        &self,
        c: Option<Uuid>,
        m: Option<Uuid>,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<Event>, EventError> {
        PgEventRepository::list_events(&self, c, m, limit, offset).await
    }
    async fn transition_event(
        &self,
        id: Uuid,
        actor: Uuid,
        i: EventTransition,
        outbox: Outbox<'_, Event>,
    ) -> Result<Event, EventError> {
        PgEventRepository::transition_event(&self, id, actor, i, outbox).await
    }
    async fn add_member(&self, id: Uuid, actor: Uuid, i: AddMember) -> Result<(), EventError> {
        PgEventRepository::add_member(&self, id, actor, i).await
    }
    async fn create_task(
        &self,
        id: Uuid,
        actor: Uuid,
        i: CreateTask,
    ) -> Result<EventTask, EventError> {
        PgEventRepository::create_task(&self, id, actor, i).await
    }
    async fn assign_task(&self, id: Uuid, actor: Uuid, i: AssignTask, outbox: Outbox<'_, ()>) -> Result<(), EventError> {
        PgEventRepository::assign_task(&self, id, actor, i, outbox).await
    }
    async fn busy_tasks(&self, users: &[Uuid], exclude_event: Uuid, from: chrono::DateTime<chrono::Utc>, to: chrono::DateTime<chrono::Utc>) -> Result<Vec<BusyTask>, EventError> {
        PgEventRepository::busy_tasks(self, users, exclude_event, from, to).await
    }
    async fn my_tasks(&self, user: Uuid) -> Result<Vec<TaskDetail>, EventError> {
        PgEventRepository::my_tasks(self, user).await
    }
    async fn task_detail(&self, task_id: Uuid) -> Result<Option<TaskDetail>, EventError> {
        PgEventRepository::task_detail(self, task_id).await
    }
    async fn task_updates(&self, task_id: Uuid) -> Result<Vec<TaskUpdate>, EventError> {
        PgEventRepository::task_updates(self, task_id).await
    }
    async fn start_task(&self, task_id: Uuid, actor: Uuid, note: Option<String>, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError> {
        PgEventRepository::start_task(self, task_id, actor, note, outbox).await
    }
    async fn progress_task(&self, task_id: Uuid, actor: Uuid, progress: i16, note: String, interim_result: Option<String>) -> Result<EventTask, EventError> {
        PgEventRepository::progress_task(self, task_id, actor, progress, note, interim_result).await
    }
    async fn report_task_issue(&self, task_id: Uuid, actor: Uuid, title: String, description: Option<String>, outbox: Outbox<'_, EventIssue>) -> Result<EventIssue, EventError> {
        PgEventRepository::report_task_issue(self, task_id, actor, title, description, outbox).await
    }
    async fn create_task_report(&self, task_id: Uuid, actor: Uuid, result: Option<String>) -> Result<TaskReport, EventError> {
        PgEventRepository::create_task_report(self, task_id, actor, result).await
    }
    async fn task_report_author(&self, task_id: Uuid, report_id: Uuid) -> Result<Option<Uuid>, EventError> {
        PgEventRepository::task_report_author(self, task_id, report_id).await
    }
    async fn submit_task(&self, task_id: Uuid, actor: Uuid, report_id: Uuid, result: String, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError> {
        PgEventRepository::submit_task(self, task_id, actor, report_id, result, outbox).await
    }
    async fn latest_task_report(&self, task_id: Uuid) -> Result<Option<Uuid>, EventError> {
        PgEventRepository::latest_task_report(self, task_id).await
    }
    async fn review_task(&self, task_id: Uuid, actor: Uuid, approve: bool, note: Option<String>, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError> {
        PgEventRepository::review_task(self, task_id, actor, approve, note, outbox).await
    }
    async fn remind_task(&self, task_id: Uuid, actor: Uuid, note: Option<String>, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError> {
        PgEventRepository::remind_task(self, task_id, actor, note, outbox).await
    }
    async fn change_task_due(&self, task_id: Uuid, actor: Uuid, due: chrono::DateTime<chrono::Utc>, reason: String, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError> {
        PgEventRepository::change_task_due(self, task_id, actor, due, reason, outbox).await
    }
    async fn reassign_task(&self, task_id: Uuid, actor: Uuid, from: Uuid, to: Uuid, reason: String, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError> {
        PgEventRepository::reassign_task(self, task_id, actor, from, to, reason, outbox).await
    }
    async fn overdue_unnotified(&self, limit: i64) -> Result<Vec<OverdueTask>, EventError> {
        PgEventRepository::overdue_unnotified(self, limit).await
    }
    async fn mark_overdue_notified(&self, task: &OverdueTask, outbox: Outbox<'_, OverdueTask>) -> Result<bool, EventError> {
        PgEventRepository::mark_overdue_notified(self, task, outbox).await
    }
    async fn list_tasks(
        &self,
        id: Uuid,
        actor: Uuid,
        can_view_all: bool,
    ) -> Result<Vec<EventTask>, EventError> {
        PgEventRepository::list_tasks(&self, id, actor, can_view_all).await
    }
    async fn record_cost(
        &self,
        id: Uuid,
        actor: Uuid,
        i: RecordCost,
    ) -> Result<EventCost, EventError> {
        PgEventRepository::record_cost(&self, id, actor, i).await
    }
    async fn list_costs(&self, id: Uuid) -> Result<Vec<EventCost>, EventError> {
        PgEventRepository::list_costs(&self, id).await
    }
    async fn get_event_summary(&self, id: Uuid) -> Result<EventSummary, EventError> {
        PgEventRepository::get_event_summary(&self, id).await
    }
    async fn create_event_review(
        &self,
        id: Uuid,
        customer: Uuid,
        input: CreateEventReview,
    ) -> Result<EventReview, EventError> {
        PgEventRepository::create_event_review(&self, id, customer, input).await
    }
    async fn get_event_review(&self, id: Uuid) -> Result<Option<EventReview>, EventError> {
        PgEventRepository::get_event_review(&self, id).await
    }
    async fn can_view_event(&self, id: Uuid, u: Uuid) -> Result<bool, EventError> {
        PgEventRepository::can_view_event(&self, id, u).await
    }
    async fn can_view_request(&self, id: Uuid, u: Uuid) -> Result<bool, EventError> {
        PgEventRepository::can_view_request(&self, id, u).await
    }
    async fn is_task_assignee(&self, id: Uuid, u: Uuid) -> Result<bool, EventError> {
        PgEventRepository::is_task_assignee(&self, id, u).await
    }
    async fn event_manager(&self, id: Uuid) -> Result<Uuid, EventError> {
        PgEventRepository::event_manager(&self, id).await
    }
    async fn task_event(&self, id: Uuid) -> Result<Uuid, EventError> {
        PgEventRepository::task_event(&self, id).await
    }
    async fn request_manager(&self, id: Uuid) -> Result<Option<Uuid>, EventError> {
        PgEventRepository::request_manager(&self, id).await
    }
    async fn quotation_request(&self, id: Uuid) -> Result<Uuid, EventError> {
        PgEventRepository::quotation_request(&self, id).await
    }
    async fn quotation_status(&self, id: Uuid) -> Result<QuotationStatus, EventError> {
        PgEventRepository::quotation_status(&self, id).await
    }
    async fn file_target(&self, entity: FileEntity, id: Uuid, u: Uuid) -> Result<Option<FileTarget>, EventError> {
        PgEventRepository::file_target(&self, entity, id, u).await
    }
    async fn quotations_for(&self, ids: &[Uuid], customer_view: bool) -> Result<Vec<Quotation>, EventError> {
        PgEventRepository::quotations_for(&self, ids, customer_view).await
    }
    async fn consultations_for(&self, ids: &[Uuid]) -> Result<Vec<Consultation>, EventError> {
        PgEventRepository::consultations_for(&self, ids).await
    }
    async fn evaluations_for(&self, ids: &[Uuid]) -> Result<Vec<RequestEvaluation>, EventError> {
        PgEventRepository::evaluations_for(&self, ids).await
    }
    async fn tasks_for(&self, ids: &[Uuid], actor: Uuid, can_view_all: bool) -> Result<Vec<EventTask>, EventError> {
        PgEventRepository::tasks_for(&self, ids, actor, can_view_all).await
    }
    async fn costs_for(&self, ids: &[Uuid]) -> Result<Vec<EventCost>, EventError> {
        PgEventRepository::costs_for(&self, ids).await
    }
}
