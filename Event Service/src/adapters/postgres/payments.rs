//! T-402 / UC-14: đợt thanh toán + các lần ghi nhận. Mỗi thao tác ghi là 1 giao dịch: khóa đợt, ghi, tính lại trạng thái đợt,
//! lịch sử (status_histories entity 'payment_installment'), outbox.
use super::*;
use chrono::{NaiveDate, Utc};
use sqlx::{Postgres, Transaction};

const ENTITY: &str = "payment_installment";

fn vn_today() -> NaiveDate {
    (Utc::now() + chrono::Duration::hours(7)).date_naive()
}

fn installment_row(r: &PgRow) -> Installment {
    Installment {
        id: r.get("id"),
        event_id: r.get("event_id"),
        installment_no: r.get("installment_no"),
        name: r.get("name"),
        amount: r.get("amount"),
        due_date: r.get("due_date"),
        status: r.get("status"),
        paid_amount: r.get("paid_amount"),
        paid_at: r.get("paid_at"),
        confirmed_by: r.get("confirmed_by"),
        reject_reason: r.get("reject_reason"),
        change_request_id: r.get("change_request_id"),
        customer_proof_at: r.get("customer_proof_at"),
        customer_proof_file_id: r.get("customer_proof_file_id"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    }
}

fn record_row(r: &PgRow) -> PaymentRecord {
    PaymentRecord {
        id: r.get("id"),
        installment_id: r.get("installment_id"),
        event_id: r.get("event_id"),
        amount: r.get("amount"),
        paid_at: r.get("paid_at"),
        payment_method: r.get("payment_method"),
        note: r.get("note"),
        evidence_file_id: r.get("evidence_file_id"),
        status: r.get("status"),
        received_amount: r.get("received_amount"),
        reject_reason: r.get("reject_reason"),
        recorded_by: r.get("recorded_by"),
        confirmed_by: r.get("confirmed_by"),
        confirmed_at: r.get("confirmed_at"),
        created_at: r.get("created_at"),
    }
}

async fn history(tx: &mut Transaction<'_, Postgres>, id: Uuid, old: &str, new: &str, actor: Option<Uuid>, note: Option<&str>) -> Result<(), EventError> {
    sqlx::query("INSERT INTO status_histories(entity_type, entity_id, old_status, new_status, actor_id, note) VALUES ($1,$2,$3,$4,$5,$6)")
        .bind(ENTITY).bind(id).bind(old).bind(new).bind(actor).bind(note)
        .execute(&mut **tx).await.map(|_| ()).map_err(db_error)
}

/// Tính lại số đã thu + trạng thái của đợt từ các lần ghi nhận; ghi lịch sử nếu trạng thái đổi
async fn refresh(tx: &mut Transaction<'_, Postgres>, id: Uuid, actor: Option<Uuid>, note: Option<&str>) -> Result<Installment, EventError> {
    let row = sqlx::query("SELECT * FROM payment_installments WHERE id=$1 FOR UPDATE").bind(id).fetch_optional(&mut **tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
    let before = installment_row(&row);
    let sums = sqlx::query(
        "SELECT COALESCE(sum(amount) FILTER (WHERE status='confirmed'),0)::bigint AS confirmed,
                bool_or(status='submitted') AS has_submitted,
                (SELECT status FROM payment_records WHERE installment_id=$1 ORDER BY created_at DESC, id DESC LIMIT 1) AS last_status,
                (SELECT reject_reason FROM payment_records WHERE installment_id=$1 AND status='rejected' ORDER BY updated_at DESC LIMIT 1) AS last_reason,
                (SELECT confirmed_by FROM payment_records WHERE installment_id=$1 AND status='confirmed' ORDER BY confirmed_at DESC LIMIT 1) AS last_confirmer,
                (SELECT max(confirmed_at) FROM payment_records WHERE installment_id=$1 AND status='confirmed') AS last_paid
         FROM payment_records WHERE installment_id=$1",
    )
    .bind(id).fetch_one(&mut **tx).await.map_err(db_error)?;
    let confirmed: i64 = sums.get("confirmed");
    let has_submitted: bool = sums.try_get::<Option<bool>, _>("has_submitted").ok().flatten().unwrap_or(false);
    let last_rejected = sums.try_get::<Option<String>, _>("last_status").ok().flatten().as_deref() == Some("rejected");
    let status = installment_status(before.amount, confirmed, has_submitted, last_rejected, before.due_date, vn_today());
    let reason: Option<String> = if status == "rejected" { sums.get("last_reason") } else { None };
    let row = sqlx::query("UPDATE payment_installments SET status=$2, paid_amount=$3, paid_at=$4, confirmed_by=$5, reject_reason=$6, updated_at=now() WHERE id=$1 RETURNING *")
        .bind(id).bind(status).bind(confirmed)
        .bind(sums.get::<Option<chrono::DateTime<Utc>>, _>("last_paid"))
        .bind(sums.get::<Option<Uuid>, _>("last_confirmer"))
        .bind(reason)
        .fetch_one(&mut **tx).await.map_err(db_error)?;
    let after = installment_row(&row);
    if before.status != after.status || note.is_some() {
        history(tx, id, &before.status, &after.status, actor, note).await?;
    }
    Ok(after)
}

impl PgEventRepository {
    pub(super) async fn get_installment(&self, id: Uuid) -> Result<Installment, EventError> {
        let row = sqlx::query("SELECT * FROM payment_installments WHERE id=$1").bind(id).fetch_optional(&self.pool).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        Ok(installment_row(&row))
    }

    pub(super) async fn get_payment_record(&self, id: Uuid) -> Result<PaymentRecord, EventError> {
        let row = sqlx::query("SELECT * FROM payment_records WHERE id=$1").bind(id).fetch_optional(&self.pool).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        Ok(record_row(&row))
    }

    /// Số phải thu = tổng báo giá đã chấp nhận (gồm VAT) + tổng cost_impact > 0 của yêu cầu thay đổi đã chấp nhận
    pub(super) async fn payment_required(&self, event_id: Uuid) -> Result<(i64, i64, Option<String>), EventError> {
        let r = sqlx::query(
            "SELECT q.total_amount, q.payment_schedule,
                    COALESCE((SELECT sum(c.cost_impact) FROM change_requests c WHERE c.event_id=e.id AND c.status='accepted' AND c.cost_impact > 0),0)::bigint AS change_total
             FROM events e JOIN quotations q ON q.id=e.quotation_id WHERE e.id=$1",
        )
        .bind(event_id).fetch_optional(&self.pool).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        Ok((r.get("total_amount"), r.get("change_total"), r.try_get("payment_schedule").unwrap_or_default()))
    }

    pub(super) async fn payment_view(&self, event_id: Uuid, event_name: String) -> Result<PaymentView, EventError> {
        let (quotation_total, change_total, schedule) = self.payment_required(event_id).await?;
        let installments: Vec<Installment> = sqlx::query("SELECT * FROM payment_installments WHERE event_id=$1 ORDER BY installment_no")
            .bind(event_id).fetch_all(&self.pool).await.map_err(db_error)?.iter().map(installment_row).collect();
        let records: Vec<PaymentRecord> = sqlx::query("SELECT * FROM payment_records WHERE event_id=$1 ORDER BY created_at")
            .bind(event_id).fetch_all(&self.pool).await.map_err(db_error)?.iter().map(record_row).collect();
        let ids: Vec<Uuid> = installments.iter().map(|i| i.id).collect();
        let notes = sqlx::query("SELECT * FROM status_histories WHERE entity_type=$1 AND entity_id = ANY($2) AND note IS NOT NULL ORDER BY created_at DESC")
            .bind(ENTITY).bind(&ids).fetch_all(&self.pool).await.map_err(db_error)?;
        let required_total = quotation_total + change_total;
        let views: Vec<InstallmentView> = installments
            .into_iter()
            .map(|i| {
                let own: Vec<PaymentRecord> = records.iter().filter(|r| r.installment_id == i.id).cloned().collect();
                let submitted_amount = own.iter().filter(|r| r.status == "submitted").map(|r| r.amount).sum();
                let notes = notes
                    .iter()
                    .filter(|n| n.get::<Uuid, _>("entity_id") == i.id)
                    .map(|n| StatusHistory { id: n.get("id"), old_status: n.get("old_status"), new_status: n.get("new_status"), actor_id: n.get("actor_id"), note: n.get("note"), created_at: n.get("created_at") })
                    .collect();
                InstallmentView { remaining: (i.amount - i.paid_amount).max(0), submitted_amount, records: own, notes, installment: i }
            })
            .collect();
        let scheduled_total = views.iter().map(|v| v.installment.amount).sum();
        let paid_total: i64 = views.iter().map(|v| v.installment.paid_amount).sum();
        Ok(PaymentView {
            event_id,
            event_name,
            quotation_total,
            change_total,
            required_total,
            scheduled_total,
            paid_total,
            submitted_total: views.iter().map(|v| v.submitted_amount).sum(),
            remaining: (required_total - paid_total).max(0),
            overdue_count: views.iter().filter(|v| v.installment.status == "overdue").count() as i64,
            suggestion: suggest_plan(schedule.as_deref(), quotation_total),
            payment_schedule: schedule,
            installments: views,
        })
    }

    /// Lưu kế hoạch: đợt đã có lần ghi nhận không bị xóa và không giảm dưới số đã thu + đang chờ; đánh số lại theo thứ tự gửi
    pub(super) async fn set_payment_plan(&self, event_id: Uuid, actor: Uuid, lines: Vec<PlanLine>) -> Result<(), EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        sqlx::query("SELECT id FROM events WHERE id=$1 FOR UPDATE").bind(event_id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        let existing = sqlx::query(
            "SELECT i.id, i.name, COALESCE((SELECT sum(r.amount) FROM payment_records r WHERE r.installment_id=i.id AND r.status IN ('confirmed','submitted')),0)::bigint AS locked,
                    EXISTS(SELECT 1 FROM payment_records r WHERE r.installment_id=i.id) AS has_records
             FROM payment_installments i WHERE i.event_id=$1",
        )
        .bind(event_id).fetch_all(&mut *tx).await.map_err(db_error)?;
        for row in &existing {
            let id: Uuid = row.get("id");
            let name: String = row.get("name");
            let locked: i64 = row.get("locked");
            match lines.iter().find(|l| l.id == Some(id)) {
                None if row.get::<bool, _>("has_records") => return Err(EventError::Validation(format!("Đợt \"{name}\" đã có ghi nhận thanh toán – không xóa được"))),
                Some(l) if l.amount < locked => return Err(EventError::Validation(format!("Đợt \"{name}\": số tiền không được nhỏ hơn số đã thu / đang chờ xác nhận ({})", vnd(locked)))),
                _ => {}
            }
        }
        if lines.iter().any(|l| l.id.is_some_and(|id| !existing.iter().any(|r| r.get::<Uuid, _>("id") == id))) {
            return Err(EventError::Validation("Đợt thanh toán không thuộc sự kiện này".into()));
        }
        let keep: Vec<Uuid> = lines.iter().filter_map(|l| l.id).collect();
        sqlx::query("DELETE FROM payment_installments WHERE event_id=$1 AND NOT (id = ANY($2))").bind(event_id).bind(&keep).execute(&mut *tx).await.map_err(db_error)?;
        for (i, line) in lines.iter().enumerate() {
            let no = (i + 1) as i16;
            let id: Uuid = match line.id {
                Some(id) => {
                    sqlx::query("UPDATE payment_installments SET installment_no=$2, name=$3, amount=$4, due_date=$5, change_request_id=$6, updated_at=now() WHERE id=$1")
                        .bind(id).bind(no).bind(&line.name).bind(line.amount).bind(line.due_date).bind(line.change_request_id)
                        .execute(&mut *tx).await.map_err(db_error)?;
                    id
                }
                None => sqlx::query_scalar("INSERT INTO payment_installments(event_id, installment_no, name, amount, due_date, change_request_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id")
                    .bind(event_id).bind(no).bind(&line.name).bind(line.amount).bind(line.due_date).bind(line.change_request_id)
                    .fetch_one(&mut *tx).await.map_err(db_error)?,
            };
            refresh(&mut tx, id, Some(actor), None).await?;
        }
        tx.commit().await.map_err(|e| match db_error(e) {
            EventError::Conflict => EventError::Validation("Mỗi yêu cầu thay đổi chỉ gắn một đợt phát sinh".into()),
            other => other,
        })
    }

    pub(super) async fn insert_payment(&self, installment_id: Uuid, actor: Uuid, p: CleanPayment, outbox: Outbox<'_, PaymentRecord>) -> Result<PaymentRecord, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        if let Some(key) = p.idempotency_key {
            if let Some(row) = sqlx::query("SELECT * FROM payment_records WHERE idempotency_key=$1").bind(key).fetch_optional(&mut *tx).await.map_err(db_error)? {
                let existing = record_row(&row);
                return if existing.installment_id == installment_id && existing.recorded_by == actor { Ok(existing) } else { Err(EventError::Conflict) };
            }
        }
        let inst = sqlx::query("SELECT * FROM payment_installments WHERE id=$1 FOR UPDATE").bind(installment_id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        let inst = installment_row(&inst);
        let open: i64 = sqlx::query_scalar("SELECT COALESCE(sum(amount),0)::bigint FROM payment_records WHERE installment_id=$1 AND status IN ('confirmed','submitted')")
            .bind(installment_id).fetch_one(&mut *tx).await.map_err(db_error)?;
        let left = inst.amount - open;
        if left <= 0 {
            return Err(EventError::Locked("Đợt đã thu đủ hoặc đang chờ Kế toán xác nhận đủ số tiền".into()));
        }
        if p.amount > left {
            return Err(EventError::Validation(format!("Số tiền vượt số còn phải thu của đợt ({})", vnd(left))));
        }
        let row = sqlx::query(
            "INSERT INTO payment_records(installment_id, event_id, amount, paid_at, payment_method, note, evidence_file_id, recorded_by, idempotency_key)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *",
        )
        .bind(installment_id).bind(inst.event_id).bind(p.amount).bind(p.paid_at).bind(&p.payment_method).bind(&p.note).bind(p.evidence_file_id).bind(actor).bind(p.idempotency_key)
        .fetch_one(&mut *tx).await.map_err(db_error)?;
        let saved = record_row(&row);
        refresh(&mut tx, installment_id, Some(actor), None).await?;
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    /// Kế toán xác nhận (confirm) / từ chối (lý do, 12b số thực nhận); khoản không còn chờ ⇒ Locked
    pub(super) async fn decide_payment(&self, id: Uuid, actor: Uuid, confirm: bool, reason: Option<String>, received: Option<i64>, outbox: Outbox<'_, PaymentRecord>) -> Result<PaymentRecord, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let current = sqlx::query("SELECT * FROM payment_records WHERE id=$1 FOR UPDATE").bind(id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        let current = record_row(&current);
        if current.status != "submitted" {
            return Err(EventError::Locked("Khoản thanh toán không ở trạng thái chờ xác nhận".into()));
        }
        let row = sqlx::query("UPDATE payment_records SET status=$2, reject_reason=$3, received_amount=$4, confirmed_by=$5, confirmed_at=now(), updated_at=now() WHERE id=$1 RETURNING *")
            .bind(id).bind(if confirm { "confirmed" } else { "rejected" }).bind(&reason).bind(received).bind(actor)
            .fetch_one(&mut *tx).await.map_err(db_error)?;
        let saved = record_row(&row);
        refresh(&mut tx, saved.installment_id, Some(actor), None).await?;
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    pub(super) async fn pending_payments(&self, limit: i64) -> Result<Vec<PendingPayment>, EventError> {
        let rows = sqlx::query(
            "SELECT r.*, e.name AS event_name, e.event_code, i.installment_no, i.name AS installment_name, i.amount AS installment_amount
             FROM payment_records r JOIN payment_installments i ON i.id=r.installment_id JOIN events e ON e.id=r.event_id
             WHERE r.status='submitted' ORDER BY r.created_at LIMIT $1",
        )
        .bind(limit).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows
            .iter()
            .map(|r| PendingPayment {
                record: record_row(r),
                event_name: r.get("event_name"),
                event_code: r.get("event_code"),
                installment_no: r.get("installment_no"),
                installment_name: r.get("installment_name"),
                installment_amount: r.get("installment_amount"),
            })
            .collect())
    }

    /// 3a5: QLSK ghi kết quả trao đổi với khách (lịch sử của đợt)
    pub(super) async fn add_installment_note(&self, id: Uuid, actor: Uuid, note: &str) -> Result<Installment, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let saved = refresh(&mut tx, id, Some(actor), Some(note)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    /// Q-T402-5: khách đã gửi chứng từ cho đợt
    pub(super) async fn set_customer_proof(&self, id: Uuid, file_id: Uuid, outbox: Outbox<'_, Installment>) -> Result<Installment, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let row = sqlx::query("UPDATE payment_installments SET customer_proof_at=now(), customer_proof_file_id=$2, updated_at=now() WHERE id=$1 RETURNING *")
            .bind(id).bind(file_id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        let saved = installment_row(&row);
        history(&mut tx, id, &saved.status, &saved.status, None, Some("Khách đã gửi chứng từ – chờ ghi nhận")).await?;
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    /// Job: đợt quá hạn (hạn < hôm nay, chưa thu đủ, không có khoản chờ xác nhận) chưa báo cho hạn hiện tại
    pub(super) async fn overdue_installments(&self, limit: i64) -> Result<Vec<OverdueInstallment>, EventError> {
        let rows = sqlx::query(
            "SELECT i.id, i.event_id, e.name AS event_name, e.event_manager_id, e.customer_user_id, i.name, i.amount, i.paid_amount, i.due_date
             FROM payment_installments i JOIN events e ON e.id=i.event_id
             WHERE i.due_date < $1 AND i.status IN ('pending','rejected','overdue') AND e.status <> 'cancelled'
               AND (i.overdue_notified_for IS DISTINCT FROM i.due_date)
             ORDER BY i.due_date LIMIT $2",
        )
        .bind(vn_today()).bind(limit).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows
            .iter()
            .map(|r| OverdueInstallment {
                id: r.get("id"),
                event_id: r.get("event_id"),
                event_name: r.get("event_name"),
                event_manager_id: r.get("event_manager_id"),
                customer_user_id: r.get("customer_user_id"),
                name: r.get("name"),
                amount: r.get("amount"),
                paid_amount: r.get("paid_amount"),
                due_date: r.get("due_date"),
            })
            .collect())
    }

    /// Đánh dấu đã báo quá hạn cho hạn hiện tại (đúng 1 lần – Q-T402-4) + chuyển trạng thái; false nếu lượt khác đã báo
    pub(super) async fn mark_installment_overdue(&self, item: &OverdueInstallment, outbox: Outbox<'_, OverdueInstallment>) -> Result<bool, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let claimed = sqlx::query("UPDATE payment_installments SET overdue_notified_for=due_date WHERE id=$1 AND due_date=$2 AND overdue_notified_for IS DISTINCT FROM due_date")
            .bind(item.id).bind(item.due_date).execute(&mut *tx).await.map_err(db_error)?.rows_affected();
        if claimed == 0 {
            return Ok(false);
        }
        refresh(&mut tx, item.id, None, None).await?;
        write_outbox(&mut tx, &outbox(item)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(true)
    }
}
