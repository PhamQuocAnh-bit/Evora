use super::*;

impl PgEventRepository {
    /// Lịch sử trạng thái (chỉ mục idx_status_histories_entity: entity_type, entity_id, created_at DESC)
    pub(super) async fn status_history(&self, entity_type: &str, entity_id: Uuid) -> Result<Vec<StatusHistory>, EventError> {
        let rows = sqlx::query(
            "SELECT id, old_status, new_status, actor_id, note, created_at FROM status_histories \
             WHERE entity_type = $1 AND entity_id = $2 ORDER BY created_at DESC LIMIT 200",
        )
        .bind(entity_type)
        .bind(entity_id)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;
        Ok(rows
            .iter()
            .map(|r| StatusHistory {
                id: r.get("id"),
                old_status: r.get("old_status"),
                new_status: r.get("new_status"),
                actor_id: r.get("actor_id"),
                note: r.get("note"),
                created_at: r.get("created_at"),
            })
            .collect())
    }
}
