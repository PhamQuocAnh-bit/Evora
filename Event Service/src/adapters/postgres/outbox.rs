//! Outbox (T-310): ghi sự kiện trong giao dịch nghiệp vụ; tiến trình nền lấy theo lô và đánh dấu kết quả gửi.

use sqlx::{Postgres, Transaction};

use super::*;

/// Ghi các sự kiện outbox vào giao dịch đang mở (gọi ngay trước `tx.commit()`). Sự kiện rỗng bị bỏ qua.
pub(super) async fn write_outbox(tx: &mut Transaction<'_, Postgres>, events: &[OutboxEvent]) -> Result<(), EventError> {
    for event in events.iter().filter(|e| !e.is_empty()) {
        sqlx::query("INSERT INTO outbox_events (event_type, aggregate_type, aggregate_id, payload) VALUES ($1, $2, $3, $4)")
            .bind(event.event_type)
            .bind(event.aggregate_type)
            .bind(event.aggregate_id)
            .bind(event.payload())
            .execute(&mut **tx)
            .await
            .map_err(db_error)?;
    }
    Ok(())
}

#[async_trait::async_trait]
impl crate::ports::OutboxStore for PgEventRepository {
    /// Lấy một lô sự kiện đến hạn gửi; đẩy hạn trước 2 phút để bản chạy song song (nếu có) không lấy trùng
    async fn due_outbox(&self, limit: i64) -> Result<Vec<PendingOutbox>, EventError> {
        let rows = sqlx::query(
            "UPDATE outbox_events SET next_attempt_at = now() + interval '2 minutes' WHERE id IN ( \
               SELECT id FROM outbox_events WHERE status = 'pending' AND next_attempt_at <= now() \
               ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED) \
             RETURNING id, event_type, aggregate_type, aggregate_id, payload, attempts, created_at",
        )
        .bind(limit)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;
        let mut list: Vec<PendingOutbox> = rows
            .iter()
            .map(|r| PendingOutbox {
                id: r.get("id"),
                event_type: r.get("event_type"),
                aggregate_type: r.get("aggregate_type"),
                aggregate_id: r.get("aggregate_id"),
                payload: r.get("payload"),
                attempts: r.get("attempts"),
                created_at: r.get("created_at"),
            })
            .collect();
        // RETURNING không giữ thứ tự của truy vấn con – gửi theo thứ tự phát sinh
        list.sort_by_key(|e| e.created_at);
        Ok(list)
    }

    async fn outbox_sent(&self, id: Uuid) -> Result<(), EventError> {
        sqlx::query("UPDATE outbox_events SET status = 'sent', sent_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = $1 AND status = 'pending'")
            .bind(id)
            .execute(&self.pool)
            .await
            .map(|_| ())
            .map_err(db_error)
    }

    async fn outbox_failed(&self, id: Uuid, error: &str, give_up: bool, retry_minutes: i64) -> Result<(), EventError> {
        sqlx::query(
            "UPDATE outbox_events SET attempts = attempts + 1, last_error = left($2, 1000), \
             status = CASE WHEN $3 THEN 'failed' ELSE 'pending' END, \
             next_attempt_at = now() + make_interval(mins => $4::int) WHERE id = $1 AND status = 'pending'",
        )
        .bind(id)
        .bind(error)
        .bind(give_up)
        .bind(retry_minutes as i32)
        .execute(&self.pool)
        .await
        .map(|_| ())
        .map_err(db_error)
    }
}
