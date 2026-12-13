use super::*;

/// Kết quả đánh giá v2.0 → giá trị cột feasibility cũ (giữ tương thích báo cáo/dữ liệu cũ)
fn feasibility_of(result: &str) -> &'static str {
    match result {
        "accept" => "feasible",
        "reject" => "not_feasible",
        _ => "need_more_info",
    }
}

impl PgEventRepository {
    /// UC-03: cập nhật Hồ sơ sự kiện – chỉ ghi các trường được gửi lên
    pub(super) async fn update_dossier(&self, id: Uuid, u: &DossierUpdate) -> Result<EventRequest, EventError> {
        let row = sqlx::query(
            "UPDATE event_requests SET \
               requester_name = COALESCE($2, requester_name), requester_phone = COALESCE($3, requester_phone), \
               requester_email = COALESCE($4, requester_email), customer_company = COALESCE($5, customer_company), \
               customer_address = COALESCE($6, customer_address), event_type = COALESCE($7, event_type), \
               expected_start_time = COALESCE($8, expected_start_time), expected_location = COALESCE($9, expected_location), \
               guest_count = COALESCE($10, guest_count), expected_budget = COALESCE($11, expected_budget), \
               objective = COALESCE($12, objective), concept = COALESCE($13, concept), \
               organization_format = COALESCE($14, organization_format), audience = COALESCE($15, audience), \
               program_outline = COALESCE($16, program_outline), service_groups = COALESCE($17, service_groups), \
               setup_requirements = COALESCE($18, setup_requirements), special_requirements = COALESCE($19, special_requirements), \
               constraints_note = COALESCE($20, constraints_note), \
               customer_id_number = COALESCE($21, customer_id_number), customer_birth_date = COALESCE($22, customer_birth_date), \
               customer_gender = COALESCE($23, customer_gender), customer_occupation = COALESCE($24, customer_occupation), \
               event_name = COALESCE($25, event_name), expected_duration_hours = COALESCE($26, expected_duration_hours),                request_scope = COALESCE($27, request_scope), support_areas = COALESCE($28, support_areas),                area_details = COALESCE($29, area_details), updated_at = now() \
             WHERE id = $1 RETURNING *",
        )
        .bind(id)
        .bind(&u.requester_name)
        .bind(&u.requester_phone)
        .bind(&u.requester_email)
        .bind(&u.customer_company)
        .bind(&u.customer_address)
        .bind(&u.event_type)
        .bind(u.expected_start_time)
        .bind(&u.expected_location)
        .bind(u.guest_count)
        .bind(u.expected_budget)
        .bind(&u.objective)
        .bind(&u.concept)
        .bind(&u.organization_format)
        .bind(&u.audience)
        .bind(&u.program_outline)
        .bind(&u.service_groups)
        .bind(&u.setup_requirements)
        .bind(&u.special_requirements)
        .bind(&u.constraints_note)
        .bind(&u.customer_id_number)
        .bind(u.customer_birth_date)
        .bind(&u.customer_gender)
        .bind(&u.customer_occupation)
        .bind(&u.event_name)
        .bind(u.expected_duration_hours)
        .bind(&u.request_scope)
        .bind(&u.support_areas)
        .bind(u.area_details.as_ref().map(sqlx::types::Json))
        .fetch_optional(&self.pool)
        .await
        .map_err(db_error)?
        .ok_or(EventError::NotFound)?;
        Ok(request_row(row))
    }

    /// UC-03: lưu một lần liên hệ khách hàng vào Lịch sử liên hệ/Trao đổi
    pub(super) async fn add_contact(&self, id: Uuid, actor: Uuid, c: &ContactLogInput) -> Result<Consultation, EventError> {
        let row = sqlx::query(
            "INSERT INTO consultation_logs (event_request_id, staff_id, content, contacted_at, channel, result) \
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING *",
        )
        .bind(id)
        .bind(actor)
        .bind(&c.note)
        .bind(c.contacted_at)
        .bind(&c.channel)
        .bind(&c.result)
        .fetch_one(&self.pool)
        .await
        .map_err(db_error)?;
        Ok(consultation_row(row))
    }

