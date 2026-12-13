//! UC-06 luồng 7a (T-004): đánh dấu báo giá hết hiệu lực ở máy chủ.
//!
//! An toàn khi chạy song song (job nhiều instance + kiểm tra trước thao tác):
//! - `FOR UPDATE SKIP LOCKED`: báo giá đang bị giao dịch khác giữ thì bỏ qua, không chờ;
//! - `UPDATE … WHERE status='sent'` / `WHERE status='awaiting_customer'`: chỉ một giao dịch đổi được,
//!   lần chạy sau không còn dòng khớp nên không ghi lịch sử trùng;
//! - job nền giữ thêm advisory lock giao dịch: hai job chạy cùng lúc thì job sau bỏ lượt.

use super::*;
use chrono::NaiveDate;
use sqlx::{Postgres, Transaction};

/// Khóa advisory cho job quét báo giá hết hạn (hằng số riêng của Evora)
const EXPIRY_JOB_LOCK: i64 = 0x4556_4f52_4101;

/// Lịch sử trạng thái do hệ thống ghi (actor NULL)
async fn system_history(tx: &mut Transaction<'_, Postgres>, entity: &str, id: Uuid, old: &str, new: &str) -> Result<(), EventError> {
    sqlx::query("INSERT INTO status_histories(entity_type,entity_id,old_status,new_status,actor_id,note) VALUES($1,$2,$3,$4,NULL,$5)")
        .bind(entity)
        .bind(id)
        .bind(old)
        .bind(new)
        .bind(QUOTATION_EXPIRED_NOTE)
        .execute(&mut **tx)
        .await
        .map(|_| ())
        .map_err(db_error)
}

impl PgEventRepository {
    pub(super) async fn expire_quotations(&self, today: NaiveDate, scope: ExpireScope, outbox: Outbox<'_, ExpiredQuotation>) -> Result<Vec<ExpiredQuotation>, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let (request, quotation, limit) = match scope {
            ExpireScope::All { limit } => {
                let locked: bool = sqlx::query_scalar("SELECT pg_try_advisory_xact_lock($1)").bind(EXPIRY_JOB_LOCK).fetch_one(&mut *tx).await.map_err(db_error)?;
                if !locked {
                    return Ok(vec![]);
                }
                (None, None, limit.clamp(1, 1000))
            }
            ExpireScope::Request(id) => (Some(vec![id]), None, 1000),
            ExpireScope::Requests(ids) => (Some(ids), None, 1000),
            ExpireScope::Quotation(id) => (None, Some(id), 1),
        };
        let candidates = sqlx::query(
            "SELECT id, event_request_id, quotation_code, created_by FROM quotations
             WHERE status='sent' AND valid_until < $1 AND ($2::uuid[] IS NULL OR event_request_id = ANY($2)) AND ($3::uuid IS NULL OR id=$3)
             ORDER BY valid_until, id LIMIT $4 FOR UPDATE SKIP LOCKED",
        )
        .bind(today)
        .bind(request)
        .bind(quotation)
        .bind(limit)
        .fetch_all(&mut *tx)
        .await
        .map_err(db_error)?;

        let mut expired = Vec::with_capacity(candidates.len());
        for row in candidates {
            let id: Uuid = row.get("id");
            let request_id: Uuid = row.get("event_request_id");
            let changed = sqlx::query("UPDATE quotations SET status='expired', updated_at=now() WHERE id=$1 AND status='sent'")
                .bind(id)
                .execute(&mut *tx)
                .await
                .map_err(db_error)?
                .rows_affected();
            if changed == 0 {
                continue;
            }
            system_history(&mut tx, "quotation", id, "sent", "expired").await?;

            let latest: Option<Uuid> = sqlx::query_scalar("SELECT id FROM quotations WHERE event_request_id=$1 ORDER BY version DESC LIMIT 1")
                .bind(request_id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(db_error)?;
            let current: String = sqlx::query_scalar("SELECT status FROM event_requests WHERE id=$1 FOR UPDATE").bind(request_id).fetch_one(&mut *tx).await.map_err(db_error)?;
            let mut request_moved = false;
            if let Some(next) = request_after_expiry(latest == Some(id), &req_status(&current)) {
                // Khóa theo trạng thái: chỉ đổi khi hồ sơ vẫn đang chờ khách phản hồi
                request_moved = sqlx::query("UPDATE event_requests SET status=$2, updated_at=now() WHERE id=$1 AND status='awaiting_customer'")
                    .bind(request_id)
                    .bind(next.as_str())
                    .execute(&mut *tx)
                    .await
                    .map_err(db_error)?
                    .rows_affected()
                    == 1;
                if request_moved {
                    system_history(&mut tx, "event_request", request_id, &current, next.as_str()).await?;
                }
            }
            let people = sqlx::query("SELECT assigned_manager_id, received_by FROM event_requests WHERE id=$1").bind(request_id).fetch_one(&mut *tx).await.map_err(db_error)?;
            let item = ExpiredQuotation {
                quotation_id: id,
                request_id,
                quotation_code: row.get("quotation_code"),
                created_by: row.get("created_by"),
                request_moved,
                assigned_manager_id: people.get("assigned_manager_id"),
                received_by: people.get("received_by"),
            };
            write_outbox(&mut tx, &outbox(&item)).await?;
            expired.push(item);
        }
        tx.commit().await.map_err(db_error)?;
        Ok(expired)
    }
}
