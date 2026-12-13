use super::*;

impl PgEventRepository {
    pub(super) async fn create_event(
        &self,
        request_id: Uuid,
        quotation_id: Uuid,
        actor: Uuid,
        i: CreateEvent,
        outbox: Outbox<'_, Event>,
    ) -> Result<Event, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let q=sqlx::query("SELECT q.customer_id,q.total_amount,q.status,q.event_request_id,r.event_type,r.expected_start_time,r.expected_location,r.guest_count,r.requester_name,r.requester_email,r.requester_phone,r.requester_user_id FROM quotations q JOIN event_requests r ON r.id=q.event_request_id WHERE q.id=$1 FOR UPDATE OF q,r").bind(quotation_id).fetch_one(&mut *tx).await.map_err(db_error)?;
        if q.get::<String, _>("status") != "accepted"
            || q.get::<Uuid, _>("event_request_id") != request_id
        {
            return Err(EventError::Conflict);
        }
        let customer: Option<Uuid> = q.get("customer_id");
        // Sales/CSKH tạo hộ khách có tài khoản: yêu cầu chỉ có customer_id ⇒ sự kiện vẫn thuộc khách đó (FR-21)
        let customer_user: Option<Uuid> = q.get::<Option<Uuid>, _>("requester_user_id").or(customer);
        let start = i.start_time.or(q.get("expected_start_time"));
        let code = format!(
            "EV-{}",
            Uuid::new_v4().simple().to_string()[..12].to_uppercase()
        );
        let manager = i.event_manager_id.unwrap_or(actor);
        let r=sqlx::query("INSERT INTO events(customer_id,customer_user_id,event_request_id,quotation_id,event_manager_id,event_code,name,event_type,start_time,end_time,location,guest_count,budget,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'new') RETURNING *").bind(customer).bind(customer_user).bind(request_id).bind(quotation_id).bind(manager).bind(code).bind(i.name).bind(q.get::<String,_>("event_type")).bind(start).bind(i.end_time).bind(i.location.or(q.get("expected_location"))).bind(i.guest_count.or(q.get("guest_count"))).bind(i.budget.or(q.get("total_amount"))).fetch_one(&mut *tx).await.map_err(db_error)?;
        let id: Uuid = r.get("id");
        sqlx::query(
            "UPDATE event_requests SET status='event_created',updated_at=now() WHERE id=$1 AND status='approved'",
        )
        .bind(request_id)
        .execute(&mut *tx)
        .await
        .map_err(db_error)?;
        sqlx::query("INSERT INTO status_histories(entity_type,entity_id,old_status,new_status,actor_id) VALUES('event_request',$1,'approved','event_created',$2)")
            .bind(request_id).bind(actor).execute(&mut *tx).await.map_err(db_error)?;
        sqlx::query("INSERT INTO event_members(event_id,user_id,role_in_event,added_by) VALUES($1,$2,'event_manager',$2) ON CONFLICT DO NOTHING").bind(id).bind(manager).execute(&mut *tx).await.map_err(db_error)?;
        sqlx::query("INSERT INTO event_customer_snapshots(event_id,customer_name,email,phone) VALUES($1,$2,$3,$4)").bind(id).bind(q.get::<String,_>("requester_name")).bind(q.get::<String,_>("requester_email")).bind(q.get::<String,_>("requester_phone")).execute(&mut *tx).await.map_err(db_error)?;
        sqlx::query("INSERT INTO status_histories(entity_type,entity_id,new_status,actor_id) VALUES('event',$1,'new',$2)").bind(id).bind(actor).execute(&mut *tx).await.map_err(db_error)?;
        let saved = event_row(r);
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    pub(super) async fn get_event(&self, id: Uuid) -> Result<Event, EventError> {
        Ok(event_row(
            sqlx::query(&format!("{EVENT_SELECT} WHERE id=$1"))
                .bind(id)
                .fetch_one(&self.pool)
                .await
                .map_err(db_error)?,
        ))
    }