    /// Đã liên hệ được khách hàng ít nhất một lần (điều kiện chuyển đánh giá)
    pub(super) async fn has_reached_contact(&self, id: Uuid) -> Result<bool, EventError> {
        sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM consultation_logs WHERE event_request_id = $1 AND (result = 'reached' OR (result IS NULL AND content IS NOT NULL)))",
        )
        .bind(id)
        .fetch_one(&self.pool)
        .await
        .map_err(db_error)
    }

    pub(super) async fn evaluation_draft(&self, id: Uuid) -> Result<Option<RequestEvaluation>, EventError> {
        Ok(sqlx::query("SELECT * FROM request_evaluations WHERE event_request_id = $1 AND is_draft")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_error)?
            .map(evaluation_row))
    }

    /// UC-04 7b: lưu nháp phiếu đánh giá (mỗi hồ sơ 1 bản nháp) và chuyển hồ sơ sang "Đang đánh giá"
    pub(super) async fn save_evaluation_draft(&self, id: Uuid, actor: Uuid, e: &EvaluationInput) -> Result<RequestEvaluation, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let row = sqlx::query(
            "INSERT INTO request_evaluations (event_request_id, evaluated_by, feasibility, priority, result, scope_note, conditions, notes, risk_note, customer_requests, estimated_cost, is_draft) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true) \
             ON CONFLICT (event_request_id) WHERE is_draft DO UPDATE SET evaluated_by = EXCLUDED.evaluated_by, feasibility = EXCLUDED.feasibility, \
               priority = EXCLUDED.priority, result = EXCLUDED.result, scope_note = EXCLUDED.scope_note, conditions = EXCLUDED.conditions, \
               notes = EXCLUDED.notes, risk_note = EXCLUDED.risk_note, customer_requests = EXCLUDED.customer_requests, \
               estimated_cost = EXCLUDED.estimated_cost, updated_at = now() \
             RETURNING *",
        )
        .bind(id)
        .bind(actor)
        .bind(feasibility_of(e.result.as_deref().unwrap_or("need_customer")))
        .bind(&e.priority)
        .bind(&e.result)
        .bind(&e.scope_note)
        .bind(&e.conditions)
        .bind(&e.notes)
        .bind(&e.risk_note)
        .bind(&e.customer_requests)
        .bind(e.estimated_cost)
        .fetch_one(&mut *tx)
        .await
        .map_err(db_error)?;
        let old: String = sqlx::query_scalar("SELECT status FROM event_requests WHERE id = $1 FOR UPDATE")
            .bind(id)
            .fetch_one(&mut *tx)
            .await
            .map_err(db_error)?;
        if old == "assigned_to_manager" {
            sqlx::query("UPDATE event_requests SET status = 'evaluating', updated_at = now() WHERE id = $1")
                .bind(id)
                .execute(&mut *tx)
                .await
                .map_err(db_error)?;
            sqlx::query("INSERT INTO status_histories (entity_type, entity_id, old_status, new_status, actor_id, note) VALUES ('event_request', $1, $2, 'evaluating', $3, 'Lưu nháp đánh giá')")
                .bind(id)
                .bind(&old)
                .bind(actor)
                .execute(&mut *tx)
                .await
                .map_err(db_error)?;
        }
        tx.commit().await.map_err(db_error)?;
        Ok(evaluation_row(row))
    }

    /// UC-04: chốt kết quả đánh giá – một giao dịch: bỏ nháp, lưu phiếu, cập nhật ưu tiên + trạng thái hồ sơ, ghi lịch sử.
    /// `expected` là trạng thái use case đã kiểm tra; DB khác (người khác vừa xử lý) thì trả Conflict.
    pub(super) async fn finalize_evaluation(
        &self,
        id: Uuid,
        actor: Uuid,
        e: &EvaluationInput,
        result: &str,
        next: &RequestStatus,
        expected: &RequestStatus,
        outbox: Outbox<'_, RequestEvaluation>,
    ) -> Result<RequestEvaluation, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let old: String = sqlx::query_scalar("SELECT status FROM event_requests WHERE id = $1 FOR UPDATE")
            .bind(id)
            .fetch_one(&mut *tx)
            .await
            .map_err(db_error)?;
        if old != expected.as_str() {
            return Err(EventError::Conflict);
        }
        sqlx::query("DELETE FROM request_evaluations WHERE event_request_id = $1 AND is_draft")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?;
        let row = sqlx::query(
            "INSERT INTO request_evaluations (event_request_id, evaluated_by, feasibility, priority, result, scope_note, conditions, notes, risk_note, customer_requests, estimated_cost, conclusion, resource_note) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *",
        )
        .bind(id)
        .bind(actor)
        .bind(feasibility_of(result))
        .bind(&e.priority)
        .bind(result)
        .bind(&e.scope_note)
        .bind(&e.conditions)
        .bind(&e.notes)
        .bind(&e.risk_note)
        .bind(&e.customer_requests)
        .bind(e.estimated_cost)
        .bind(&e.conclusion)
        .bind(&e.resource_note)
        .fetch_one(&mut *tx)
        .await
        .map_err(db_error)?;
        sqlx::query("UPDATE event_requests SET status = $2, priority = COALESCE($3, priority), status_reason = $4, closed_by = CASE WHEN $4 IS NULL THEN NULL ELSE $5 END, updated_at = now() WHERE id = $1")
            .bind(id)
            .bind(next.as_str())
            .bind(&e.priority)
            // Từ chối: lý do để khách hàng xem
            .bind(if result == "reject" { e.notes.clone() } else { None })
            .bind(actor)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?;
        let note = match result {
            "reject" => format!("Từ chối: {}", e.notes.as_deref().unwrap_or_default()),
            "need_customer" => format!("Cần khách hàng xác nhận: {}", e.customer_requests.as_deref().unwrap_or_default()),
            _ => "Đồng ý tiếp nhận".to_owned(),
        };
        sqlx::query("INSERT INTO status_histories (entity_type, entity_id, old_status, new_status, actor_id, note) VALUES ('event_request', $1, $2, $3, $4, $5)")
            .bind(id)
            .bind(&old)
            .bind(next.as_str())
            .bind(actor)
            .bind(note)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?;
        let saved = evaluation_row(row);
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

}
