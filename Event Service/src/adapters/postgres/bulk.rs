//! T-705: đọc gom dữ liệu kèm theo nhiều hồ sơ / sự kiện trong một lượt (thay N+1 lời gọi của Front-end).
//! Mỗi loại dữ liệu đúng 1 truy vấn `= ANY($1)`; quyền đã lọc ở tầng ứng dụng (danh sách id đầu vào).

use std::collections::HashMap;

use super::*;
use super::quotations::{quotation_row, revision_row};

impl PgEventRepository {
    pub(super) async fn quotations_for(&self, request_ids: &[Uuid], customer_view: bool) -> Result<Vec<Quotation>, EventError> {
        if request_ids.is_empty() {
            return Ok(Vec::new());
        }
        let rows = sqlx::query("SELECT * FROM quotations WHERE event_request_id = ANY($1) AND ($2 = false OR status <> 'draft') ORDER BY event_request_id, version DESC")
            .bind(request_ids)
            .bind(customer_view)
            .fetch_all(&self.pool)
            .await
            .map_err(db_error)?;
        let ids: Vec<Uuid> = rows.iter().map(|r| r.get("id")).collect();
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        let mut items: HashMap<Uuid, Vec<QuotationItem>> = HashMap::new();
        for r in sqlx::query("SELECT * FROM quotation_items WHERE quotation_id = ANY($1) ORDER BY quotation_id, line_no, id").bind(&ids).fetch_all(&self.pool).await.map_err(db_error)? {
            items.entry(r.get("quotation_id")).or_default().push(quotation_item_row(r));
        }
        let mut revisions: HashMap<Uuid, Vec<RevisionRequest>> = HashMap::new();
        for r in sqlx::query("SELECT * FROM quotation_revision_items WHERE quotation_id = ANY($1) ORDER BY quotation_id, created_at, id").bind(&ids).fetch_all(&self.pool).await.map_err(db_error)? {
            revisions.entry(r.get("quotation_id")).or_default().push(revision_row(&r));
        }
        // Lời nhắn phản hồi gần nhất của mỗi báo giá
        let mut messages: HashMap<Uuid, Option<String>> = HashMap::new();
        for r in sqlx::query("SELECT DISTINCT ON (quotation_id) quotation_id, message FROM quotation_responses WHERE quotation_id = ANY($1) ORDER BY quotation_id, created_at DESC").bind(&ids).fetch_all(&self.pool).await.map_err(db_error)? {
            messages.insert(r.get("quotation_id"), r.get("message"));
        }
        Ok(rows
            .iter()
            .map(|row| {
                let id: Uuid = row.get("id");
                quotation_row(row, items.remove(&id).unwrap_or_default(), revisions.remove(&id).unwrap_or_default(), messages.remove(&id).flatten())
            })
            .collect())
    }

    pub(super) async fn consultations_for(&self, request_ids: &[Uuid]) -> Result<Vec<Consultation>, EventError> {
        let rows = sqlx::query("SELECT * FROM consultation_logs WHERE event_request_id = ANY($1) ORDER BY created_at DESC")
            .bind(request_ids)
            .fetch_all(&self.pool)
            .await
            .map_err(db_error)?;
        Ok(rows.into_iter().map(consultation_row).collect())
    }

    pub(super) async fn evaluations_for(&self, request_ids: &[Uuid]) -> Result<Vec<RequestEvaluation>, EventError> {
        let rows = sqlx::query("SELECT * FROM request_evaluations WHERE event_request_id = ANY($1) AND NOT is_draft ORDER BY created_at DESC")
            .bind(request_ids)
            .fetch_all(&self.pool)
            .await
            .map_err(db_error)?;
        Ok(rows.into_iter().map(evaluation_row).collect())
    }

    /// Cùng luật hiển thị với `list_tasks` từng sự kiện (khách chỉ thấy việc được chia sẻ)
    pub(super) async fn tasks_for(&self, event_ids: &[Uuid], actor: Uuid, can_view_all: bool) -> Result<Vec<EventTask>, EventError> {
        let rows = sqlx::query("SELECT t.*, (SELECT p.name FROM event_plan_phases p WHERE p.id=t.phase_id) AS phase_name, (SELECT p.sort_order FROM event_plan_phases p WHERE p.id=t.phase_id) AS phase_order, (SELECT count(*) FROM task_checklist_items c WHERE c.task_id=t.id AND EXISTS(SELECT 1 FROM task_assignees ca WHERE ca.task_id=c.task_id AND ca.user_id=c.owner_id)) AS checklist_total, (SELECT count(*) FROM task_comments tc WHERE tc.task_id=t.id) AS comment_count, (SELECT count(*) FROM task_checklist_items c WHERE c.task_id=t.id AND c.is_done AND EXISTS(SELECT 1 FROM task_assignees ca WHERE ca.task_id=c.task_id AND ca.user_id=c.owner_id)) AS checklist_done, ARRAY(SELECT ta.user_id FROM task_assignees ta WHERE ta.task_id=t.id ORDER BY ta.user_id) AS assignee_ids, (SELECT ta.user_id FROM task_assignees ta WHERE ta.task_id=t.id AND ta.assignee_role='lead' LIMIT 1) AS lead_id FROM event_tasks t WHERE t.event_id = ANY($1) AND ($3 OR t.is_customer_visible=true OR EXISTS(SELECT 1 FROM task_assignees ta WHERE ta.task_id=t.id AND ta.user_id=$2) OR EXISTS(SELECT 1 FROM event_members em WHERE em.event_id=t.event_id AND em.user_id=$2) OR EXISTS(SELECT 1 FROM events e WHERE e.id=t.event_id AND e.event_manager_id=$2)) ORDER BY t.event_id, t.due_date NULLS LAST, t.created_at, t.id")
            .bind(event_ids)
            .bind(actor)
            .bind(can_view_all)
            .fetch_all(&self.pool)
            .await
            .map_err(db_error)?;
        Ok(rows.into_iter().map(task_row).collect())
    }

    pub(super) async fn costs_for(&self, event_ids: &[Uuid]) -> Result<Vec<EventCost>, EventError> {
        let rows = sqlx::query("SELECT * FROM event_costs WHERE event_id = ANY($1) ORDER BY event_id, created_at")
            .bind(event_ids)
            .fetch_all(&self.pool)
            .await
            .map_err(db_error)?;
        Ok(rows
            .into_iter()
            .map(|r| super::operations::cost_row(&r))
            .collect())
    }
}
