//! T-300: tra sự kiện chứa đối tượng được gắn tệp và quan hệ của người dùng với sự kiện (File Service hỏi quyền)

use super::*;

impl PgEventRepository {
    pub(super) async fn file_target(&self, entity: FileEntity, entity_id: Uuid, u: Uuid) -> Result<Option<FileTarget>, EventError> {
        // payment (T-402): entity_id = id đợt thanh toán
        let row = sqlx::query(
            "WITH target AS (
               SELECT CASE $1
                 WHEN 'task_progress' THEN (SELECT t.event_id FROM task_progress_updates p JOIN event_tasks t ON t.id = p.task_id WHERE p.id = $2)
                 WHEN 'event_cost' THEN (SELECT event_id FROM event_costs WHERE id = $2)
                 WHEN 'event_document' THEN (SELECT id FROM events WHERE id = $2)
                 WHEN 'payment' THEN (SELECT event_id FROM payment_installments WHERE id = $2)
               END AS event_id)
             SELECT e.id, e.status,
                    COALESCE(e.event_manager_id = $3, false) AS is_manager,
                    COALESCE(e.customer_user_id = $3, false) AS is_customer,
                    (EXISTS(SELECT 1 FROM event_members m WHERE m.event_id = e.id AND m.user_id = $3)
                     OR EXISTS(SELECT 1 FROM task_assignees ta JOIN event_tasks t ON t.id = ta.task_id WHERE t.event_id = e.id AND ta.user_id = $3)) AS is_member,
                    ($1 = 'task_progress' AND EXISTS(SELECT 1 FROM task_progress_updates p JOIN task_assignees ta ON ta.task_id = p.task_id WHERE p.id = $2 AND ta.user_id = $3)) AS is_entity_assignee
             FROM target JOIN events e ON e.id = target.event_id",
        )
        .bind(entity.as_str())
        .bind(entity_id)
        .bind(u)
        .fetch_optional(&self.pool)
        .await
        .map_err(db_error)?;
        row.map(|r| -> Result<FileTarget, sqlx::Error> {
            Ok(FileTarget {
                event_id: r.try_get("id")?,
                event_status: r.try_get("status")?,
                is_manager: r.try_get("is_manager")?,
                is_customer: r.try_get("is_customer")?,
                is_member: r.try_get("is_member")?,
                is_entity_assignee: r.try_get("is_entity_assignee")?,
            })
        })
        .transpose()
        .map_err(db_error)
    }
}
