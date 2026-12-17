//! T-703: "Hoạt động gần đây" – đọc `status_histories` (mới nhất trước), gắn nhãn đối tượng và lọc theo phạm vi QLSK.
//! `$1` = QLSK (chỉ hoạt động trên sự kiện mình phụ trách, kể cả hồ sơ / báo giá của sự kiện đó); NULL = toàn bộ.

use super::*;

const SCOPED_CTE: &str = "
WITH scoped AS (
    SELECT h.id, h.entity_type, h.entity_id, h.old_status, h.new_status, h.note, h.actor_id, h.created_at,
           COALESCE(r.id, q.event_request_id) AS request_id,
           ev.id AS event_id,
           COALESCE(r.id, q.event_request_id, ev.event_request_id) AS root_request_id,
           CASE h.entity_type
               WHEN 'event_request' THEN r.event_type || ' – ' || r.requester_name
               WHEN 'quotation' THEN q.quotation_code
               WHEN 'task' THEN t.title
               WHEN 'payment_installment' THEN pi.name || ' – ' || ev.name
               WHEN 'issue' THEN iss.title
               ELSE ev.name
           END AS entity_label,
           COALESCE(ev.event_manager_id, rev.event_manager_id) AS manager_id
    FROM status_histories h
    LEFT JOIN event_requests r ON h.entity_type = 'event_request' AND r.id = h.entity_id
    LEFT JOIN quotations q ON h.entity_type = 'quotation' AND q.id = h.entity_id
    LEFT JOIN event_tasks t ON h.entity_type = 'task' AND t.id = h.entity_id
    LEFT JOIN event_plans p ON h.entity_type = 'event_plan' AND p.id = h.entity_id
    LEFT JOIN payment_installments pi ON h.entity_type = 'payment_installment' AND pi.id = h.entity_id
    LEFT JOIN event_issues iss ON h.entity_type = 'issue' AND iss.id = h.entity_id
    LEFT JOIN events ev ON ev.id = CASE h.entity_type WHEN 'event' THEN h.entity_id WHEN 'task' THEN t.event_id WHEN 'event_plan' THEN p.event_id WHEN 'payment_installment' THEN pi.event_id WHEN 'issue' THEN iss.event_id END
    LEFT JOIN events rev ON rev.event_request_id = COALESCE(r.id, q.event_request_id)
)";

/// Điều kiện lọc: `$1` = QLSK, `$a..$a+4` = loại đối tượng, từ khóa, từ thời điểm, đến thời điểm, hồ sơ (NULL = bỏ qua)
fn filters(a: usize) -> String {
    format!(
        "WHERE ($1::uuid IS NULL OR manager_id = $1)
           AND (${a}::text IS NULL OR entity_type = ${a})
           AND (${b}::text IS NULL OR entity_label ILIKE '%' || ${b} || '%' OR note ILIKE '%' || ${b} || '%')
           AND (${c}::timestamptz IS NULL OR created_at >= ${c})
           AND (${d}::timestamptz IS NULL OR created_at < ${d})
           AND (${e}::uuid IS NULL OR root_request_id = ${e})",
        b = a + 1,
        c = a + 2,
        d = a + 3,
        e = a + 4
    )
}

impl PgEventRepository {
    pub(super) async fn recent_activity(&self, owner: Option<Uuid>, f: &ActivityFilter, limit: i64, offset: i64) -> Result<(Vec<ActivityItem>, i64), EventError> {
        let page_sql = format!("{SCOPED_CTE} SELECT *, count(*) OVER () AS total FROM scoped {} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3", filters(4));
        let rows = sqlx::query(&page_sql)
            .bind(owner).bind(limit).bind(offset)
            .bind(&f.entity_type).bind(&f.q).bind(f.from).bind(f.to).bind(f.request_id)
            .fetch_all(&self.pool).await.map_err(db_error)?;
        // Trang rỗng (offset vượt quá) không có cột total → đếm riêng
        let total = match rows.first() {
            Some(row) => row.get::<i64, _>("total"),
            None => {
                let count_sql = format!("{SCOPED_CTE} SELECT count(*) FROM scoped {}", filters(2));
                sqlx::query_scalar::<_, i64>(&count_sql)
                    .bind(owner).bind(&f.entity_type).bind(&f.q).bind(f.from).bind(f.to).bind(f.request_id)
                    .fetch_one(&self.pool).await.map_err(db_error)?
            }
        };
        let items = rows
            .into_iter()
            .map(|r| ActivityItem {
                id: r.get("id"),
                entity_type: r.get("entity_type"),
                entity_id: r.get("entity_id"),
                entity_label: r.get("entity_label"),
                request_id: r.get("request_id"),
                event_id: r.get("event_id"),
                old_status: r.get("old_status"),
                new_status: r.get("new_status"),
                note: r.get("note"),
                actor_id: r.get("actor_id"),
                created_at: r.get("created_at"),
            })
            .collect();
        Ok((items, total))
    }
}
