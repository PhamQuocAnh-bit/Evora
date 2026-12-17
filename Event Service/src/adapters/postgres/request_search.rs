use sqlx::{Postgres, QueryBuilder};

use super::*;

/// Số tiền dùng để lọc/sắp xếp: báo giá gần nhất đã gửi, chưa có thì ngân sách dự kiến
const AMOUNT: &str = "COALESCE(qa.total_amount, r.expected_budget)";

/// Giai đoạn vòng đời: đã có sự kiện thì theo trạng thái sự kiện, chưa có thì theo trạng thái hồ sơ (tên trong `LIFECYCLE_STAGES`)
const STAGE: &str = "CASE \
    WHEN ev.status = 'completed' THEN 'completed' \
    WHEN ev.status = 'cancelled' THEN 'closed' \
    WHEN ev.id IS NOT NULL THEN 'running' \
    WHEN r.status = 'new' THEN 'requested' \
    WHEN r.status IN ('received', 'consulting', 'awaiting_customer_update') THEN 'contacting' \
    WHEN r.status IN ('accepted', 'approved', 'event_created') THEN 'approving' \
    WHEN r.status IN ('rejected', 'quotation_rejected', 'closed') THEN 'closed' \
    ELSE 'quoting' END";

const FROM: &str = " FROM event_requests r \
     LEFT JOIN events ev ON ev.event_request_id = r.id \
     LEFT JOIN LATERAL (SELECT q.total_amount FROM quotations q \
                        WHERE q.event_request_id = r.id AND q.status <> 'draft' \
                        ORDER BY q.version DESC LIMIT 1) qa ON true \
     WHERE true";

impl PgEventRepository {
    /// Một truy vấn duy nhất cho cả trang dữ liệu lẫn tổng số dòng (count(*) OVER ()).
    /// - Báo giá gần nhất lấy bằng LATERAL + chỉ mục UNIQUE(event_request_id, version): mỗi yêu cầu 1 lần dò chỉ mục.
    /// - Sắp xếp theo thời gian gửi / ngân sách dùng idx_event_requests_created / idx_event_requests_budget.
    /// - Tìm kiếm chữ dùng chỉ mục trigram idx_event_requests_search_trgm.
    /// - Mọi giá trị người dùng nhập đều được bind (không ghép chuỗi SQL).
    pub(super) async fn search_requests(
        &self,
        scope: RequestScope,
        search: &RequestSearch,
        limit: i64,
        offset: i64,
    ) -> Result<RequestPage, EventError> {
        let mut query: QueryBuilder<Postgres> = QueryBuilder::new(format!(
            "SELECT r.*, qa.total_amount AS quoted_amount, {STAGE} AS stage, \
                    ev.id AS ev_id, ev.event_code AS ev_code, ev.name AS ev_name, ev.status AS ev_status, \
                    ev.staffing_completed_at AS ev_staffed_at, ev.event_manager_id AS ev_manager, ev.start_time AS ev_start, \
                    ev.location AS ev_location, ev.guest_count AS ev_guests, \
                    COALESCE((SELECT round(avg(t.progress_percent)) FROM event_tasks t WHERE t.event_id = ev.id), 0)::int AS ev_progress, \
                    count(*) OVER () AS total_count{FROM}"
        ));
        Self::push_filters(&mut query, scope, search);
        if let Some(stage) = search.stage.as_deref().filter(|stage| *stage != "all") {
            query.push(format!(" AND {STAGE} = ")).push_bind(stage.to_owned());
        }
        // Chỉ chọn từ danh sách cố định – không đưa chuỗi người dùng vào ORDER BY
        let order = match search.sort.as_deref().unwrap_or("newest") {
            "oldest" => "r.created_at ASC, r.id ASC",
            // Ngày tổ chức gần nhất trước; chưa chốt ngày thì xếp cuối
            "event_date" => "COALESCE(ev.start_time, r.expected_start_time) ASC NULLS LAST, r.id ASC",
            "budget_desc" => "r.expected_budget DESC NULLS LAST, r.id DESC",
            "budget_asc" => "r.expected_budget ASC NULLS LAST, r.id ASC",
            "amount_desc" => "COALESCE(qa.total_amount, r.expected_budget) DESC NULLS LAST, r.id DESC",
            "amount_asc" => "COALESCE(qa.total_amount, r.expected_budget) ASC NULLS LAST, r.id ASC",
            _ => "r.created_at DESC, r.id DESC",
        };
        query.push(format!(" ORDER BY {order} LIMIT ")).push_bind(limit).push(" OFFSET ").push_bind(offset);

        let rows = query.build().fetch_all(&self.pool).await.map_err(db_error)?;
        let total = rows.first().map(|row| row.get::<i64, _>("total_count")).unwrap_or(0);
        let items = rows
            .into_iter()
            .map(|row| {
                let quoted_amount = row.get("quoted_amount");
                let stage = row.get("stage");
                let event = row.get::<Option<Uuid>, _>("ev_id").map(|id| LifecycleEvent {
                    id,
                    event_code: row.get("ev_code"),
                    name: row.get("ev_name"),
                    status: row.get("ev_status"),
                    staffing_completed_at: row.get("ev_staffed_at"),
                    event_manager_id: row.get("ev_manager"),
                    start_time: row.get("ev_start"),
                    location: row.get("ev_location"),
                    guest_count: row.get("ev_guests"),
                    progress: row.get("ev_progress"),
                });
                RequestListItem { request: request_row(row), quoted_amount, stage, event }
            })
            .collect();
        let stages = if search.stage.is_some() { Some(self.stage_counts(scope, search).await?) } else { None };
        Ok(RequestPage { items, total, stages })
    }

