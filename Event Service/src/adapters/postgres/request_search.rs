use sqlx::{Postgres, QueryBuilder};

use super::*;

/// Số tiền dùng để lọc/sắp xếp: báo giá gần nhất đã gửi, chưa có thì ngân sách dự kiến
const AMOUNT: &str = "COALESCE(qa.total_amount, r.expected_budget)";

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
        let mut query: QueryBuilder<Postgres> = QueryBuilder::new(
            "SELECT r.*, qa.total_amount AS quoted_amount, count(*) OVER () AS total_count \
             FROM event_requests r \
             LEFT JOIN LATERAL (SELECT q.total_amount FROM quotations q \
                                WHERE q.event_request_id = r.id AND q.status <> 'draft' \
                                ORDER BY q.version DESC LIMIT 1) qa ON true \
             WHERE true",
        );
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
                .push(" AND lower(r.requester_name || ' ' || r.requester_email || ' ' || r.requester_phone || ' ' || r.event_type) LIKE ")
                .push_bind(pattern);
        }
        if let Some(min) = search.min_amount {
            query.push(format!(" AND {AMOUNT} >= ")).push_bind(min);
        }
        if let Some(max) = search.max_amount {
            query.push(format!(" AND {AMOUNT} <= ")).push_bind(max);
        }
        // Chỉ chọn từ danh sách cố định – không đưa chuỗi người dùng vào ORDER BY
        let order = match search.sort.as_deref().unwrap_or("newest") {
            "oldest" => "r.created_at ASC, r.id ASC",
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
                RequestListItem { request: request_row(row), quoted_amount }
            })
            .collect();
        Ok(RequestPage { items, total })
    }
}
