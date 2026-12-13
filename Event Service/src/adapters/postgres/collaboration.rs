//! GĐ6: kênh yêu cầu thay đổi khách ↔ đội (lưu trao đổi) và ghi chú lưu vết trên công việc
use super::*;
use chrono::Utc;

const CHANGE_SELECT: &str = "SELECT c.*, (SELECT count(*) FROM change_request_messages x WHERE x.change_request_id=c.id AND x.kind='message') AS message_count, (SELECT max(x.created_at) FROM change_request_messages x WHERE x.change_request_id=c.id) AS last_message_at, (SELECT t.title FROM event_tasks t WHERE t.id=c.task_id) AS task_title, COALESCE((SELECT t.is_customer_visible FROM event_tasks t WHERE t.id=c.task_id),false) AS task_customer_visible FROM change_requests c";

fn change_row(r: &PgRow) -> ChangeRequest {
    ChangeRequest {
        id: r.get("id"),
        event_id: r.get("event_id"),
        code: r.get("code"),
        category: r.get("category"),
        title: r.get("title"),
        content: r.get("content"),
        priority: r.get("priority"),
        status: r.get("status"),
        from_customer: r.get("from_customer"),
        created_by: r.get("created_by"),
        cost_impact: r.get("cost_impact"),
        schedule_impact: r.get("schedule_impact"),
        decision_note: r.get("decision_note"),
        decided_by: r.get("decided_by"),
        decided_at: r.get("decided_at"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
        message_count: r.try_get("message_count").unwrap_or_default(),
        last_message_at: r.try_get("last_message_at").unwrap_or_default(),
        task_id: r.try_get("task_id").unwrap_or_default(),
        task_title: r.try_get("task_title").unwrap_or_default(),
        task_customer_visible: r.try_get("task_customer_visible").unwrap_or_default(),
    }
}

fn message_row(r: &PgRow) -> ChangeMessage {
    ChangeMessage {
        id: r.get("id"),
        change_request_id: r.get("change_request_id"),
        author_id: r.get("author_id"),
        from_customer: r.get("from_customer"),
        kind: r.get("kind"),
        content: r.get("content"),
        created_at: r.get("created_at"),
    }
}

pub(super) fn note_row(r: &PgRow) -> TaskNote {
    TaskNote {
        id: r.get("id"),
        task_id: r.get("task_id"),
        author_id: r.get("author_id"),
        kind: r.get("kind"),
        content: r.get("content"),
        status: r.get("status"),
        resolution: r.get("resolution"),
        resolved_by: r.get("resolved_by"),
        resolved_at: r.get("resolved_at"),
        created_at: r.get("created_at"),
        issue_id: r.try_get("issue_id").unwrap_or_default(),
    }
}

async fn load_change(conn: &mut sqlx::PgConnection, id: Uuid) -> Result<ChangeRequest, EventError> {
    let row = sqlx::query(&format!("{CHANGE_SELECT} WHERE c.id=$1")).bind(id).fetch_optional(&mut *conn).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
    Ok(change_row(&row))
}

impl PgEventRepository {
    pub(super) async fn list_change_requests(&self, event_id: Uuid) -> Result<Vec<ChangeRequest>, EventError> {
        let rows = sqlx::query(&format!("{CHANGE_SELECT} WHERE c.event_id=$1 ORDER BY (c.status IN ('open','in_review')) DESC, c.updated_at DESC"))
            .bind(event_id).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.iter().map(change_row).collect())
    }
    pub(super) async fn get_change_request(&self, id: Uuid) -> Result<ChangeRequest, EventError> {
        let mut conn = self.pool.acquire().await.map_err(db_error)?;
        load_change(&mut conn, id).await
    }
    pub(super) async fn create_change_request(&self, event_id: Uuid, actor: Uuid, from_customer: bool, i: NewChangeRequest, outbox: Outbox<'_, ChangeRequest>) -> Result<ChangeRequest, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let code = format!("TD-{}-{}", Utc::now().format("%y%m%d"), &Uuid::new_v4().simple().to_string()[..5].to_uppercase());
        let id: Uuid = sqlx::query_scalar("INSERT INTO change_requests(event_id,code,category,title,content,priority,from_customer,created_by,task_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id")
            .bind(event_id).bind(&code).bind(&i.category).bind(&i.title).bind(&i.content).bind(i.priority.as_deref().unwrap_or("medium")).bind(from_customer).bind(actor).bind(i.task_id)
            .fetch_one(&mut *tx).await.map_err(db_error)?;
        let saved = load_change(&mut tx, id).await?;
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }
    pub(super) async fn change_messages(&self, id: Uuid) -> Result<Vec<ChangeMessage>, EventError> {
        let rows = sqlx::query("SELECT * FROM change_request_messages WHERE change_request_id=$1 ORDER BY created_at, id").bind(id).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.iter().map(message_row).collect())
    }
    pub(super) async fn add_change_message(&self, id: Uuid, actor: Uuid, from_customer: bool, content: String, outbox: Outbox<'_, ChangeMessage>) -> Result<ChangeMessage, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let row = sqlx::query("INSERT INTO change_request_messages(change_request_id,author_id,from_customer,kind,content) VALUES($1,$2,$3,'message',$4) RETURNING *")
            .bind(id).bind(actor).bind(from_customer).bind(&content).fetch_one(&mut *tx).await.map_err(db_error)?;
        sqlx::query("UPDATE change_requests SET updated_at=now() WHERE id=$1").bind(id).execute(&mut *tx).await.map_err(db_error)?;
        let saved = message_row(&row);
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }
    pub(super) async fn decide_change_request(&self, id: Uuid, actor: Uuid, from_customer: bool, expected: &str, d: ChangeDecision, outbox: Outbox<'_, ChangeRequest>) -> Result<ChangeRequest, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let current: String = sqlx::query_scalar("SELECT status FROM change_requests WHERE id=$1 FOR UPDATE").bind(id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        if current != expected {
            return Err(EventError::Conflict);
        }
        sqlx::query("UPDATE change_requests SET status=$2, decision_note=COALESCE($3,decision_note), cost_impact=COALESCE($4,cost_impact), schedule_impact=COALESCE($5,schedule_impact), decided_by=$6, decided_at=now(), updated_at=now() WHERE id=$1")
            .bind(id).bind(&d.status).bind(&d.note).bind(d.cost_impact).bind(&d.schedule_impact).bind(actor)
            .execute(&mut *tx).await.map_err(db_error)?;
        // Lưu vết đổi trạng thái ngay trong luồng trao đổi để hai bên cùng thấy
        let mut trace = format!("{} → {}", change_status_label(&current), change_status_label(&d.status));
        if let Some(cost) = d.cost_impact.filter(|c| *c != 0) {
            trace.push_str(&format!(" · Chi phí phát sinh: {}", vnd(cost)));
        }
        if let Some(schedule) = &d.schedule_impact {
            trace.push_str(&format!(" · Ảnh hưởng tiến độ: {schedule}"));
        }
        if let Some(note) = &d.note {
            trace.push_str(&format!(" · {note}"));
        }
        sqlx::query("INSERT INTO change_request_messages(change_request_id,author_id,from_customer,kind,content) VALUES($1,$2,$3,'status',$4)")
            .bind(id).bind(actor).bind(from_customer).bind(trace).execute(&mut *tx).await.map_err(db_error)?;
        let saved = load_change(&mut tx, id).await?;
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    // ---------------------------------------------------------- ghi chú công việc
    pub(super) async fn list_task_notes(&self, task_id: Uuid) -> Result<Vec<TaskNote>, EventError> {
        let rows = sqlx::query("SELECT * FROM task_notes WHERE task_id=$1 ORDER BY created_at DESC").bind(task_id).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.iter().map(note_row).collect())
    }
    pub(super) async fn get_task_note(&self, id: Uuid) -> Result<TaskNote, EventError> {
        let row = sqlx::query("SELECT * FROM task_notes WHERE id=$1").bind(id).fetch_optional(&self.pool).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        Ok(note_row(&row))
    }
    pub(super) async fn add_task_note(&self, task_id: Uuid, actor: Uuid, i: NewTaskNote, outbox: Outbox<'_, TaskNote>) -> Result<TaskNote, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        // Ghi chú thường / thay đổi chỉ lưu vết (đóng sẵn); vấn đề / cần xác nhận mở chờ xử lý
        let status = if note_needs_resolution(&i.kind) { "open" } else { "resolved" };
        let row = sqlx::query("INSERT INTO task_notes(task_id,author_id,kind,content,status) VALUES($1,$2,$3,$4,$5) RETURNING *")
            .bind(task_id).bind(actor).bind(&i.kind).bind(&i.content).bind(status).fetch_one(&mut *tx).await.map_err(db_error)?;
        let saved = note_row(&row);
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }
    pub(super) async fn resolve_task_note(&self, id: Uuid, actor: Uuid, resolution: String) -> Result<TaskNote, EventError> {
        let row = sqlx::query("UPDATE task_notes SET status='resolved', resolution=$2, resolved_by=$3, resolved_at=now() WHERE id=$1 AND status='open' RETURNING *")
            .bind(id).bind(resolution).bind(actor).fetch_optional(&self.pool).await.map_err(db_error)?.ok_or(EventError::Conflict)?;
        Ok(note_row(&row))
    }
}