    async fn stage_counts(&self, scope: RequestScope, search: &RequestSearch) -> Result<std::collections::BTreeMap<String, i64>, EventError> {
        let mut query: QueryBuilder<Postgres> = QueryBuilder::new(format!("SELECT {STAGE} AS stage, count(*) AS n{FROM}"));
        Self::push_filters(&mut query, scope, search);
        query.push(" GROUP BY 1");
        let rows = query.build().fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.into_iter().map(|row| (row.get("stage"), row.get("n"))).collect())
    }

    /// Phạm vi người xem + mọi điều kiện lọc trừ giai đoạn (dùng chung cho trang dữ liệu và số đếm từng giai đoạn)
    fn push_filters(query: &mut QueryBuilder<Postgres>, scope: RequestScope, search: &RequestSearch) {
        match scope {
            RequestScope::All => {}
            RequestScope::Customer(id) => {
                query.push(" AND (r.requester_user_id = ").push_bind(id).push(" OR r.customer_id = ").push_bind(id).push(")");
            }
            RequestScope::Handler(id) => {
                query
                    .push(" AND (r.status = 'new' OR r.received_by = ").push_bind(id)
                    .push(" OR r.assigned_manager_id = ").push_bind(id)
                    .push(" OR EXISTS (SELECT 1 FROM events e WHERE e.event_request_id = r.id AND e.event_manager_id = ").push_bind(id)
                    .push("))");
            }
        }
        let statuses: Vec<String> = search
            .status
            .as_deref()
            .unwrap_or_default()
            .split(',')
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .collect();
        if !statuses.is_empty() {
            query.push(" AND r.status = ANY(").push_bind(statuses).push(")");
        }
        if let Some(from) = search.from {
            query.push(" AND r.created_at >= ").push_bind(from);
        }
        if let Some(to) = search.to {
            query.push(" AND r.created_at < ").push_bind(to);
        }
        if let Some(q) = search.q.as_deref().map(str::trim).filter(|q| !q.is_empty()) {
            let pattern = format!("%{}%", q.to_lowercase().replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
            query
                .push(" AND (lower(r.requester_name || ' ' || r.requester_email || ' ' || r.requester_phone || ' ' || r.event_type) LIKE ")
                .push_bind(pattern.clone());
            // Danh sách vòng đời: tìm cả theo tên / mã sự kiện, địa điểm và mã hồ sơ (YC-xxxxxx)
            if search.stage.is_some() {
                query
                    .push(" OR lower(COALESCE(ev.name, r.event_name, '') || ' ' || COALESCE(ev.event_code, '') || ' ' || COALESCE(ev.location, r.expected_location, '') || ' yc-' || left(r.id::text, 6)) LIKE ")
                    .push_bind(pattern);
            }
            query.push(")");
        }
        if let Some(min) = search.min_amount {
            query.push(format!(" AND {AMOUNT} >= ")).push_bind(min);
        }
        if let Some(max) = search.max_amount {
            query.push(format!(" AND {AMOUNT} <= ")).push_bind(max);
        }
    }
}
