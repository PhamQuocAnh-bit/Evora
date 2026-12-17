use super::*;

pub(super) fn db_error(error: sqlx::Error) -> EventError {
    if let sqlx::Error::RowNotFound = error {
        return EventError::NotFound;
    }
    if let sqlx::Error::Database(ref e) = error {
        if e.code().as_deref() == Some("23505") {
            return EventError::Conflict;
        }
        if e.code().as_deref() == Some("23503") {
            return EventError::NotFound;
        }
        if e.code().as_deref() == Some("23514") || e.code().as_deref() == Some("22003") {
            return EventError::Validation("Dữ liệu không thỏa ràng buộc của hệ thống".into());
        }
    }
    tracing::error!(?error, "event repository operation failed");
    EventError::Internal
}
pub(super) fn req_status(s: &str) -> RequestStatus {
    match s {
        "received" => RequestStatus::Received,
        "consulting" => RequestStatus::Consulting,
        "qualified" => RequestStatus::Qualified,
        "assigned_to_manager" => RequestStatus::AssignedToManager,
        "evaluating" => RequestStatus::Evaluating,
        "awaiting_customer_update" => RequestStatus::AwaitingCustomerUpdate,
        "awaiting_quotation" => RequestStatus::AwaitingQuotation,
        "quotation_rejected" => RequestStatus::QuotationRejected,
        "quoted" => RequestStatus::Quoted,
        "awaiting_customer" => RequestStatus::AwaitingCustomer,
        "accepted" => RequestStatus::Accepted,
        "approved" => RequestStatus::Approved,
        "event_created" => RequestStatus::EventCreated,
        "revision_requested" => RequestStatus::RevisionRequested,
        "rejected" => RequestStatus::Rejected,
        "closed" => RequestStatus::Closed,
        _ => RequestStatus::New,
    }
}
pub(super) fn quote_status(s: &str) -> QuotationStatus {
    match s {
        "sent" => QuotationStatus::Sent,
        "accepted" => QuotationStatus::Accepted,
        "revision_requested" => QuotationStatus::RevisionRequested,
        "rejected" => QuotationStatus::Rejected,
        "expired" => QuotationStatus::Expired,
        _ => QuotationStatus::Draft,
    }
}
pub(super) fn event_status(s: &str) -> EventStatus {
    match s {
        "planning" => EventStatus::Planning,
        "assigned" => EventStatus::Assigned,
        "in_progress" => EventStatus::InProgress,
        "paused" => EventStatus::Paused,
        "completed" => EventStatus::Completed,
        "cancelled" => EventStatus::Cancelled,
        _ => EventStatus::New,
    }
}
pub(super) fn task_status(s: &str) -> TaskStatus {
    match s {
        "assigned" => TaskStatus::Assigned,
        "in_progress" => TaskStatus::InProgress,
        "pending_review" => TaskStatus::PendingReview,
        "issue" => TaskStatus::Issue,
        "done" => TaskStatus::Done,
        _ => TaskStatus::Todo,
    }
}
pub(super) fn request_row(r: PgRow) -> EventRequest {
    EventRequest {
        id: r.get("id"),
        customer_id: r.get("customer_id"),
        requester_user_id: r.get("requester_user_id"),
        received_by: r.get("received_by"),
        assigned_manager_id: r.get("assigned_manager_id"),
        requester_name: r.get("requester_name"),
        requester_email: r.get("requester_email"),
        requester_phone: r.get("requester_phone"),
        event_type: r.get("event_type"),
        expected_start_time: r.get("expected_start_time"),
        expected_location: r.get("expected_location"),
        guest_count: r.get("guest_count"),
        expected_budget: r.get("expected_budget"),
        special_requirements: r.get("special_requirements"),
        source: r.get("source"),
        status: req_status(&r.get::<String, _>("status")),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
        priority: r.get("priority"),
        customer_company: r.get("customer_company"),
        customer_address: r.get("customer_address"),
        customer_id_number: r.try_get("customer_id_number").unwrap_or_default(),
        customer_birth_date: r.try_get("customer_birth_date").unwrap_or_default(),
        customer_gender: r.try_get("customer_gender").unwrap_or_default(),
        customer_occupation: r.try_get("customer_occupation").unwrap_or_default(),
        event_name: r.try_get("event_name").unwrap_or_default(),
        expected_duration_hours: r.try_get("expected_duration_hours").unwrap_or_default(),
        package_id: r.try_get("package_id").unwrap_or_default(),
        request_scope: r.try_get("request_scope").unwrap_or_default(),
        support_areas: r.try_get::<Vec<String>, _>("support_areas").unwrap_or_default(),
        area_details: r.try_get::<sqlx::types::Json<std::collections::BTreeMap<String, Vec<String>>>, _>("area_details").map(|j| j.0).unwrap_or_default(),
        objective: r.get("objective"),
        concept: r.get("concept"),
        organization_format: r.get("organization_format"),
        audience: r.get("audience"),
        program_outline: r.get("program_outline"),
        service_groups: r.get("service_groups"),
        setup_requirements: r.get("setup_requirements"),
        constraints_note: r.get("constraints_note"),
        status_reason: r.get("status_reason"),
        closed_by: r.get("closed_by"),
    }
}
pub(super) fn event_row(r: PgRow) -> Event {
    Event {
        id: r.get("id"),
        customer_id: r.get("customer_id"),
        customer_user_id: r.get("customer_user_id"),
        event_request_id: r.get("event_request_id"),
        quotation_id: r.get("quotation_id"),
        event_manager_id: r.get("event_manager_id"),
        event_code: r.get("event_code"),
        name: r.get("name"),
        event_type: r.get("event_type"),
        start_time: r.get("start_time"),
        end_time: r.get("end_time"),
        location: r.get("location"),
        guest_count: r.get("guest_count"),
        budget: r.get("budget"),
        status: event_status(&r.get::<String, _>("status")),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
        status_reason: r.get("status_reason"),
        closed_by: r.get("closed_by"),
        staffing_completed_at: r.try_get("staffing_completed_at").unwrap_or_default(),
        staffing_completed_by: r.try_get("staffing_completed_by").unwrap_or_default(),
        member_ids: r.try_get("member_ids").unwrap_or_default(),
    }
}
pub(super) fn task_row(r: PgRow) -> EventTask {
    let status = task_status(&r.get::<String, _>("status"));
    let due: Option<chrono::DateTime<chrono::Utc>> = r.get("due_date");
    let now = chrono::Utc::now();
    EventTask {
        is_overdue: task_is_overdue(due, &status, now),
        display_status: task_display_status(due, &status, now).to_owned(),
        id: r.get("id"),
        event_id: r.get("event_id"),
        title: r.get("title"),
        description: r.get("description"),
        phase: r.get("phase"),
        priority: r.get("priority"),
        due_date: r.get("due_date"),
        progress_percent: r.get("progress_percent"),
        status,
        is_customer_visible: r.get("is_customer_visible"),
        customer_output: r.try_get("customer_output").unwrap_or_default(),
        // Chỉ có khi truy vấn kèm danh sách người thực hiện (list_tasks)
        assignee_ids: r.try_get::<Vec<Uuid>, _>("assignee_ids").unwrap_or_default(),
        created_by: r.get("created_by"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
        phase_id: r.try_get("phase_id").unwrap_or_default(),
        phase_name: r.try_get("phase_name").unwrap_or_default(),
        phase_order: r.try_get("phase_order").unwrap_or_default(),
        comment_count: r.try_get::<Option<i64>, _>("comment_count").ok().flatten().unwrap_or_default(),
        checklist_total: r.try_get::<Option<i64>, _>("checklist_total").ok().flatten().unwrap_or_default(),
        checklist_done: r.try_get::<Option<i64>, _>("checklist_done").ok().flatten().unwrap_or_default(),
        planned_start_at: r.try_get("planned_start_at").unwrap_or_default(),
        planned_resources: r.try_get::<sqlx::types::Json<Vec<PlannedResource>>, _>("planned_resources").map(|json| json.0).unwrap_or_default(),
        estimated_hours: r.try_get("estimated_hours").unwrap_or_default(),
        deliverable: r.try_get("deliverable").unwrap_or_default(),
        plan_note: r.try_get("plan_note").unwrap_or_default(),
        predecessor_ids: r.try_get::<Vec<Uuid>, _>("predecessor_ids").unwrap_or_default(),
        // Chỉ có khi truy vấn kèm người phụ trách chính (list_tasks / kế hoạch)
        lead_id: r.try_get::<Option<Uuid>, _>("lead_id").unwrap_or_default(),
        quotation_item_id: r.try_get("quotation_item_id").unwrap_or_default(),
        requires_evidence: r.try_get("requires_evidence").unwrap_or(true),
    }
}
pub(super) fn consultation_row(r: PgRow) -> Consultation {
    let status: Option<String> = r.get("status_after");
    Consultation {
        id: r.get("id"),
        event_request_id: r.get("event_request_id"),
        staff_id: r.get("staff_id"),
        content: r.get("content"),
        contacted_at: r.get("contacted_at"),
        channel: r.get("channel"),
        result: r.get("result"),
        customer_feedback: r.get("customer_feedback"),
        next_action: r.get("next_action"),
        next_follow_up_at: r.get("next_follow_up_at"),
        status_after: status.as_deref().map(req_status),
        created_at: r.get("created_at"),
    }
}
pub(super) fn evaluation_row(r: PgRow) -> RequestEvaluation {
    RequestEvaluation {
        id: r.get("id"),
        event_request_id: r.get("event_request_id"),
        evaluated_by: r.get("evaluated_by"),
        feasibility: r.get("feasibility"),
        scope_note: r.get("scope_note"),
        resource_note: r.get("resource_note"),
        risk_note: r.get("risk_note"),
        estimated_cost: r.get("estimated_cost"),
        conclusion: r.get("conclusion"),
        created_at: r.get("created_at"),
        priority: r.get("priority"),
        result: r.get("result"),
        conditions: r.get("conditions"),
        notes: r.get("notes"),
        customer_requests: r.get("customer_requests"),
        is_draft: r.get("is_draft"),
        updated_at: r.get("updated_at"),
    }
}
pub(super) fn quotation_item_row(r: PgRow) -> QuotationItem {
    QuotationItem {
        id: r.get("id"),
        quotation_id: r.get("quotation_id"),
        item_name: r.get("item_name"),
        description: r.get("description"),
        quantity: r.get("quantity"),
        unit_price: r.get("unit_price"),
        total_price: r.get("total_price"),
        note: r.get("note"),
        unit: r.get("unit"),
        category: r.try_get("category").unwrap_or_default(),
        days: r.try_get("days").unwrap_or(1),
        unit_cost: r.try_get("unit_cost").ok(),
        details: r.try_get::<sqlx::types::Json<Vec<ItemDetail>>, _>("details").map(|json| json.0).unwrap_or_default(),
    }
}
pub(super) const REQUEST_SELECT: &str = "SELECT * FROM event_requests";
pub(super) const EVENT_SELECT: &str = "SELECT * FROM events";
