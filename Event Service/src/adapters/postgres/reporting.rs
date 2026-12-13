use super::*;

impl PgEventRepository {
    pub(super) async fn record_cost(
        &self,
        id: Uuid,
        actor: Uuid,
        i: RecordCost,
    ) -> Result<EventCost, EventError> {
        let r=sqlx::query("INSERT INTO event_costs(event_id,recorded_by,cost_name,cost_type,amount,note) VALUES($1,$2,$3,$4,$5,$6) RETURNING *").bind(id).bind(actor).bind(i.cost_name).bind(i.cost_type).bind(i.amount).bind(i.note).fetch_one(&self.pool).await.map_err(db_error)?;
        Ok(super::operations::cost_row(&r))
    }

    pub(super) async fn list_costs(&self, id: Uuid) -> Result<Vec<EventCost>, EventError> {
        let rs = sqlx::query("SELECT * FROM event_costs WHERE event_id=$1 ORDER BY created_at")
            .bind(id)
            .fetch_all(&self.pool)
            .await
            .map_err(db_error)?;
        Ok(rs
            .into_iter()
            .map(|r| super::operations::cost_row(&r))
            .collect())
    }

    pub(super) async fn get_event_summary(&self, id: Uuid) -> Result<EventSummary, EventError> {
        let r=sqlx::query("SELECT e.id AS event_id,(SELECT count(*) FROM event_tasks WHERE event_id=e.id) AS task_total,(SELECT count(*) FROM event_tasks WHERE event_id=e.id AND status='done') AS task_done,(SELECT count(*) FROM event_tasks WHERE event_id=e.id AND status='in_progress') AS task_in_progress,(SELECT count(*) FROM event_tasks WHERE event_id=e.id AND due_date<now() AND status<>'done') AS task_overdue,(SELECT count(*) FROM event_tasks WHERE event_id=e.id AND status='issue') AS task_issue,(SELECT COALESCE(sum(amount),0)::bigint FROM event_costs WHERE event_id=e.id AND cost_type='estimated' AND status='approved') AS estimated_cost,(SELECT COALESCE(sum(amount),0)::bigint FROM event_costs WHERE event_id=e.id AND cost_type='actual' AND status='approved') AS actual_cost,(SELECT COALESCE(sum(amount),0)::bigint FROM event_costs WHERE event_id=e.id AND cost_type='extra' AND status='approved') AS extra_cost,COALESCE((SELECT q.total_amount FROM quotations q WHERE q.id=e.quotation_id),0)::bigint AS revenue FROM events e WHERE e.id=$1")
            .bind(id).fetch_one(&self.pool).await.map_err(db_error)?;
        let revenue: i64 = r.get("revenue");
        let actual: i64 = r.get("actual_cost");
        let extra: i64 = r.get("extra_cost");
        let profit = revenue
            .checked_sub(actual)
            .and_then(|value| value.checked_sub(extra))
            .ok_or(EventError::Internal)?;
        Ok(EventSummary {
            event_id: r.get("event_id"),
            task_total: r.get("task_total"),
            task_done: r.get("task_done"),
            task_in_progress: r.get("task_in_progress"),
            task_overdue: r.get("task_overdue"),
            task_issue: r.get("task_issue"),
            estimated_cost: r.get("estimated_cost"),
            actual_cost: actual,
            extra_cost: extra,
            revenue,
            profit,
        })
    }

    pub(super) async fn create_event_review(
        &self,
        id: Uuid,
        customer: Uuid,
        input: CreateEventReview,
    ) -> Result<EventReview, EventError> {
        let r=sqlx::query("INSERT INTO event_reviews(event_id,customer_user_id,rating,comment) VALUES($1,$2,$3,$4) RETURNING *")
            .bind(id).bind(customer).bind(input.rating).bind(input.comment).fetch_one(&self.pool).await.map_err(db_error)?;
        Ok(EventReview {
            id: r.get("id"),
            event_id: id,
            customer_user_id: customer,
            rating: r.get("rating"),
            comment: r.get("comment"),
            created_at: r.get("created_at"),
        })
    }

    pub(super) async fn get_event_review(
        &self,
        id: Uuid,
    ) -> Result<Option<EventReview>, EventError> {
        let r = sqlx::query("SELECT * FROM event_reviews WHERE event_id=$1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_error)?;
        Ok(r.map(|r| EventReview {
            id: r.get("id"),
            event_id: id,
            customer_user_id: r.get("customer_user_id"),
            rating: r.get("rating"),
            comment: r.get("comment"),
            created_at: r.get("created_at"),
        }))
    }
}
