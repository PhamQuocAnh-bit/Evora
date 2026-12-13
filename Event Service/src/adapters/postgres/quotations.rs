use super::*;
use chrono::Utc;
use sqlx::{PgConnection, Postgres, Transaction};

/// Đọc đầy đủ một báo giá: hạng mục, yêu cầu điều chỉnh theo hạng mục, lời nhắn phản hồi gần nhất
async fn load(conn: &mut PgConnection, id: Uuid) -> Result<Quotation, EventError> {
    let row = sqlx::query("SELECT * FROM quotations WHERE id=$1").bind(id).fetch_optional(&mut *conn).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
    let items = sqlx::query("SELECT * FROM quotation_items WHERE quotation_id=$1 ORDER BY line_no, id")
        .bind(id)
        .fetch_all(&mut *conn)
        .await
        .map_err(db_error)?
        .into_iter()
        .map(quotation_item_row)
        .collect();
    let revision_requests = sqlx::query("SELECT * FROM quotation_revision_items WHERE quotation_id=$1 ORDER BY created_at, id")
        .bind(id)
        .fetch_all(&mut *conn)
        .await
        .map_err(db_error)?
        .into_iter()
        .map(|r| revision_row(&r))
        .collect();
    let response_message: Option<String> = sqlx::query_scalar("SELECT message FROM quotation_responses WHERE quotation_id=$1 ORDER BY created_at DESC LIMIT 1")
        .bind(id)
        .fetch_optional(&mut *conn)
        .await
        .map_err(db_error)?
        .flatten();
    Ok(quotation_row(&row, items, revision_requests, response_message))
}

pub(super) fn revision_row(r: &PgRow) -> RevisionRequest {
    RevisionRequest { id: r.get("id"), quotation_item_id: r.get("quotation_item_id"), item_name: r.get("item_name"), request: r.get("request"), created_at: r.get("created_at") }
}

/// Dựng báo giá từ dòng `quotations` + phần đã đọc riêng (dùng chung cho đọc một báo giá và đọc gom – T-705)
pub(super) fn quotation_row(row: &PgRow, items: Vec<QuotationItem>, revision_requests: Vec<RevisionRequest>, response_message: Option<String>) -> Quotation {
    Quotation {
        id: row.get("id"),
        event_request_id: row.get("event_request_id"),
        customer_id: row.get("customer_id"),
        created_by: row.get("created_by"),
        quotation_code: row.get("quotation_code"),
        version: row.get("version"),
        total_amount: row.get("total_amount"),
        discount_amount: row.get("discount_amount"),
        vat_rate: row.get("vat_rate"),
        valid_until: row.get("valid_until"),
        payment_terms: row.get("payment_terms"),
        note: row.get("note"),
        status: quote_status(&row.get::<String, _>("status")),
        items,
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
        payment_method: row.get("payment_method"),
        payment_schedule: row.get("payment_schedule"),
        service_conditions: row.get("service_conditions"),
        customer_notes: row.get("customer_notes"),
        sent_at: row.get("sent_at"),
        responded_at: row.get("responded_at"),
        revision_requests,
        response_message,
        template_code: row.try_get("template_code").unwrap_or_default(),
        extra_charges: row.try_get::<sqlx::types::Json<Vec<QuoteCharge>>, _>("extra_charges").map(|j| j.0).unwrap_or_default(),
        charges_total: row.try_get("charges_total").unwrap_or_default(),
        adjustments: row.try_get::<sqlx::types::Json<Vec<QuoteAdjustment>>, _>("adjustments").map(|j| j.0).unwrap_or_default(),
        adjustments_total: row.try_get("adjustments_total").unwrap_or_default(),
        included_costs: row.try_get("included_costs").unwrap_or_default(),
        excluded_costs: row.try_get("excluded_costs").unwrap_or_default(),
        cost_total: row.try_get("cost_total").ok(),
    }
}

