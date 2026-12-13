//! FR-30 / T-701: báo cáo tổng quan – mọi số liệu tính bằng SQL (GROUP BY, SUM) trên chỉ mục thời gian.
//! `$3` = QLSK (chỉ sự kiện mình phụ trách và hồ sơ / báo giá của các sự kiện đó); NULL = toàn bộ.

use super::*;

/// Hồ sơ / báo giá thuộc phạm vi của QLSK (qua sự kiện được tạo từ hồ sơ)
const OWN_REQUEST: &str = "($3::uuid IS NULL OR EXISTS(SELECT 1 FROM events oe WHERE oe.event_request_id={r} AND oe.event_manager_id=$3))";

fn own(column: &str) -> String {
    OWN_REQUEST.replace("{r}", column)
}

impl PgEventRepository {
    async fn status_counts(&self, sql: &str, range: &ReportRange) -> Result<Vec<StatusCount>, EventError> {
        let rows = sqlx::query(sql).bind(range.start).bind(range.end).bind(range.owner).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.into_iter().map(|r| StatusCount { status: r.get("status"), count: r.get("count") }).collect())
    }

    pub(super) async fn report_overview(&self, range: &ReportRange) -> Result<ReportOverview, EventError> {
        let requests_by_status = self
            .status_counts(&format!("SELECT r.status, count(*) AS count FROM event_requests r WHERE r.created_at >= $1 AND r.created_at < $2 AND {} GROUP BY r.status ORDER BY count DESC", own("r.id")), range)
            .await?;
        let quotations_by_status = self
            .status_counts(&format!("SELECT q.status, count(*) AS count FROM quotations q WHERE q.sent_at >= $1 AND q.sent_at < $2 AND {} GROUP BY q.status ORDER BY count DESC", own("q.event_request_id")), range)
            .await?;
        let events_by_status = self
            .status_counts("SELECT e.status, count(*) AS count FROM events e WHERE e.created_at >= $1 AND e.created_at < $2 AND ($3::uuid IS NULL OR e.event_manager_id=$3) GROUP BY e.status ORDER BY count DESC", range)
            .await?;

        // Hiện tại + phễu + tài chính trong một truy vấn
        let row = sqlx::query(&format!(
            "SELECT
               (SELECT count(*) FROM event_requests r WHERE r.status='new' AND {own_r}) AS new_requests,
               (SELECT count(*) FROM quotations q WHERE q.status='sent' AND {own_q}) AS quotations_awaiting,
               (SELECT count(*) FROM events e WHERE e.status IN ('new','planning','assigned','in_progress','paused') AND ($3::uuid IS NULL OR e.event_manager_id=$3)) AS events_active,
               (SELECT count(*) FROM events e WHERE e.status='planning' AND ($3::uuid IS NULL OR e.event_manager_id=$3)) AS plans_awaiting,
               (SELECT count(*) FROM event_requests r WHERE r.created_at >= $1 AND r.created_at < $2 AND {own_r}) AS funnel_requests,
               (SELECT count(*) FROM event_requests r WHERE r.created_at >= $1 AND r.created_at < $2 AND {own_r}
                  AND EXISTS(SELECT 1 FROM quotations q WHERE q.event_request_id=r.id AND q.sent_at IS NOT NULL)) AS funnel_quoted,
               (SELECT count(*) FROM event_requests r WHERE r.created_at >= $1 AND r.created_at < $2 AND {own_r}
                  AND EXISTS(SELECT 1 FROM quotations q WHERE q.event_request_id=r.id AND q.status='accepted')) AS funnel_accepted,
               (SELECT count(*) FROM event_requests r WHERE r.created_at >= $1 AND r.created_at < $2 AND {own_r}
                  AND EXISTS(SELECT 1 FROM events e WHERE e.event_request_id=r.id)) AS funnel_events,
               (SELECT COALESCE(sum(q.total_amount),0)::bigint FROM events e JOIN quotations q ON q.id=e.quotation_id
                  WHERE e.status <> 'cancelled' AND e.created_at >= $1 AND e.created_at < $2 AND ($3::uuid IS NULL OR e.event_manager_id=$3)) AS revenue,
               (SELECT COALESCE(sum(c.amount),0)::bigint FROM event_costs c JOIN events e ON e.id=c.event_id
                  WHERE c.cost_type IN ('actual','extra') AND c.status='approved' AND e.status <> 'cancelled' AND e.created_at >= $1 AND e.created_at < $2 AND ($3::uuid IS NULL OR e.event_manager_id=$3)) AS actual_cost",
            own_r = own("r.id"),
            own_q = own("q.event_request_id"),
        ))
        .bind(range.start).bind(range.end).bind(range.owner)
        .fetch_one(&self.pool).await.map_err(db_error)?;

        // Xu hướng theo tháng (giờ Việt Nam)
        let monthly = sqlx::query(&format!(
            "WITH months AS (
               SELECT m AS month_start, (m + interval '1 month') AS month_end
               FROM generate_series(date_trunc('month', $1 AT TIME ZONE 'Asia/Ho_Chi_Minh'), date_trunc('month', ($2 - interval '1 second') AT TIME ZONE 'Asia/Ho_Chi_Minh'), interval '1 month') m)
             SELECT to_char(month_start, 'YYYY-MM') AS month,
               (SELECT count(*) FROM event_requests r WHERE r.created_at >= (month_start AT TIME ZONE 'Asia/Ho_Chi_Minh') AND r.created_at < (month_end AT TIME ZONE 'Asia/Ho_Chi_Minh') AND {own_r}) AS requests,
               (SELECT count(*) FROM quotations q WHERE q.sent_at >= (month_start AT TIME ZONE 'Asia/Ho_Chi_Minh') AND q.sent_at < (month_end AT TIME ZONE 'Asia/Ho_Chi_Minh') AND {own_q}) AS quotations,
               (SELECT count(*) FROM events e WHERE e.created_at >= (month_start AT TIME ZONE 'Asia/Ho_Chi_Minh') AND e.created_at < (month_end AT TIME ZONE 'Asia/Ho_Chi_Minh') AND ($3::uuid IS NULL OR e.event_manager_id=$3)) AS events,
               (SELECT COALESCE(sum(q.total_amount),0)::bigint FROM events e JOIN quotations q ON q.id=e.quotation_id
                  WHERE e.status <> 'cancelled' AND e.created_at >= (month_start AT TIME ZONE 'Asia/Ho_Chi_Minh') AND e.created_at < (month_end AT TIME ZONE 'Asia/Ho_Chi_Minh') AND ($3::uuid IS NULL OR e.event_manager_id=$3)) AS revenue
             FROM months ORDER BY month_start",
            own_r = own("r.id"),
            own_q = own("q.event_request_id"),
        ))
        .bind(range.start).bind(range.end).bind(range.owner)
        .fetch_all(&self.pool).await.map_err(db_error)?
        .into_iter()
        .map(|r| MonthPoint { month: r.get("month"), requests: r.get("requests"), quotations: r.get("quotations"), events: r.get("events"), revenue: r.get("revenue") })
        .collect();

        let (revenue, actual_cost): (i64, i64) = (row.get("revenue"), row.get("actual_cost"));
        Ok(ReportOverview {
            from: Some(range.from),
            to: Some(range.to),
            scope: if range.owner.is_some() { "own" } else { "all" }.into(),
            new_requests: row.get("new_requests"),
            quotations_awaiting: row.get("quotations_awaiting"),
            events_active: row.get("events_active"),
            plans_awaiting: row.get("plans_awaiting"),
            win_rate: win_rate(&quotations_by_status),
            requests_by_status,
            quotations_by_status,
            events_by_status,
            funnel_requests: row.get("funnel_requests"),
            funnel_quoted: row.get("funnel_quoted"),
            funnel_accepted: row.get("funnel_accepted"),
            funnel_events: row.get("funnel_events"),
            revenue,
            actual_cost,
            profit: revenue - actual_cost,
            monthly,
        })
    }
}
