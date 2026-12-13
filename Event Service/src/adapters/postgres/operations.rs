//! GĐ6: mẫu báo giá, milestone, ngân sách gói công việc, lịch / Gantt
use super::*;
use sqlx::types::Json;

const MILESTONE_SELECT: &str = "SELECT m.*, (SELECT count(*) FROM event_tasks t WHERE t.event_id=m.event_id AND t.status<>'done' AND t.due_date IS NOT NULL AND t.due_date<=m.due_at) AS open_tasks FROM event_milestones m";
/// Hồ sơ còn đang tiếp nhận / tư vấn / báo giá (chưa thành sự kiện, chưa đóng)
const OPEN_REQUEST_STATUSES: &str = "('new','received','consulting','qualified','assigned_to_manager','evaluating','awaiting_customer_update','awaiting_quotation','quoted','awaiting_customer','accepted','approved','revision_requested')";

fn template_item_row(r: &PgRow) -> TemplateItem {
    TemplateItem {
        id: r.get("id"),
        line_no: r.get("line_no"),
        category: r.get("category"),
        item_name: r.get("item_name"),
        description: r.get("description"),
        unit: r.get("unit"),
        quantity_mode: r.get("quantity_mode"),
        quantity: r.get("quantity"),
        days: r.get("days"),
        unit_price: r.get("unit_price"),
        unit_cost: r.get("unit_cost"),
        details: r.try_get::<Json<Vec<ItemDetail>>, _>("details").map(|j| j.0).unwrap_or_default(),
        note: r.get("note"),
    }
}

fn template_row(r: &PgRow, items: Vec<TemplateItem>) -> EventTemplate {
    EventTemplate {
        code: r.get("code"),
        name: r.get("name"),
        event_type: r.get("event_type"),
        description: r.get("description"),
        base_guests: r.get("base_guests"),
        min_prep_days: r.get("min_prep_days"),
        staff_per_100_guests: r.get("staff_per_100_guests"),
        milestones: r.try_get::<Json<Vec<TemplateMilestone>>, _>("milestones").map(|j| j.0).unwrap_or_default(),
        items,
        plan_phases: r.try_get::<Json<Vec<TemplatePhase>>, _>("plan_phases").map(|j| j.0).unwrap_or_default(),
    }
}

