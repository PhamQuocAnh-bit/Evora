use super::*;

impl PgEventRepository {
    pub(super) async fn create_request(
        &self,
        i: CreateRequest,
        actor: Option<Uuid>,
        outbox: Outbox<'_, EventRequest>,
    ) -> Result<EventRequest, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let is_customer_submission = i.source.as_deref().unwrap_or("website") == "website";
        let r=sqlx::query("INSERT INTO event_requests(customer_id,requester_user_id,received_by,requester_name,requester_email,requester_phone,event_type,expected_start_time,expected_location,guest_count,expected_budget,special_requirements,source) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *")
            .bind(i.customer_id).bind(actor.filter(|_| is_customer_submission)).bind(actor.filter(|_| !is_customer_submission && i.customer_id.is_some())).bind(i.requester_name).bind(i.requester_email).bind(i.requester_phone).bind(i.event_type).bind(i.expected_start_time).bind(i.expected_location).bind(i.guest_count).bind(i.expected_budget).bind(i.special_requirements).bind(i.source.unwrap_or_else(||"website".into())).fetch_one(&mut *tx).await.map_err(db_error)?;
        let result = request_row(r);
        sqlx::query("INSERT INTO status_histories(entity_type,entity_id,new_status,actor_id) VALUES('event_request',$1,'new',$2)").bind(result.id).bind(actor).execute(&mut *tx).await.map_err(db_error)?;
        write_outbox(&mut tx, &outbox(&result)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(result)
    }

    pub(super) async fn get_request(&self, id: Uuid) -> Result<EventRequest, EventError> {
        Ok(request_row(
            sqlx::query(&format!("{REQUEST_SELECT} WHERE id=$1"))
                .bind(id)
                .fetch_one(&self.pool)
                .await
                .map_err(db_error)?,
        ))
    }

    pub(super) async fn list_requests(
        &self,
        c: RequestScope,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<EventRequest>, EventError> {
        let rows = if let RequestScope::Handler(id) = c {
            sqlx::query("SELECT r.* FROM event_requests r WHERE r.status='new' OR r.received_by=$1 OR r.assigned_manager_id=$1 OR EXISTS(SELECT 1 FROM events e WHERE e.event_request_id=r.id AND e.event_manager_id=$1) ORDER BY r.created_at DESC LIMIT $2 OFFSET $3")
                .bind(id).bind(limit).bind(offset).fetch_all(&self.pool).await.map_err(db_error)?
        } else if let RequestScope::Customer(id) = c {
            sqlx::query(&format!("{REQUEST_SELECT} WHERE requester_user_id=$1 OR customer_id=$1 ORDER BY created_at DESC LIMIT $2 OFFSET $3")).bind(id).bind(limit).bind(offset).fetch_all(&self.pool).await.map_err(db_error)?
        } else {
            sqlx::query(&format!(
                "{REQUEST_SELECT} ORDER BY created_at DESC LIMIT $1 OFFSET $2"
            ))
            .bind(limit)
            .bind(offset)
            .fetch_all(&self.pool)
            .await
            .map_err(db_error)?
        };
        Ok(rows.into_iter().map(request_row).collect())
    }

    pub(super) async fn set_request_status(
        &self,
        id: Uuid,
        actor: Uuid,
        i: RequestTransition,
        outbox: Outbox<'_, EventRequest>,
    ) -> Result<EventRequest, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let old: String =
            sqlx::query_scalar("SELECT status FROM event_requests WHERE id=$1 FOR UPDATE")
                .bind(id)
                .fetch_one(&mut *tx)
                .await
                .map_err(db_error)?;
        // Người khác đã đổi trạng thái giữa lúc kiểm tra và lúc ghi (vd. hai CSKH cùng bấm Tiếp nhận)
        if i.expected.as_ref().is_some_and(|expected| expected.as_str() != old) {
            return Err(EventError::Conflict);
        }
        let r=sqlx::query("UPDATE event_requests SET status=$2,received_by=CASE WHEN $2 IN ('received','consulting') AND received_by IS NULL THEN $3 ELSE received_by END,assigned_manager_id=CASE WHEN $2 IN ('assigned_to_manager','awaiting_quotation','accepted') THEN COALESCE($4,assigned_manager_id) ELSE assigned_manager_id END,customer_id=COALESCE($5,customer_id),status_reason=CASE WHEN $2 IN ('closed','rejected') THEN $6 ELSE NULL END,closed_by=CASE WHEN $2 IN ('closed','rejected') THEN $3 ELSE NULL END,updated_at=now() WHERE id=$1 RETURNING *").bind(id).bind(i.status.as_str()).bind(actor).bind(i.assigned_manager_id).bind(i.customer_id).bind(&i.note).fetch_one(&mut *tx).await.map_err(db_error)?;
        sqlx::query("INSERT INTO status_histories(entity_type,entity_id,old_status,new_status,actor_id,note) VALUES('event_request',$1,$2,$3,$4,$5)").bind(id).bind(old).bind(i.status.as_str()).bind(actor).bind(i.note).execute(&mut *tx).await.map_err(db_error)?;
        // Từ chối hồ sơ: báo giá khách đã chấp nhận không còn giá trị ⇒ "Hết hiệu lực" (không tính là chốt được)
        if i.status == RequestStatus::Rejected {
            let closed: Vec<Uuid> = sqlx::query_scalar("UPDATE quotations SET status='expired',updated_at=now() WHERE event_request_id=$1 AND status='accepted' RETURNING id").bind(id).fetch_all(&mut *tx).await.map_err(db_error)?;
            for quotation in closed {
                sqlx::query("INSERT INTO status_histories(entity_type,entity_id,old_status,new_status,actor_id,note) VALUES('quotation',$1,'accepted','expired',$2,'Hồ sơ bị Quản lý từ chối')").bind(quotation).bind(actor).execute(&mut *tx).await.map_err(db_error)?;
            }
        }
        let updated = request_row(r);
        write_outbox(&mut tx, &outbox(&updated)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(updated)
    }

    pub(super) async fn add_consultation(
        &self,
        id: Uuid,
        actor: Uuid,
        i: CreateConsultation,
    ) -> Result<Consultation, EventError> {
        let r=sqlx::query("INSERT INTO consultation_logs(event_request_id,staff_id,content,customer_feedback,next_action,next_follow_up_at,status_after) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *").bind(id).bind(actor).bind(i.content).bind(i.customer_feedback).bind(i.next_action).bind(i.next_follow_up_at).bind(i.status_after.map(|s|s.as_str())).fetch_one(&self.pool).await.map_err(db_error)?;
        Ok(consultation_row(r))
    }

    pub(super) async fn list_consultations(
        &self,
        id: Uuid,
    ) -> Result<Vec<Consultation>, EventError> {
        let rows = sqlx::query(
            "SELECT * FROM consultation_logs WHERE event_request_id=$1 ORDER BY created_at DESC",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;
        Ok(rows.into_iter().map(consultation_row).collect())
    }

    pub(super) async fn list_evaluations(
        &self,
        id: Uuid,
    ) -> Result<Vec<RequestEvaluation>, EventError> {
        let rows = sqlx::query(
            "SELECT * FROM request_evaluations WHERE event_request_id=$1 AND NOT is_draft ORDER BY created_at DESC",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;
        Ok(rows.into_iter().map(evaluation_row).collect())
    }
}