/// Ghi lại hạng mục + tổng tiền (server tự tính, không tin số tiền client gửi)
async fn write_items(tx: &mut Transaction<'_, Postgres>, qid: Uuid, i: &CreateQuotation) -> Result<(), EventError> {
    sqlx::query("DELETE FROM quotation_items WHERE quotation_id=$1").bind(qid).execute(&mut **tx).await.map_err(db_error)?;
    let mut subtotal: i64 = 0;
    let mut cost_total: i64 = 0;
    for (line_no, item) in i.items.iter().enumerate() {
        // GĐ6: thành tiền = SL × số ngày × đơn giá; giá vốn NỘI BỘ = SL × số ngày × đơn giá vốn
        let amount = line_amount(item.quantity, item.days, item.unit_price)?;
        let cost = line_amount(item.quantity, item.days, item.unit_cost)?;
        subtotal = subtotal.checked_add(amount).ok_or_else(|| EventError::Validation("Tổng tiền báo giá vượt giới hạn cho phép".into()))?;
        cost_total = cost_total.checked_add(cost).ok_or_else(|| EventError::Validation("Tổng giá vốn vượt giới hạn cho phép".into()))?;
        sqlx::query("INSERT INTO quotation_items(quotation_id,item_name,description,quantity,unit_price,total_price,note,unit,line_no,category,days,unit_cost,details) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)")
            .bind(qid).bind(&item.item_name).bind(&item.description).bind(item.quantity).bind(item.unit_price).bind(amount).bind(&item.note).bind(&item.unit).bind(line_no as i32)
            .bind(&item.category).bind(item.days).bind(item.unit_cost).bind(sqlx::types::Json(&item.details))
            .execute(&mut **tx).await.map_err(db_error)?;
    }
    // Tổng = (tổng các nhóm + chi phí tổng hợp − chiết khấu) × (1 + VAT%) + điều chỉnh khác – server tự tính
    let mut charges = i.extra_charges.clone();
    let totals = quotation_totals(subtotal, &mut charges, i.discount_amount.unwrap_or(0), i.vat_rate.unwrap_or(0), &i.adjustments)?;
    sqlx::query("UPDATE quotations SET total_amount=$2, cost_total=$3, template_code=$4, extra_charges=$5, charges_total=$6, adjustments=$7, adjustments_total=$8, included_costs=$9, excluded_costs=$10, updated_at=now() WHERE id=$1")
        .bind(qid).bind(totals.total).bind(cost_total).bind(&i.template_code)
        .bind(sqlx::types::Json(&charges)).bind(totals.charges_total).bind(sqlx::types::Json(&i.adjustments)).bind(totals.adjustments_total)
        .bind(&i.included_costs).bind(&i.excluded_costs)
        .execute(&mut **tx).await.map_err(db_error)?;
    Ok(())
}

async fn history(tx: &mut Transaction<'_, Postgres>, entity: &str, id: Uuid, old: &str, new: &str, actor: Uuid, note: Option<&str>) -> Result<(), EventError> {
    sqlx::query("INSERT INTO status_histories(entity_type,entity_id,old_status,new_status,actor_id,note) VALUES($1,$2,$3,$4,$5,$6)")
        .bind(entity).bind(id).bind(old).bind(new).bind(actor).bind(note)
        .execute(&mut **tx).await.map(|_| ()).map_err(db_error)
}

/// Tạo dòng báo giá nháp (phiên bản kế tiếp của hồ sơ) + hạng mục – gọi khi đã khóa hồ sơ
async fn insert_draft(tx: &mut Transaction<'_, Postgres>, request_id: Uuid, customer: Option<Uuid>, actor: Uuid, i: &CreateQuotation) -> Result<Uuid, EventError> {
    let version: i32 = sqlx::query_scalar("SELECT COALESCE(MAX(version),0)+1 FROM quotations WHERE event_request_id=$1").bind(request_id).fetch_one(&mut **tx).await.map_err(db_error)?;
    let qid = Uuid::new_v4();
    // Cùng mã với giao diện (BG- + 6 ký tự đầu của hồ sơ) để email / thông báo khớp màn hình; trùng 6 ký tự với hồ sơ khác thì lấy 12
    let hex = request_id.simple().to_string().to_uppercase();
    let short = format!("BG-{}-V{version}", &hex[..6]);
    let taken: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM quotations WHERE quotation_code=$1)").bind(&short).fetch_one(&mut **tx).await.map_err(db_error)?;
    let code = if taken { format!("BG-{}-V{version}", &hex[..12]) } else { short };
    sqlx::query("INSERT INTO quotations(id,event_request_id,customer_id,created_by,quotation_code,version,valid_until,payment_terms,note,discount_amount,vat_rate,payment_method,payment_schedule,service_conditions,customer_notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)")
        .bind(qid).bind(request_id).bind(customer).bind(actor).bind(&code).bind(version).bind(i.valid_until).bind(&i.payment_terms).bind(&i.note)
        .bind(i.discount_amount.unwrap_or(0)).bind(i.vat_rate.unwrap_or(0)).bind(&i.payment_method).bind(&i.payment_schedule).bind(&i.service_conditions).bind(&i.customer_notes)
        .execute(&mut **tx).await.map_err(db_error)?;
    write_items(tx, qid, i).await?;
    Ok(qid)
}