fn milestone_row(r: &PgRow) -> Milestone {
    let status: String = r.get("status");
    let due_at = r.get("due_at");
    Milestone {
        display_status: milestone_display_status(&status, due_at, chrono::Utc::now()).into(),
        id: r.get("id"),
        event_id: r.get("event_id"),
        title: r.get("title"),
        due_at,
        status,
        note: r.get("note"),
        created_by: r.get("created_by"),
        checked_by: r.get("checked_by"),
        checked_at: r.get("checked_at"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
        open_tasks: r.get("open_tasks"),
    }
}

/// Giá trị hợp đồng trước VAT, tổng thanh toán, giá vốn lúc báo giá – của báo giá đã chấp nhận gắn với sự kiện
pub(super) async fn contract_values(conn: &mut sqlx::PgConnection, event_id: Uuid) -> Result<(i64, i64, i64), EventError> {
    let r = sqlx::query("SELECT (COALESCE((SELECT sum(qi.total_price) FROM quotation_items qi WHERE qi.quotation_id=q.id),0) + q.charges_total - q.discount_amount)::bigint AS net, q.total_amount, q.cost_total FROM events e JOIN quotations q ON q.id=e.quotation_id WHERE e.id=$1")
        .bind(event_id).fetch_optional(&mut *conn).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
    Ok((r.get("net"), r.get("total_amount"), r.get("cost_total")))
}

impl PgEventRepository {
    async fn templates_where(&self, filter: &str, value: Option<&str>) -> Result<Vec<EventTemplate>, EventError> {
        let rows = sqlx::query(&format!("SELECT * FROM event_templates WHERE is_active AND {filter} ORDER BY sort_order, code"))
            .bind(value).fetch_all(&self.pool).await.map_err(db_error)?;
        let codes: Vec<String> = rows.iter().map(|r| r.get("code")).collect();
        let items = sqlx::query("SELECT * FROM event_template_items WHERE template_code = ANY($1) ORDER BY template_code, line_no")
            .bind(&codes).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows
            .iter()
            .map(|r| {
                let code: String = r.get("code");
                template_row(r, items.iter().filter(|i| i.get::<String, _>("template_code") == code).map(template_item_row).collect())
            })
            .collect())
    }
    pub(super) async fn list_templates(&self) -> Result<Vec<EventTemplate>, EventError> {
        self.templates_where("($1::text IS NULL OR true)", None).await
    }
    pub(super) async fn get_template(&self, code: &str) -> Result<Option<EventTemplate>, EventError> {
        Ok(self.templates_where("code=$1", Some(code)).await?.into_iter().next())
    }

    // ---------------------------------------------------------- milestone
    pub(super) async fn list_milestones(&self, event_id: Uuid) -> Result<Vec<Milestone>, EventError> {
        let rows = sqlx::query(&format!("{MILESTONE_SELECT} WHERE m.event_id=$1 ORDER BY m.due_at, m.created_at"))
            .bind(event_id).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.iter().map(milestone_row).collect())
    }
    pub(super) async fn create_milestones(&self, event_id: Uuid, actor: Uuid, items: Vec<MilestoneInput>) -> Result<Vec<Milestone>, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        for item in &items {
            sqlx::query("INSERT INTO event_milestones(event_id,title,due_at,note,created_by) VALUES($1,$2,$3,$4,$5)")
                .bind(event_id).bind(&item.title).bind(item.due_at).bind(&item.note).bind(actor)
                .execute(&mut *tx).await.map_err(db_error)?;
        }
        tx.commit().await.map_err(db_error)?;
        self.list_milestones(event_id).await
    }
    pub(super) async fn milestone_event(&self, id: Uuid) -> Result<Uuid, EventError> {
        sqlx::query_scalar("SELECT event_id FROM event_milestones WHERE id=$1").bind(id).fetch_optional(&self.pool).await.map_err(db_error)?.ok_or(EventError::NotFound)
    }
    pub(super) async fn update_milestone(&self, id: Uuid, actor: Uuid, u: MilestoneUpdate) -> Result<Milestone, EventError> {
        sqlx::query("UPDATE event_milestones SET title=COALESCE($2,title), due_at=COALESCE($3,due_at), note=CASE WHEN $4::text IS NULL THEN note ELSE NULLIF($4,'') END, status=COALESCE($5,status), checked_by=CASE WHEN $5::text IS NULL THEN checked_by WHEN $5='pending' THEN NULL ELSE $6 END, checked_at=CASE WHEN $5::text IS NULL THEN checked_at WHEN $5='pending' THEN NULL ELSE now() END, updated_at=now() WHERE id=$1")
            .bind(id).bind(&u.title).bind(u.due_at).bind(&u.note).bind(&u.status).bind(actor)
            .execute(&self.pool).await.map_err(db_error)?;
        let row = sqlx::query(&format!("{MILESTONE_SELECT} WHERE m.id=$1")).bind(id).fetch_optional(&self.pool).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        Ok(milestone_row(&row))
    }
    pub(super) async fn delete_milestone(&self, id: Uuid) -> Result<(), EventError> {
        sqlx::query("DELETE FROM event_milestones WHERE id=$1").bind(id).execute(&self.pool).await.map(|_| ()).map_err(db_error)
    }

    // ---------------------------------------------------------- ngân sách gói công việc
    pub(super) async fn budget_view(&self, event_id: Uuid) -> Result<BudgetView, EventError> {
        let mut conn = self.pool.acquire().await.map_err(db_error)?;
        let (net, total, quoted_cost) = contract_values(&mut conn, event_id).await?;
        let packages: Vec<PackageBudget> = sqlx::query("SELECT t.id, t.title, t.status, t.due_date, t.budget, ARRAY(SELECT a.user_id FROM task_assignees a WHERE a.task_id=t.id ORDER BY a.user_id) AS assignee_ids, COALESCE((SELECT sum(c.amount) FROM event_costs c WHERE c.task_id=t.id AND c.cost_type IN ('actual','extra') AND c.status='approved'),0)::bigint AS actual FROM event_tasks t WHERE t.event_id=$1 ORDER BY t.planned_start_at NULLS LAST, t.due_date NULLS LAST, t.created_at")
            .bind(event_id).fetch_all(&mut *conn).await.map_err(db_error)?
            .iter()
            .map(|r| PackageBudget { task_id: r.get("id"), title: r.get("title"), status: r.get("status"), due_date: r.get("due_date"), assignee_ids: r.get("assignee_ids"), budget: r.get("budget"), actual: r.get("actual") })
            .collect();
        let costs = sqlx::query("SELECT COALESCE(sum(amount),0)::bigint AS total, COALESCE(sum(amount) FILTER (WHERE task_id IS NULL),0)::bigint AS unassigned FROM event_costs WHERE event_id=$1 AND cost_type IN ('actual','extra') AND status='approved'")
            .bind(event_id).fetch_one(&mut *conn).await.map_err(db_error)?;
        let actual_total: i64 = costs.get("total");
        let package_budget_total: i64 = packages.iter().filter_map(|p| p.budget).sum();
        Ok(BudgetView {
            event_id,
            contract_net: net,
            contract_total: total,
            quoted_cost,
            package_budget_total,
            actual_total,
            unassigned_actual: costs.get("unassigned"),
            planned: finance_check(net, package_budget_total),
            actual: finance_check(net, actual_total),
            packages,
        })
    }
    pub(super) async fn set_budgets(&self, event_id: Uuid, items: &[BudgetLine]) -> Result<(), EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        // Khóa sự kiện: hai người sửa dự toán cùng lúc không vượt trần
        sqlx::query("SELECT id FROM events WHERE id=$1 FOR UPDATE").bind(event_id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        for line in items {
            let updated = sqlx::query("UPDATE event_tasks SET budget=$2, updated_at=now() WHERE id=$1 AND event_id=$3")
                .bind(line.task_id).bind(line.budget).bind(event_id).execute(&mut *tx).await.map_err(db_error)?;
            if updated.rows_affected() == 0 {
                return Err(EventError::Validation("Công việc không thuộc sự kiện này".into()));
            }
        }
        let total: i64 = sqlx::query_scalar("SELECT COALESCE(sum(budget),0)::bigint FROM event_tasks WHERE event_id=$1").bind(event_id).fetch_one(&mut *tx).await.map_err(db_error)?;
        let (net, _, _) = contract_values(&mut tx, event_id).await?;
        if let Some(error) = budget_total_error(total, net) {
            return Err(EventError::Validation(error));
        }
        tx.commit().await.map_err(db_error)
    }
    pub(super) async fn task_costs(&self, task_id: Uuid) -> Result<(Option<i64>, Vec<EventCost>), EventError> {
        let budget: Option<i64> = sqlx::query_scalar("SELECT budget FROM event_tasks WHERE id=$1").bind(task_id).fetch_optional(&self.pool).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        let rows = sqlx::query("SELECT * FROM event_costs WHERE task_id=$1 ORDER BY created_at DESC").bind(task_id).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok((budget, rows.iter().map(cost_row).collect()))
    }

    // ---------------------------------------------------------- lịch / Gantt
    pub(super) async fn schedule(&self, from: chrono::DateTime<chrono::Utc>, to: chrono::DateTime<chrono::Utc>, owner: Option<Uuid>) -> Result<ScheduleView, EventError> {
        let events = sqlx::query("SELECT e.id, e.event_code, e.name, e.event_type, e.status, e.start_time, e.end_time, e.location, e.guest_count, e.event_manager_id, e.created_at,
                (SELECT count(*) FROM event_tasks t WHERE t.event_id=e.id) AS task_total,
                (SELECT count(*) FROM event_tasks t WHERE t.event_id=e.id AND t.status='done') AS task_done,
                COALESCE((SELECT round(avg(t.progress_percent))::bigint FROM event_tasks t WHERE t.event_id=e.id),0) AS progress,
                COALESCE((SELECT json_agg(json_build_object('name',p.name,'planned_start_at',p.planned_start_at,'planned_end_at',p.planned_end_at) ORDER BY p.sort_order) FROM event_plan_phases p WHERE p.event_id=e.id),'[]'::json) AS phases,
                COALESCE((SELECT json_agg(json_build_object('title',m.title,'due_at',m.due_at,'status',m.status) ORDER BY m.due_at) FROM event_milestones m WHERE m.event_id=e.id),'[]'::json) AS milestones
            FROM events e
            WHERE e.status<>'cancelled' AND ($3::uuid IS NULL OR e.event_manager_id=$3)
              AND COALESCE(e.end_time, e.start_time, e.created_at) >= $1 AND LEAST(e.created_at, COALESCE(e.start_time, e.created_at)) <= $2
            ORDER BY e.start_time NULLS LAST, e.created_at")
            .bind(from).bind(to).bind(owner).fetch_all(&self.pool).await.map_err(db_error)?
            .iter()
            .map(|r| ScheduleEvent {
                id: r.get("id"),
                event_code: r.get("event_code"),
                name: r.get("name"),
                event_type: r.get("event_type"),
                status: r.get("status"),
                start_time: r.get("start_time"),
                end_time: r.get("end_time"),
                location: r.get("location"),
                guest_count: r.get("guest_count"),
                event_manager_id: r.get("event_manager_id"),
                created_at: r.get("created_at"),
                task_total: r.get("task_total"),
                task_done: r.get("task_done"),
                progress: r.get("progress"),
                phases: r.try_get::<Json<Vec<SchedulePhase>>, _>("phases").map(|j| j.0).unwrap_or_default(),
                milestones: r.try_get::<Json<Vec<ScheduleMilestone>>, _>("milestones").map(|j| j.0).unwrap_or_default(),
            })
            .collect();
        let requests = sqlx::query(&format!("SELECT id, event_type, requester_name, expected_start_time, guest_count, status, assigned_manager_id FROM event_requests WHERE status IN {OPEN_REQUEST_STATUSES} AND expected_start_time BETWEEN $1 AND $2 AND ($3::uuid IS NULL OR assigned_manager_id=$3) ORDER BY expected_start_time"))
            .bind(from).bind(to).bind(owner).fetch_all(&self.pool).await.map_err(db_error)?
            .iter()
            .map(|r| ScheduleRequest { id: r.get("id"), event_type: r.get("event_type"), requester_name: r.get("requester_name"), expected_start_time: r.get("expected_start_time"), guest_count: r.get("guest_count"), status: r.get("status"), assigned_manager_id: r.get("assigned_manager_id") })
            .collect();
        Ok(ScheduleView { from, to, events, requests })
    }
}

pub(super) fn cost_row(r: &PgRow) -> EventCost {
    EventCost {
        id: r.get("id"),
        event_id: r.get("event_id"),
        recorded_by: r.get("recorded_by"),
        cost_name: r.get("cost_name"),
        cost_type: r.get("cost_type"),
        amount: r.get("amount"),
        note: r.get("note"),
        created_at: r.get("created_at"),
        task_id: r.try_get("task_id").unwrap_or_default(),
        cost_estimate_item_id: r.try_get("cost_estimate_item_id").unwrap_or_default(),
        paid_at: r.try_get("paid_at").unwrap_or_default(),
        payment_method: r.try_get("payment_method").unwrap_or_default(),
        payee: r.try_get("payee").unwrap_or_default(),
        evidence_report_id: r.try_get("evidence_report_id").unwrap_or_default(),
        evidence_file_id: r.try_get("evidence_file_id").unwrap_or_default(),
        status: r.try_get("status").unwrap_or_else(|_| "approved".into()),
        reviewed_by: r.try_get("reviewed_by").unwrap_or_default(),
        reviewed_at: r.try_get("reviewed_at").unwrap_or_default(),
        reject_reason: r.try_get("reject_reason").unwrap_or_default(),
    }
}
