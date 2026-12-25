use super::*;

impl PgEventRepository {
    pub(super) async fn create_task(
        &self,
        id: Uuid,
        actor: Uuid,
        i: CreateTask,
    ) -> Result<EventTask, EventError> {
        let r=sqlx::query("INSERT INTO event_tasks(event_id,title,description,phase,priority,due_date,is_customer_visible,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *").bind(id).bind(i.title).bind(i.description).bind(i.phase).bind(i.priority).bind(i.due_date).bind(i.is_customer_visible.unwrap_or(false)).bind(actor).fetch_one(&self.pool).await.map_err(db_error)?;
        Ok(task_row(r))
    }

    pub(super) async fn assign_task(
        &self,
        id: Uuid,
        actor: Uuid,
        i: AssignTask,
        outbox: Outbox<'_, ()>,
    ) -> Result<(), EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let event: Uuid =
            sqlx::query_scalar("SELECT event_id FROM event_tasks WHERE id=$1 FOR UPDATE")
                .bind(id)
                .fetch_one(&mut *tx)
                .await
                .map_err(db_error)?;
        sqlx::query("INSERT INTO event_members(event_id,user_id,role_in_event,added_by) VALUES($1,$2,'event_staff',$3) ON CONFLICT(event_id,user_id) DO NOTHING").bind(event).bind(i.user_id).bind(actor).execute(&mut *tx).await.map_err(db_error)?;
        sqlx::query("INSERT INTO task_assignees(task_id,user_id,assigned_by,note,assignee_role) VALUES($1,$2,$3,$4,CASE WHEN EXISTS(SELECT 1 FROM task_assignees x WHERE x.task_id=$1 AND x.assignee_role='lead' AND x.user_id<>$2) THEN 'support' ELSE 'lead' END) ON CONFLICT(task_id,user_id) DO UPDATE SET assigned_by=EXCLUDED.assigned_by,note=EXCLUDED.note,assigned_at=now()").bind(id).bind(i.user_id).bind(actor).bind(i.note.clone()).execute(&mut *tx).await.map_err(db_error)?;
        let old_status: String = sqlx::query_scalar("SELECT status FROM event_tasks WHERE id=$1")
            .bind(id)
            .fetch_one(&mut *tx)
            .await
            .map_err(db_error)?;
        sqlx::query("UPDATE event_tasks SET status='assigned',updated_at=now() WHERE id=$1 AND status='todo'").bind(id).execute(&mut *tx).await.map_err(db_error)?;
        sqlx::query("INSERT INTO status_histories(entity_type,entity_id,old_status,new_status,actor_id,note) VALUES('task',$1,$2,'assigned',$3,$4)").bind(id).bind(old_status).bind(actor).bind(i.note).execute(&mut *tx).await.map_err(db_error)?;
        write_outbox(&mut tx, &outbox(&())).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(())
    }

    pub(super) async fn list_tasks(
        &self,
        id: Uuid,
        actor: Uuid,
        can_view_all: bool,
    ) -> Result<Vec<EventTask>, EventError> {
        let rows=sqlx::query("SELECT t.*, (SELECT p.name FROM event_plan_phases p WHERE p.id=t.phase_id) AS phase_name, (SELECT p.sort_order FROM event_plan_phases p WHERE p.id=t.phase_id) AS phase_order, (SELECT count(*) FROM task_checklist_items c WHERE c.task_id=t.id AND EXISTS(SELECT 1 FROM task_assignees ca WHERE ca.task_id=c.task_id AND ca.user_id=c.owner_id)) AS checklist_total, (SELECT count(*) FROM task_comments tc WHERE tc.task_id=t.id) AS comment_count, (SELECT count(*) FROM task_checklist_items c WHERE c.task_id=t.id AND c.is_done AND EXISTS(SELECT 1 FROM task_assignees ca WHERE ca.task_id=c.task_id AND ca.user_id=c.owner_id)) AS checklist_done, ARRAY(SELECT ta.user_id FROM task_assignees ta WHERE ta.task_id=t.id ORDER BY ta.user_id) AS assignee_ids, (SELECT ta.user_id FROM task_assignees ta WHERE ta.task_id=t.id AND ta.assignee_role='lead' LIMIT 1) AS lead_id FROM event_tasks t WHERE t.event_id=$1 AND ($3 OR t.is_customer_visible=true OR EXISTS(SELECT 1 FROM task_assignees ta WHERE ta.task_id=t.id AND ta.user_id=$2) OR EXISTS(SELECT 1 FROM event_members em WHERE em.event_id=t.event_id AND em.user_id=$2) OR EXISTS(SELECT 1 FROM events e WHERE e.id=t.event_id AND e.event_manager_id=$2)) ORDER BY t.due_date NULLS LAST,t.created_at,t.id").bind(id).bind(actor).bind(can_view_all).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.into_iter().map(task_row).collect())
    }

    /// EV-S11: lọc sơ bộ theo khoảng; luật trùng chính xác nằm ở domain::find_schedule_conflicts
    pub(super) async fn busy_tasks(&self, users: &[Uuid], exclude_event: Uuid, from: chrono::DateTime<chrono::Utc>, to: chrono::DateTime<chrono::Utc>) -> Result<Vec<BusyTask>, EventError> {
        let rows = sqlx::query(
            "SELECT ta.user_id, t.id AS task_id, t.title, e.id AS event_id, e.event_code, e.name, COALESCE(t.planned_start_at, t.due_date) AS start_at, t.due_date \
             FROM task_assignees ta JOIN event_tasks t ON t.id = ta.task_id JOIN events e ON e.id = t.event_id \
             WHERE ta.user_id = ANY($1) AND e.id <> $2 AND e.status IN ('planning','assigned','in_progress','paused') AND t.status <> 'done' \
               AND t.due_date IS NOT NULL AND COALESCE(t.planned_start_at, t.due_date) <= t.due_date \
               AND COALESCE(t.planned_start_at, t.due_date) <= $4 AND t.due_date >= $3 \
             ORDER BY start_at, t.id LIMIT 2000",
        )
        .bind(users)
        .bind(exclude_event)
        .bind(from)
        .bind(to)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;
        Ok(rows
            .into_iter()
            .map(|r| BusyTask {
                user_id: r.get("user_id"),
                task_id: r.get("task_id"),
                task_title: r.get("title"),
                event_id: r.get("event_id"),
                event_code: r.get("event_code"),
                event_name: r.get("name"),
                start: r.get("start_at"),
                end: r.get("due_date"),
            })
            .collect())
    }
}