/// Thay toàn bộ nội dung bản nháp
async fn overwrite_draft(tx: &mut Transaction<'_, Postgres>, id: Uuid, i: &CreateQuotation) -> Result<(), EventError> {
    sqlx::query("UPDATE quotations SET valid_until=$2,payment_terms=$3,note=$4,discount_amount=$5,vat_rate=$6,payment_method=$7,payment_schedule=$8,service_conditions=$9,customer_notes=$10,updated_at=now() WHERE id=$1")
        .bind(id).bind(i.valid_until).bind(&i.payment_terms).bind(&i.note).bind(i.discount_amount.unwrap_or(0)).bind(i.vat_rate.unwrap_or(0))
        .bind(&i.payment_method).bind(&i.payment_schedule).bind(&i.service_conditions).bind(&i.customer_notes)
        .execute(&mut **tx).await.map_err(db_error)?;
    write_items(tx, id, i).await
}

impl PgEventRepository {
    /// UC-05: lưu nháp báo giá – KHÔNG đổi trạng thái hồ sơ (vẫn "Chờ lập báo giá"); mỗi hồ sơ tối đa 1 bản nháp
    pub(super) async fn create_quotation(&self, id: Uuid, actor: Uuid, i: CreateQuotation) -> Result<Quotation, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let req = sqlx::query(&format!("{REQUEST_SELECT} WHERE id=$1 FOR UPDATE")).bind(id).fetch_one(&mut *tx).await.map_err(db_error)?;
        let status: String = req.get("status");
        if !matches!(status.as_str(), "awaiting_quotation" | "revision_requested") {
            return Err(EventError::Conflict);
        }
        let draft_exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM quotations WHERE event_request_id=$1 AND status='draft')").bind(id).fetch_one(&mut *tx).await.map_err(db_error)?;
        if draft_exists {
            return Err(EventError::Validation("Hồ sơ đã có báo giá nháp – vui lòng chỉnh sửa bản nháp đó".into()));
        }
        let customer: Option<Uuid> = req.get::<Option<Uuid>, _>("customer_id").or(req.get("requester_user_id"));
        let qid = insert_draft(&mut tx, id, customer, actor, &i).await?;
        let saved = load(&mut tx, qid).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    /// UC-05 8a: chỉnh sửa bản nháp (hạng mục, điều kiện); chỉ khi còn là bản nháp
    pub(super) async fn update_quotation(&self, id: Uuid, i: CreateQuotation) -> Result<Quotation, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let status: String = sqlx::query_scalar("SELECT status FROM quotations WHERE id=$1 FOR UPDATE").bind(id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        if status != "draft" {
            return Err(EventError::Conflict);
        }
        overwrite_draft(&mut tx, id, &i).await?;
        let saved = load(&mut tx, id).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    pub(super) async fn get_quotation(&self, id: Uuid) -> Result<Quotation, EventError> {
        let mut conn = self.pool.acquire().await.map_err(db_error)?;
        load(&mut conn, id).await
    }

    pub(super) async fn list_quotations(&self, id: Uuid, customer_view: bool) -> Result<Vec<Quotation>, EventError> {
        let ids: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM quotations WHERE event_request_id=$1 AND ($2=false OR status<>'draft') ORDER BY version DESC")
            .bind(id).bind(customer_view).fetch_all(&self.pool).await.map_err(db_error)?;
        let mut conn = self.pool.acquire().await.map_err(db_error)?;
        let mut result = Vec::with_capacity(ids.len());
        for qid in ids {
            result.push(load(&mut conn, qid).await?);
        }
        Ok(result)
    }

    /// UC-05 bước 15-17: gửi – báo giá "Chờ xác nhận", hồ sơ "Chờ phản hồi báo giá", ghi thời điểm gửi
    pub(super) async fn send_quotation(&self, id: Uuid, actor: Uuid, outbox: Outbox<'_, Quotation>) -> Result<Quotation, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let request_id: Uuid = sqlx::query_scalar("UPDATE quotations SET status='sent',sent_at=now(),sent_by=$2,updated_at=now() WHERE id=$1 AND status='draft' RETURNING event_request_id")
            .bind(id).bind(actor).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::Conflict)?;
        let old: String = sqlx::query_scalar("SELECT status FROM event_requests WHERE id=$1 FOR UPDATE").bind(request_id).fetch_one(&mut *tx).await.map_err(db_error)?;
        // Hồ sơ đã bị từ chối / trả về CSKH sau khi lưu nháp ⇒ không gửi được (giao dịch hủy, báo giá vẫn là nháp)
        if !matches!(old.as_str(), "awaiting_quotation" | "revision_requested") {
            return Err(EventError::Validation("Hồ sơ không còn ở bước lập báo giá (đã bị từ chối, trả về CSKH hoặc đã chuyển bước) – không gửi được báo giá này".into()));
        }
        sqlx::query("UPDATE event_requests SET status='awaiting_customer',updated_at=now() WHERE id=$1").bind(request_id).execute(&mut *tx).await.map_err(db_error)?;
        history(&mut tx, "event_request", request_id, &old, "awaiting_customer", actor, Some("Gửi báo giá cho khách hàng")).await?;
        history(&mut tx, "quotation", id, "draft", "sent", actor, None).await?;
        let saved = load(&mut tx, id).await?;
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    /// UC-06: khách phản hồi – đồng ý / yêu cầu điều chỉnh (theo hạng mục) / từ chối (lý do).
    /// Khóa báo giá trong giao dịch: chỉ phản hồi được khi còn "Chờ xác nhận" và còn hiệu lực.
    pub(super) async fn respond_quotation(&self, id: Uuid, actor: Uuid, i: QuotationResponseInput, outbox: Outbox<'_, QuotationResponse>) -> Result<QuotationResponse, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let q = sqlx::query("SELECT event_request_id,status,customer_id,valid_until FROM quotations WHERE id=$1 FOR UPDATE").bind(id).fetch_one(&mut *tx).await.map_err(db_error)?;
        let req: Uuid = q.get("event_request_id");
        let old: String = q.get("status");
        if old == "expired" {
            return Err(EventError::QuotationExpired);
        }
        if old != "sent" {
            return Err(EventError::QuotationNotPending);
        }
        // UC-06 7a: quá hạn thì không ghi gì ở đây (giao dịch hủy); tầng application chạy luồng hết hạn dùng chung
        // (hồ sơ về "Chờ lập báo giá", actor hệ thống, thông báo) rồi trả "Báo giá đã hết hiệu lực"
        if is_past_validity(q.get("valid_until"), vietnam_today(Utc::now())) {
            return Err(EventError::QuotationExpired);
        }
        let old_req: String = sqlx::query_scalar("SELECT status FROM event_requests WHERE id=$1 FOR UPDATE").bind(req).fetch_one(&mut *tx).await.map_err(db_error)?;
        let (quote_status, request_status) = match i.response_type.as_str() {
            "accepted" => ("accepted", "accepted"),
            "revision_requested" => ("revision_requested", "revision_requested"),
            _ => ("rejected", "quotation_rejected"),
        };
        sqlx::query("UPDATE quotations SET status=$2,responded_at=now(),updated_at=now() WHERE id=$1").bind(id).bind(quote_status).execute(&mut *tx).await.map_err(db_error)?;
        let customer: Option<Uuid> = q.get("customer_id");
        let response = sqlx::query("INSERT INTO quotation_responses(quotation_id,customer_id,responded_by,response_type,message) VALUES($1,$2,$3,$4,$5) RETURNING *")
            .bind(id).bind(customer).bind(actor).bind(quote_status).bind(&i.message).fetch_one(&mut *tx).await.map_err(db_error)?;
        for revision in &i.revisions {
            let name: String = match revision.quotation_item_id {
                Some(item) => sqlx::query_scalar("SELECT item_name FROM quotation_items WHERE id=$1 AND quotation_id=$2").bind(item).bind(id).fetch_optional(&mut *tx).await.map_err(db_error)?
                    .ok_or_else(|| EventError::Validation("Hạng mục điều chỉnh không thuộc báo giá này".into()))?,
                None => "Khác".into(),
            };
            sqlx::query("INSERT INTO quotation_revision_items(quotation_id,quotation_item_id,item_name,request) VALUES($1,$2,$3,$4)")
                .bind(id).bind(revision.quotation_item_id).bind(name).bind(revision.request.trim()).execute(&mut *tx).await.map_err(db_error)?;
        }
        // Từ chối: lưu lý do + người từ chối lên hồ sơ (dashboard / khách xem được)
        sqlx::query("UPDATE event_requests SET status=$2, status_reason=CASE WHEN $2='quotation_rejected' THEN $3 ELSE NULL END, closed_by=CASE WHEN $2='quotation_rejected' THEN $4 ELSE NULL END, updated_at=now() WHERE id=$1")
            .bind(req).bind(request_status).bind(&i.message).bind(actor).execute(&mut *tx).await.map_err(db_error)?;
        history(&mut tx, "quotation", id, "sent", quote_status, actor, i.message.as_deref()).await?;
        history(&mut tx, "event_request", req, &old_req, request_status, actor, i.message.as_deref()).await?;
        let saved = QuotationResponse { id: response.get("id"), quotation_id: id, customer_id: customer, response_type: quote_status.into(), message: response.get("message"), created_at: response.get("created_at") };
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    /// Duyệt hồ sơ "Chờ duyệt" trong MỘT giao dịch: luồng gói (chưa có báo giá chấp nhận) ghi báo giá gói "đã chấp nhận" –
    /// hồ sơ còn báo giá nháp thì dùng lại chính bản nháp đó (nội dung thay bằng gói) – rồi hồ sơ ⇒ "Đã duyệt".
    pub(super) async fn approve_request(&self, id: Uuid, actor: Uuid, package: Option<PackageAcceptance>, outbox: Outbox<'_, EventRequest>) -> Result<EventRequest, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let req = sqlx::query("SELECT status, customer_id, requester_user_id FROM event_requests WHERE id=$1 FOR UPDATE").bind(id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        if req.get::<String, _>("status") != "accepted" {
            return Err(EventError::Conflict);
        }
        let accepted: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM quotations WHERE event_request_id=$1 AND status='accepted')").bind(id).fetch_one(&mut *tx).await.map_err(db_error)?;
        if !accepted {
            let PackageAcceptance { quotation, note } = package.ok_or_else(|| EventError::Validation("Chưa có báo giá được khách chấp nhận".into()))?;
            let customer: Option<Uuid> = req.get::<Option<Uuid>, _>("customer_id").or(req.get("requester_user_id"));
            let draft: Option<Uuid> = sqlx::query_scalar("SELECT id FROM quotations WHERE event_request_id=$1 AND status='draft' FOR UPDATE").bind(id).fetch_optional(&mut *tx).await.map_err(db_error)?;
            let qid = match draft {
                Some(draft) => {
                    overwrite_draft(&mut tx, draft, &quotation).await?;
                    draft
                }
                None => insert_draft(&mut tx, id, customer, actor, &quotation).await?,
            };
            sqlx::query("UPDATE quotations SET status='accepted',sent_at=now(),sent_by=$2,responded_at=now(),updated_at=now() WHERE id=$1").bind(qid).bind(actor).execute(&mut *tx).await.map_err(db_error)?;
            sqlx::query("INSERT INTO quotation_responses(quotation_id,customer_id,responded_by,response_type,message) VALUES($1,$2,$3,'accepted',$4)")
                .bind(qid).bind(customer).bind(actor).bind(&note).execute(&mut *tx).await.map_err(db_error)?;
            history(&mut tx, "quotation", qid, "draft", "accepted", actor, Some(&note)).await?;
        }
        let row = sqlx::query("UPDATE event_requests SET status='approved',status_reason=NULL,closed_by=NULL,updated_at=now() WHERE id=$1 RETURNING *").bind(id).fetch_one(&mut *tx).await.map_err(db_error)?;
        history(&mut tx, "event_request", id, "accepted", "approved", actor, Some("Quản lý duyệt hồ sơ")).await?;
        let saved = request_row(row);
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }
}
