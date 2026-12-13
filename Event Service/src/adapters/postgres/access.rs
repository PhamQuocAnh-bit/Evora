use super::*;

impl PgEventRepository {
    pub(super) async fn can_view_event(&self, id: Uuid, u: Uuid) -> Result<bool, EventError> {
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM events e WHERE e.id=$1 AND (e.event_manager_id=$2 OR EXISTS(SELECT 1 FROM event_members m WHERE m.event_id=e.id AND m.user_id=$2) OR EXISTS(SELECT 1 FROM task_assignees ta JOIN event_tasks t ON t.id=ta.task_id WHERE t.event_id=e.id AND ta.user_id=$2) OR e.customer_user_id=$2))").bind(id).bind(u).fetch_one(&self.pool).await.map_err(db_error)
    }

    pub(super) async fn can_view_request(&self, id: Uuid, u: Uuid) -> Result<bool, EventError> {
        sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM event_requests r WHERE r.id=$1 AND (r.requester_user_id=$2 OR r.customer_id=$2 OR r.received_by=$2 OR r.assigned_manager_id=$2 OR EXISTS(SELECT 1 FROM events e WHERE e.event_request_id=r.id AND e.event_manager_id=$2)))",
        )
        .bind(id)
        .bind(u)
        .fetch_one(&self.pool)
        .await
        .map_err(db_error)
    }

    pub(super) async fn is_task_assignee(&self, id: Uuid, u: Uuid) -> Result<bool, EventError> {
        sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM task_assignees WHERE task_id=$1 AND user_id=$2)",
        )
        .bind(id)
        .bind(u)
        .fetch_one(&self.pool)
        .await
        .map_err(db_error)
    }

    pub(super) async fn event_manager(&self, id: Uuid) -> Result<Uuid, EventError> {
        sqlx::query_scalar("SELECT event_manager_id FROM events WHERE id=$1")
            .bind(id)
            .fetch_one(&self.pool)
            .await
            .map_err(db_error)
    }

    pub(super) async fn task_event(&self, id: Uuid) -> Result<Uuid, EventError> {
        sqlx::query_scalar("SELECT event_id FROM event_tasks WHERE id=$1")
            .bind(id)
            .fetch_one(&self.pool)
            .await
            .map_err(db_error)
    }

    pub(super) async fn request_manager(&self, id: Uuid) -> Result<Option<Uuid>, EventError> {
        sqlx::query_scalar("SELECT assigned_manager_id FROM event_requests WHERE id=$1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_error)?
            .ok_or(EventError::NotFound)
    }

    pub(super) async fn quotation_request(&self, id: Uuid) -> Result<Uuid, EventError> {
        sqlx::query_scalar("SELECT event_request_id FROM quotations WHERE id=$1")
            .bind(id)
            .fetch_one(&self.pool)
            .await
            .map_err(db_error)
    }

    pub(super) async fn quotation_status(&self, id: Uuid) -> Result<QuotationStatus, EventError> {
        let s: String = sqlx::query_scalar("SELECT status FROM quotations WHERE id=$1")
            .bind(id)
            .fetch_one(&self.pool)
            .await
            .map_err(db_error)?;
        Ok(quote_status(&s))
    }
}