impl PgEventRepository {
    /// UC-10: kiểm mọi công việc đã có người thực hiện (9b – thiếu thì liệt kê), lưu thời điểm / người hoàn tất, ghi lịch sử
    pub(super) async fn complete_staffing(&self, event_id: Uuid, actor: Uuid, outbox: Outbox<'_, StaffingResult>) -> Result<StaffingResult, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let event = sqlx::query("SELECT status, staffing_completed_at FROM events WHERE id=$1 FOR UPDATE").bind(event_id).fetch_one(&mut *tx).await.map_err(db_error)?;
        if event.get::<String, _>("status") != "assigned" || event.get::<Option<chrono::DateTime<chrono::Utc>>, _>("staffing_completed_at").is_some() {
            return Err(EventError::Conflict);
        }
        let unassigned: Vec<String> = sqlx::query_scalar("SELECT title FROM event_tasks t WHERE t.event_id=$1 AND NOT EXISTS(SELECT 1 FROM task_assignees a WHERE a.task_id=t.id) ORDER BY t.planned_start_at NULLS LAST, t.created_at")
            .bind(event_id).fetch_all(&mut *tx).await.map_err(db_error)?;
        let total: i64 = sqlx::query_scalar("SELECT count(*) FROM event_tasks WHERE event_id=$1").bind(event_id).fetch_one(&mut *tx).await.map_err(db_error)?;
        if total == 0 {
            return Err(EventError::Validation("Sự kiện chưa có công việc để phân công".into()));
        }
        if !unassigned.is_empty() {
            let shown: Vec<_> = unassigned.iter().take(20).map(|t| format!("\"{t}\"")).collect();
            let more = if unassigned.len() > shown.len() { format!(" và {} công việc khác", unassigned.len() - shown.len()) } else { String::new() };
            return Err(EventError::Validation(format!("Còn công việc chưa được phân công: {}{more}", shown.join(", "))));
        }
        let row = sqlx::query("UPDATE events SET staffing_completed_at=now(), staffing_completed_by=$2, updated_at=now() WHERE id=$1 AND status='assigned' AND staffing_completed_at IS NULL RETURNING *")
            .bind(event_id).bind(actor).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::Conflict)?;
        sqlx::query("INSERT INTO status_histories(entity_type,entity_id,old_status,new_status,actor_id,note) VALUES('event',$1,'assigned','assigned',$2,$3)")
            .bind(event_id).bind(actor).bind(format!("Hoàn tất phân công {total} công việc"))
            .execute(&mut *tx).await.map_err(db_error)?;
        let assignees = sqlx::query("SELECT a.user_id, count(*) AS tasks FROM task_assignees a JOIN event_tasks t ON t.id=a.task_id WHERE t.event_id=$1 GROUP BY a.user_id")
            .bind(event_id).fetch_all(&mut *tx).await.map_err(db_error)?
            .into_iter().map(|r| (r.get("user_id"), r.get("tasks"))).collect();
        let saved = StaffingResult { event: event_row(row), assignees };
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }
}