    pub(super) async fn update_event(
        &self,
        id: Uuid,
        actor: Uuid,
        i: UpdateEvent,
    ) -> Result<Event, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let changes = serde_json::to_value(&i).map_err(|_| EventError::Internal)?;
        let r=sqlx::query("UPDATE events SET name=COALESCE($2,name),start_time=COALESCE($3,start_time),end_time=COALESCE($4,end_time),location=COALESCE($5,location),guest_count=COALESCE($6,guest_count),budget=COALESCE($7,budget),updated_at=now() WHERE id=$1 RETURNING *")
            .bind(id).bind(&i.name).bind(i.start_time).bind(i.end_time).bind(&i.location).bind(i.guest_count).bind(i.budget).fetch_one(&mut *tx).await.map_err(db_error)?;
        sqlx::query("INSERT INTO event_change_logs(event_id,changed_by,changes) VALUES($1,$2,$3)")
            .bind(id)
            .bind(actor)
            .bind(changes)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?;
        tx.commit().await.map_err(db_error)?;
        Ok(event_row(r))
    }

    pub(super) async fn list_events(
        &self,
        c: Option<Uuid>,
        m: Option<Uuid>,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<Event>, EventError> {
        let rows=sqlx::query("SELECT DISTINCT e.*, ARRAY(SELECT m.user_id FROM event_members m WHERE m.event_id=e.id ORDER BY m.user_id) AS member_ids FROM events e LEFT JOIN event_members em ON em.event_id=e.id LEFT JOIN task_assignees ta ON ta.task_id IN (SELECT id FROM event_tasks WHERE event_id=e.id) WHERE ($1::uuid IS NULL OR e.customer_user_id=$1) AND ($2::uuid IS NULL OR em.user_id=$2 OR ta.user_id=$2 OR e.event_manager_id=$2) ORDER BY e.created_at DESC LIMIT $3 OFFSET $4").bind(c).bind(m).bind(limit).bind(offset).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.into_iter().map(event_row).collect())
    }

    pub(super) async fn transition_event(
        &self,
        id: Uuid,
        actor: Uuid,
        i: EventTransition,
        outbox: Outbox<'_, Event>,
    ) -> Result<Event, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let old: String = sqlx::query_scalar("SELECT status FROM events WHERE id=$1 FOR UPDATE")
            .bind(id)
            .fetch_one(&mut *tx)
            .await
            .map_err(db_error)?;
        if i.expected.as_ref().is_some_and(|expected| expected.as_str() != old) {
            return Err(EventError::Conflict);
        }
        let r = sqlx::query("UPDATE events SET status=$2,status_reason=CASE WHEN $2 IN ('cancelled','paused') THEN $3 ELSE NULL END,closed_by=CASE WHEN $2 IN ('cancelled','paused') THEN $4 ELSE NULL END,updated_at=now() WHERE id=$1 RETURNING *")
            .bind(id)
            .bind(i.status.as_str())
            .bind(&i.note)
            .bind(actor)
            .fetch_one(&mut *tx)
            .await
            .map_err(db_error)?;
        sqlx::query("INSERT INTO status_histories(entity_type,entity_id,old_status,new_status,actor_id,note) VALUES('event',$1,$2,$3,$4,$5)").bind(id).bind(old).bind(i.status.as_str()).bind(actor).bind(i.note).execute(&mut *tx).await.map_err(db_error)?;
        let saved = event_row(r);
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    pub(super) async fn add_member(
        &self,
        id: Uuid,
        actor: Uuid,
        i: AddMember,
    ) -> Result<(), EventError> {
        sqlx::query("INSERT INTO event_members(event_id,user_id,role_in_event,project_role,added_by) VALUES($1,$2,COALESCE($3,'member'),NULLIF(trim($5),''),$4) ON CONFLICT(event_id,user_id) DO NOTHING").bind(id).bind(i.user_id).bind(i.role_in_event).bind(actor).bind(i.project_role).execute(&self.pool).await.map_err(db_error)?;
        Ok(())
    }
}
