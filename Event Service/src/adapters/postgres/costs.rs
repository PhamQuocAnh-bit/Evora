//! T-401 / UC-13: dự toán theo hạng mục + khoản chi (một bảng event_costs). Chỉ khoản `approved` tính vào thực chi.
use super::*;
use sqlx::{Postgres, Transaction};

fn item_row(r: &PgRow) -> CostEstimateItem {
    CostEstimateItem {
        id: r.get("id"),
        event_id: r.get("event_id"),
        quotation_item_id: r.get("quotation_item_id"),
        parent_id: r.get("parent_id"),
        name: r.get("name"),
        category: r.get("category"),
        estimated_amount: r.get("estimated_amount"),
        is_extra: r.get("is_extra"),
        change_request_id: r.get("change_request_id"),
        sort_order: r.get("sort_order"),
        created_by: r.get("created_by"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    }
}

async fn lock_cost(tx: &mut Transaction<'_, Postgres>, id: Uuid) -> Result<EventCost, EventError> {
    let row = sqlx::query("SELECT * FROM event_costs WHERE id=$1 FOR UPDATE").bind(id).fetch_optional(&mut **tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
    Ok(super::operations::cost_row(&row))
}

/// Trần 80% giá trị hợp đồng trước VAT áp cho tổng dự toán hạng mục gốc (không tính phát sinh – phát sinh có doanh thu bổ sung)
async fn check_estimate_cap(tx: &mut Transaction<'_, Postgres>, event_id: Uuid) -> Result<(), EventError> {
    let total: i64 = sqlx::query_scalar("SELECT COALESCE(sum(estimated_amount),0)::bigint FROM cost_estimate_items WHERE event_id=$1 AND NOT is_extra")
        .bind(event_id).fetch_one(&mut **tx).await.map_err(db_error)?;
    let (net, _, _) = super::operations::contract_values(&mut **tx, event_id).await?;
    if let Some(error) = budget_total_error(total, net) {
        return Err(EventError::Validation(error.replace("các gói công việc", "theo hạng mục")));
    }
    Ok(())
}

impl PgEventRepository {
    pub(super) async fn task_report_ids(&self, task_id: Uuid) -> Result<Vec<Uuid>, EventError> {
        sqlx::query_scalar("SELECT id FROM task_progress_updates WHERE task_id=$1 AND kind IN ('report','submit')").bind(task_id).fetch_all(&self.pool).await.map_err(db_error)
    }

    pub(super) async fn get_cost(&self, id: Uuid) -> Result<EventCost, EventError> {
        let row = sqlx::query("SELECT * FROM event_costs WHERE id=$1").bind(id).fetch_optional(&self.pool).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        Ok(super::operations::cost_row(&row))
    }

    pub(super) async fn insert_cost(&self, event_id: Uuid, actor: Uuid, c: CleanCost, status: &str, outbox: Outbox<'_, EventCost>) -> Result<EventCost, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        // 17a3: cùng khóa ⇒ trả bản ghi đã có (không tạo trùng, không gửi lại thông báo)
        if let Some(key) = c.idempotency_key {
            if let Some(row) = sqlx::query("SELECT * FROM event_costs WHERE idempotency_key=$1").bind(key).fetch_optional(&mut *tx).await.map_err(db_error)? {
                let existing = super::operations::cost_row(&row);
                return if existing.event_id == event_id && existing.recorded_by == actor { Ok(existing) } else { Err(EventError::Conflict) };
            }
        }
        let row = sqlx::query(
            "INSERT INTO event_costs(event_id,recorded_by,cost_name,cost_type,amount,note,task_id,cost_estimate_item_id,paid_at,payment_method,payee,evidence_report_id,evidence_file_id,idempotency_key,status,reviewed_by,reviewed_at)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,CASE WHEN $15='approved' THEN $2 END,CASE WHEN $15='approved' THEN now() END) RETURNING *",
        )
        .bind(event_id).bind(actor).bind(&c.cost_name).bind(&c.cost_type).bind(c.amount).bind(&c.note).bind(c.task_id).bind(c.cost_estimate_item_id)
        .bind(c.paid_at).bind(&c.payment_method).bind(&c.payee).bind(c.evidence_report_id).bind(c.evidence_file_id).bind(c.idempotency_key).bind(status)
        .fetch_one(&mut *tx).await.map_err(db_error)?;
        let saved = super::operations::cost_row(&row);
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    /// Người ghi sửa khoản chi đang chờ / bị từ chối và gửi lại; khoản đã duyệt ⇒ Locked
    pub(super) async fn resubmit_cost(&self, id: Uuid, c: CleanCost, status: &str, outbox: Outbox<'_, EventCost>) -> Result<EventCost, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let current = lock_cost(&mut tx, id).await?;
        if current.status == "approved" {
            return Err(EventError::Locked("Khoản chi đã được duyệt – không sửa được".into()));
        }
        let row = sqlx::query(
            "UPDATE event_costs SET cost_name=$2,cost_type=$3,amount=$4,note=$5,paid_at=$6,payment_method=$7,payee=$8,evidence_report_id=$9,evidence_file_id=$10,
                cost_estimate_item_id=COALESCE($11,cost_estimate_item_id),status=$12,
                reviewed_by=CASE WHEN $12='approved' THEN recorded_by END,reviewed_at=CASE WHEN $12='approved' THEN now() END,reject_reason=NULL,updated_at=now()
             WHERE id=$1 RETURNING *",
        )
        .bind(id).bind(&c.cost_name).bind(&c.cost_type).bind(c.amount).bind(&c.note).bind(c.paid_at).bind(&c.payment_method).bind(&c.payee)
        .bind(c.evidence_report_id).bind(c.evidence_file_id).bind(c.cost_estimate_item_id).bind(status)
        .fetch_one(&mut *tx).await.map_err(db_error)?;
        let saved = super::operations::cost_row(&row);
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    /// QLSK / Quản lý duyệt hoặc từ chối khoản chi đang chờ; đã xử lý ⇒ Locked
    pub(super) async fn review_cost(&self, id: Uuid, actor: Uuid, approve: bool, reason: Option<String>, outbox: Outbox<'_, EventCost>) -> Result<EventCost, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let current = lock_cost(&mut tx, id).await?;
        if current.status != "pending" {
            return Err(EventError::Locked("Khoản chi không ở trạng thái chờ duyệt".into()));
        }
        let row = sqlx::query("UPDATE event_costs SET status=$2,reviewed_by=$3,reviewed_at=now(),reject_reason=$4,updated_at=now() WHERE id=$1 RETURNING *")
            .bind(id).bind(if approve { "approved" } else { "rejected" }).bind(actor).bind(&reason)
            .fetch_one(&mut *tx).await.map_err(db_error)?;
        let saved = super::operations::cost_row(&row);
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    pub(super) async fn assign_cost_item(&self, id: Uuid, item: Option<Uuid>) -> Result<EventCost, EventError> {
        let row = sqlx::query("UPDATE event_costs SET cost_estimate_item_id=$2, updated_at=now() WHERE id=$1 RETURNING *")
            .bind(id).bind(item).fetch_optional(&self.pool).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        Ok(super::operations::cost_row(&row))
    }

    // ------------------------------------------------------------ dự toán
    pub(super) async fn get_estimate_item(&self, id: Uuid) -> Result<CostEstimateItem, EventError> {
        let row = sqlx::query("SELECT * FROM cost_estimate_items WHERE id=$1").bind(id).fetch_optional(&self.pool).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        Ok(item_row(&row))
    }

    /// Sinh từ báo giá đã chấp nhận của sự kiện: mỗi hạng mục báo giá 1 dòng, số tiền = SL × ngày × đơn giá vốn; chỉ thêm dòng thiếu
    pub(super) async fn generate_estimate(&self, event_id: Uuid, actor: Uuid) -> Result<u64, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        sqlx::query("SELECT id FROM events WHERE id=$1 FOR UPDATE").bind(event_id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        let inserted = sqlx::query(
            "INSERT INTO cost_estimate_items(event_id,quotation_item_id,name,category,estimated_amount,sort_order,created_by)
             SELECT e.id, qi.id, qi.item_name, qi.category, (qi.quantity::bigint * qi.days::bigint * qi.unit_cost), qi.line_no, $2
             FROM events e JOIN quotation_items qi ON qi.quotation_id=e.quotation_id WHERE e.id=$1
             ON CONFLICT (event_id, quotation_item_id) WHERE quotation_item_id IS NOT NULL DO NOTHING",
        )
        .bind(event_id).bind(actor).execute(&mut *tx).await.map_err(db_error)?.rows_affected();
        check_estimate_cap(&mut tx, event_id).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(inserted)
    }

    /// 7a / Q-T401-4: hạng mục phát sinh (con của một hạng mục hoặc độc lập); trùng yêu cầu thay đổi ⇒ Locked
    pub(super) async fn add_estimate_item(&self, event_id: Uuid, actor: Uuid, name: &str, amount: i64, parent: Option<Uuid>, change_request: Option<Uuid>) -> Result<CostEstimateItem, EventError> {
        let row = sqlx::query(
            "INSERT INTO cost_estimate_items(event_id,parent_id,name,estimated_amount,is_extra,change_request_id,sort_order,created_by)
             VALUES($1,$2,$3,$4,true,$5,COALESCE((SELECT max(sort_order)+1 FROM cost_estimate_items WHERE event_id=$1),0),$6) RETURNING *",
        )
        .bind(event_id).bind(parent).bind(name).bind(amount).bind(change_request).bind(actor)
        .fetch_one(&self.pool).await
        .map_err(|e| match db_error(e) {
            EventError::Conflict => EventError::Locked("Yêu cầu thay đổi này đã có hạng mục phát sinh".into()),
            other => other,
        })?;
        Ok(item_row(&row))
    }

    pub(super) async fn update_estimate_item(&self, id: Uuid, name: Option<String>, amount: Option<i64>) -> Result<CostEstimateItem, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let event_id: Uuid = sqlx::query_scalar("SELECT event_id FROM cost_estimate_items WHERE id=$1").bind(id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        sqlx::query("SELECT id FROM events WHERE id=$1 FOR UPDATE").bind(event_id).execute(&mut *tx).await.map_err(db_error)?;
        let row = sqlx::query("UPDATE cost_estimate_items SET name=COALESCE($2,name), estimated_amount=COALESCE($3,estimated_amount), updated_at=now() WHERE id=$1 RETURNING *")
            .bind(id).bind(name).bind(amount).fetch_one(&mut *tx).await.map_err(db_error)?;
        check_estimate_cap(&mut tx, event_id).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(item_row(&row))
    }

    pub(super) async fn estimate_view(&self, event_id: Uuid) -> Result<CostEstimateView, EventError> {
        let mut conn = self.pool.acquire().await.map_err(db_error)?;
        let (net, _, _) = super::operations::contract_values(&mut conn, event_id).await?;
        let items: Vec<CostEstimateItem> = sqlx::query("SELECT * FROM cost_estimate_items WHERE event_id=$1 ORDER BY is_extra, sort_order, created_at")
            .bind(event_id).fetch_all(&mut *conn).await.map_err(db_error)?.iter().map(item_row).collect();
        let spend: Vec<ItemSpend> = sqlx::query_as(
            "SELECT cost_estimate_item_id, COALESCE(sum(amount) FILTER (WHERE status='approved'),0)::bigint, COALESCE(sum(amount) FILTER (WHERE status='pending'),0)::bigint, count(*) FILTER (WHERE status<>'rejected')
             FROM event_costs WHERE event_id=$1 AND cost_type IN ('actual','extra') AND cost_estimate_item_id IS NOT NULL GROUP BY 1",
        )
        .bind(event_id).fetch_all(&mut *conn).await.map_err(db_error)?;
        let totals = sqlx::query(
            "SELECT COALESCE(sum(amount) FILTER (WHERE status='approved'),0)::bigint AS actual,
                    COALESCE(sum(amount) FILTER (WHERE status='pending'),0)::bigint AS pending,
                    count(*) FILTER (WHERE status='pending') AS pending_count,
                    COALESCE(sum(amount) FILTER (WHERE status='approved' AND cost_estimate_item_id IS NULL),0)::bigint AS unassigned
             FROM event_costs WHERE event_id=$1 AND cost_type IN ('actual','extra')",
        )
        .bind(event_id).fetch_one(&mut *conn).await.map_err(db_error)?;
        // Theo giai đoạn: khoản chi → công việc → giai đoạn kế hoạch (khoản không gắn công việc / giai đoạn ⇒ "Chưa xếp giai đoạn")
        let phases = sqlx::query(
            "SELECT p.id, COALESCE(p.name,'Chưa xếp giai đoạn') AS name,
                    COALESCE(sum(c.amount) FILTER (WHERE c.status='approved'),0)::bigint AS actual,
                    COALESCE(sum(c.amount) FILTER (WHERE c.status='pending'),0)::bigint AS pending
             FROM event_costs c LEFT JOIN event_tasks t ON t.id=c.task_id LEFT JOIN event_plan_phases p ON p.id=t.phase_id
             WHERE c.event_id=$1 AND c.cost_type IN ('actual','extra') AND c.status<>'rejected'
             GROUP BY p.id, p.name, p.sort_order ORDER BY p.sort_order NULLS LAST",
        )
        .bind(event_id).fetch_all(&mut *conn).await.map_err(db_error)?
        .iter()
        .map(|r| PhaseCost { phase_id: r.get("id"), name: r.get("name"), actual: r.get("actual"), pending: r.get("pending") })
        .collect();
        let estimate_total: i64 = items.iter().map(|i| i.estimated_amount).sum();
        let actual_total: i64 = totals.get("actual");
        Ok(CostEstimateView {
            event_id,
            contract_net: net,
            estimate_total,
            actual_total,
            pending_total: totals.get("pending"),
            pending_count: totals.get("pending_count"),
            variance: estimate_total - actual_total,
            unassigned_actual: totals.get("unassigned"),
            planned: finance_check(net, estimate_total),
            actual: finance_check(net, actual_total),
            items: estimate_lines(items, &spend),
            phases,
        })
    }
}
