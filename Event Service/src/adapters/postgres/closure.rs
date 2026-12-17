//! T-501 / UC-16..18: bản tin cho khách, dữ liệu tổng quan hoàn tất, hoàn tất sự kiện (1 giao dịch: khóa sự kiện, kiểm lại,
//! đổi trạng thái, lịch sử, event_closures, outbox), phạm vi dịch vụ và đội thực hiện.
use super::*;

fn update_row(r: &PgRow) -> EventUpdate {
    EventUpdate { id: r.get("id"), event_id: r.get("event_id"), title: r.get("title"), content: r.get("content"), posted_by: r.get("posted_by"), created_at: r.get("created_at") }
}

fn closure_row(r: &PgRow) -> EventClosure {
    EventClosure {
        event_id: r.get("event_id"),
        result_note: r.get("result_note"),
        revenue: r.get("revenue"),
        revenue_net: r.get("revenue_net"),
        total_cost: r.get("total_cost"),
        warnings: r.try_get::<sqlx::types::Json<Vec<String>>, _>("warnings").map(|j| j.0).unwrap_or_default(),
        completed_by: r.get("completed_by"),
        completed_at: r.get("completed_at"),
        previous_status: r.get("previous_status"),
    }
}

impl PgEventRepository {
    pub(super) async fn list_event_updates(&self, event_id: Uuid) -> Result<Vec<EventUpdate>, EventError> {
        let rows = sqlx::query("SELECT * FROM event_updates WHERE event_id=$1 ORDER BY created_at DESC").bind(event_id).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.iter().map(update_row).collect())
    }

    pub(super) async fn insert_event_update(&self, event_id: Uuid, actor: Uuid, title: &str, content: &str, outbox: Outbox<'_, EventUpdate>) -> Result<EventUpdate, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let row = sqlx::query("INSERT INTO event_updates(event_id,title,content,posted_by) VALUES($1,$2,$3,$4) RETURNING *")
            .bind(event_id).bind(title).bind(content).bind(actor).fetch_one(&mut *tx).await.map_err(db_error)?;
        let saved = update_row(&row);
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    pub(super) async fn get_closure(&self, event_id: Uuid) -> Result<Option<EventClosure>, EventError> {
        let row = sqlx::query("SELECT * FROM event_closures WHERE event_id=$1").bind(event_id).fetch_optional(&self.pool).await.map_err(db_error)?;
        Ok(row.as_ref().map(closure_row))
    }

    /// (số công việc đã có báo cáo kết quả, số yêu cầu thay đổi đang mở)
    pub(super) async fn closure_facts(&self, event_id: Uuid) -> Result<(i64, i64), EventError> {
        let r = sqlx::query(
            "SELECT (SELECT count(DISTINCT t.id) FROM event_tasks t JOIN task_progress_updates u ON u.task_id=t.id AND u.kind IN ('report','submit') WHERE t.event_id=$1) AS reported,
                    (SELECT count(*) FROM change_requests c WHERE c.event_id=$1 AND c.status IN ('open','in_review')) AS open_changes",
        )
        .bind(event_id).fetch_one(&self.pool).await.map_err(db_error)?;
        Ok((r.get("reported"), r.get("open_changes")))
    }

    /// Người nhận thông báo trong đội: người được giao việc + thành viên sự kiện
    pub(super) async fn event_team(&self, event_id: Uuid) -> Result<Vec<Uuid>, EventError> {
        sqlx::query_scalar(
            "SELECT a.user_id FROM task_assignees a JOIN event_tasks t ON t.id=a.task_id WHERE t.event_id=$1
             UNION SELECT m.user_id FROM event_members m WHERE m.event_id=$1",
        )
        .bind(event_id).fetch_all(&self.pool).await.map_err(db_error)
    }

    /// Phạm vi dịch vụ đã xác nhận = hạng mục báo giá đã chấp nhận (không giá vốn)
    pub(super) async fn service_scope(&self, event_id: Uuid) -> Result<Vec<ServiceScopeItem>, EventError> {
        let rows = sqlx::query(
            "SELECT qi.item_name, qi.category, qi.quantity, qi.days, qi.unit_price, qi.total_price, qi.details
             FROM events e JOIN quotation_items qi ON qi.quotation_id=e.quotation_id WHERE e.id=$1 ORDER BY qi.line_no, qi.item_name",
        )
        .bind(event_id).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows
            .iter()
            .map(|r| ServiceScopeItem {
                item_name: r.get("item_name"),
                category: r.try_get("category").unwrap_or_default(),
                quantity: r.get("quantity"),
                days: r.try_get("days").unwrap_or(1),
                unit_price: r.get("unit_price"),
                total_price: r.get("total_price"),
                details: r.try_get::<serde_json::Value, _>("details").unwrap_or(serde_json::Value::Array(Vec::new())),
            })
            .collect())
    }

    /// UC-18 bước 10–14: kiểm lại trong giao dịch (trạng thái, công việc) rồi hoàn tất
    pub(super) async fn complete_event(&self, event_id: Uuid, actor: Uuid, note: &str, money: ClosureMoney, warnings: &[String], snapshot: &serde_json::Value, outbox: Outbox<'_, Event>) -> Result<Event, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let old: String = sqlx::query_scalar("SELECT status FROM events WHERE id=$1 FOR UPDATE").bind(event_id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        match old.as_str() {
            "completed" => return Err(EventError::Locked("Sự kiện đã được hoàn tất.".into())),
            "cancelled" => return Err(EventError::Locked("Sự kiện đã bị hủy và không thể hoàn tất.".into())),
            "in_progress" => {}
            _ => return Err(EventError::Locked(MSG_STATUS_LOCKED.into())),
        }
        let open: i64 = sqlx::query_scalar("SELECT count(*) FROM event_tasks WHERE event_id=$1 AND status<>'done'").bind(event_id).fetch_one(&mut *tx).await.map_err(db_error)?;
        if open > 0 {
            return Err(EventError::Validation(MSG_TASKS_OPEN.into()));
        }
        let row = sqlx::query("UPDATE events SET status='completed', status_reason=NULL, closed_by=NULL, updated_at=now() WHERE id=$1 RETURNING *")
            .bind(event_id).fetch_one(&mut *tx).await.map_err(db_error)?;
        let note_opt = Some(note).filter(|n| !n.is_empty());
        sqlx::query("INSERT INTO status_histories(entity_type,entity_id,old_status,new_status,actor_id,note) VALUES('event',$1,$2,'completed',$3,$4)")
            .bind(event_id).bind(&old).bind(actor).bind(note_opt).execute(&mut *tx).await.map_err(db_error)?;
        sqlx::query("INSERT INTO event_closures(event_id,result_note,revenue,revenue_net,total_cost,warnings,completed_by,previous_status) VALUES($1,$2,$3,$4,$5,$6,$7,$8)")
            .bind(event_id).bind(note).bind(money.revenue).bind(money.revenue_net).bind(money.total_cost).bind(sqlx::types::Json(warnings)).bind(actor).bind(&old)
            .execute(&mut *tx).await.map_err(db_error)?;
        let approved = sqlx::query("UPDATE event_reports SET status='approved',reviewed_by=$2,reviewed_at=now(),review_note=NULL,snapshot=$3 WHERE event_id=$1 AND status='submitted'")
            .bind(event_id).bind(actor).bind(snapshot).execute(&mut *tx).await.map_err(db_error)?.rows_affected();
        if approved == 0 {
            return Err(EventError::Locked("Báo cáo tổng kết không còn chờ duyệt – vui lòng tải lại trang".into()));
        }
        let saved = event_row(row);
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }
}
