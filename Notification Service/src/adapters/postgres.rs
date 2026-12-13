//! PostgreSQL `event-notification-service`

use async_trait::async_trait;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::{
    domain::{IncomingEvent, IngestOutcome, Notification, NotifyError, PendingEmail},
    ports::NotificationRepository,
};

pub struct PgNotificationRepository {
    pool: PgPool,
}
impl PgNotificationRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn db_error(error: sqlx::Error) -> NotifyError {
    tracing::error!(%error, "database error");
    NotifyError::Internal
}

/// Thông báo người dùng được xem: gửi riêng cho mình hoặc theo một quyền mình đang có
const VISIBLE: &str = "(n.recipient_id = $1 OR n.recipient_permission = ANY($2))";

#[async_trait]
impl NotificationRepository for PgNotificationRepository {
    async fn ingest(&self, event: &IncomingEvent) -> Result<IngestOutcome, NotifyError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        // Inbox chống trùng: đã có event_id ⇒ không làm gì (outbox gửi lại sau lỗi mạng)
        let inserted = sqlx::query("INSERT INTO processed_events (event_id, event_type) VALUES ($1, $2) ON CONFLICT (event_id) DO NOTHING")
            .bind(event.id)
            .bind(&event.event_type)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?
            .rows_affected();
        if inserted == 0 {
            tx.rollback().await.map_err(db_error)?;
            return Ok(IngestOutcome { created: false, notifications: 0, emails: 0 });
        }
        let mut notifications = 0;
        for spec in &event.payload.notifications {
            notifications += sqlx::query(
                "INSERT INTO notifications (source_event_id, recipient_id, recipient_permission, category, title, body, link) \
                 VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT ON CONSTRAINT notifications_source_recipient_uq DO NOTHING",
            )
            .bind(event.id)
            .bind(spec.recipient_id)
            .bind(spec.recipient_permission.as_deref().map(str::trim).filter(|p| !p.is_empty()))
            .bind(event.category_for(spec))
            .bind(spec.title.trim())
            .bind(&spec.body)
            .bind(&spec.link)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?
            .rows_affected();
        }
        let mut emails = 0;
        for email in &event.payload.emails {
            emails += sqlx::query("INSERT INTO email_logs (source_event_id, recipient_email, subject, body) VALUES ($1, $2, $3, $4)")
                .bind(event.id)
                .bind(email.to.trim().to_ascii_lowercase())
                .bind(email.subject.trim())
                .bind(&email.body)
                .execute(&mut *tx)
                .await
                .map_err(db_error)?
                .rows_affected();
        }
        tx.commit().await.map_err(db_error)?;
        Ok(IngestOutcome { created: true, notifications, emails })
    }

    async fn list(&self, user: Uuid, permissions: &[String], limit: i64) -> Result<Vec<Notification>, NotifyError> {
        let rows = sqlx::query(&format!(
            "SELECT n.id, n.category, n.title, n.body, n.link, n.created_at, (r.user_id IS NOT NULL) AS is_read \
             FROM notifications n LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = $1 \
             WHERE {VISIBLE} ORDER BY n.created_at DESC, n.id LIMIT $3"
        ))
        .bind(user)
        .bind(permissions)
        .bind(limit)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;
        Ok(rows
            .iter()
            .map(|r| Notification {
                id: r.get("id"),
                category: r.get("category"),
                title: r.get("title"),
                body: r.get("body"),
                link: r.get("link"),
                read: r.get("is_read"),
                created_at: r.get("created_at"),
            })
            .collect())
    }

    async fn unread_count(&self, user: Uuid, permissions: &[String]) -> Result<i64, NotifyError> {
        sqlx::query_scalar(&format!(
            "SELECT count(*) FROM notifications n WHERE {VISIBLE} \
             AND NOT EXISTS (SELECT 1 FROM notification_reads r WHERE r.notification_id = n.id AND r.user_id = $1)"
        ))
        .bind(user)
        .bind(permissions)
        .fetch_one(&self.pool)
        .await
        .map_err(db_error)
    }

    async fn mark_read(&self, user: Uuid, permissions: &[String], ids: &[Uuid]) -> Result<u64, NotifyError> {
        sqlx::query(&format!(
            "INSERT INTO notification_reads (notification_id, user_id) \
             SELECT n.id, $1 FROM notifications n WHERE {VISIBLE} AND (cardinality($3::uuid[]) = 0 OR n.id = ANY($3)) \
             ON CONFLICT DO NOTHING"
        ))
        .bind(user)
        .bind(permissions)
        .bind(ids)
        .execute(&self.pool)
        .await
        .map(|r| r.rows_affected())
        .map_err(db_error)
    }

    async fn due_emails(&self, limit: i64) -> Result<Vec<PendingEmail>, NotifyError> {
        // Đẩy hạn trước 5 phút để tiến trình khác (nếu chạy nhiều bản) không lấy trùng trong lúc đang gửi
        let rows = sqlx::query(
            "UPDATE email_logs SET next_attempt_at = now() + interval '5 minutes' WHERE id IN ( \
               SELECT id FROM email_logs WHERE status = 'pending' AND next_attempt_at <= now() \
               ORDER BY next_attempt_at LIMIT $1 FOR UPDATE SKIP LOCKED) \
             RETURNING id, recipient_email, subject, body, attempts",
        )
        .bind(limit)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;
        Ok(rows
            .iter()
            .map(|r| PendingEmail { id: r.get("id"), recipient_email: r.get("recipient_email"), subject: r.get("subject"), body: r.get("body"), attempts: r.get("attempts") })
            .collect())
    }

    async fn email_sent(&self, id: Uuid) -> Result<(), NotifyError> {
        sqlx::query("UPDATE email_logs SET status = 'sent', sent_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = $1 AND status = 'pending'")
            .bind(id)
            .execute(&self.pool)
            .await
            .map(|_| ())
            .map_err(db_error)
    }

    async fn email_failed(&self, id: Uuid, error: &str, give_up: bool, retry_minutes: i64) -> Result<(), NotifyError> {
        sqlx::query(
            "UPDATE email_logs SET attempts = attempts + 1, last_error = left($2, 1000), \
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
