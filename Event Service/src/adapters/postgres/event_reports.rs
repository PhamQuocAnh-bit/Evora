//! Báo cáo tổng kết, đề xuất dự toán công việc, kết quả công bố cho khách (góp ý GVHD 17/12/2026)
use super::*;
use sqlx::{Postgres, Transaction};

fn report_row(r: &PgRow) -> EventReport {
    EventReport {
        event_id: r.get("event_id"),
        status: r.get("status"),
        content: ReportContent {
            result_summary: r.get("result_summary"),
            done_well: r.get("done_well"),
            not_as_expected: r.get("not_as_expected"),
            cost_note: r.get("cost_note"),
            lessons: r.get("lessons"),
            customer_summary: r.get("customer_summary"),
            customer_recommendation: r.get("customer_recommendation"),
        },
        updated_by: r.get("updated_by"),
        updated_at: r.get("updated_at"),
        submitted_by: r.get("submitted_by"),
        submitted_at: r.get("submitted_at"),
        reviewed_by: r.get("reviewed_by"),
        reviewed_at: r.get("reviewed_at"),
        review_note: r.get("review_note"),
        snapshot: r.get("snapshot"),
    }
}

fn estimate_row(r: &PgRow) -> TaskEstimate {
    TaskEstimate {
        id: r.get("id"),
        event_id: r.get("event_id"),
        task_id: r.get("task_id"),
        task_title: r.get("task_title"),
        lines: r.get::<sqlx::types::Json<Vec<CostLine>>, _>("lines").0,
        amount: r.get("amount"),
        note: r.get("note"),
        status: r.get("status"),
        proposed_by: r.get("proposed_by"),
        reviewed_by: r.get("reviewed_by"),
        reviewed_at: r.get("reviewed_at"),
        reject_reason: r.get("reject_reason"),
        created_at: r.get("created_at"),
    }
}

const ESTIMATE_SELECT: &str = "SELECT x.*, t.title AS task_title FROM task_cost_estimates x JOIN event_tasks t ON t.id=x.task_id";

impl PgEventRepository {
    // ------------------------------------------------------------ báo cáo tổng kết
    pub(super) async fn event_report(&self, event_id: Uuid) -> Result<Option<EventReport>, EventError> {
        let row = sqlx::query("SELECT * FROM event_reports WHERE event_id=$1").bind(event_id).fetch_optional(&self.pool).await.map_err(db_error)?;
        Ok(row.as_ref().map(report_row))
    }

    /// Lưu nháp: chỉ khi báo cáo còn ở phía quản lý sự kiện (nháp / bị trả lại)
    pub(super) async fn save_event_report(&self, event_id: Uuid, actor: Uuid, c: &ReportContent) -> Result<EventReport, EventError> {
        let row = sqlx::query(
            "INSERT INTO event_reports(event_id,result_summary,done_well,not_as_expected,cost_note,lessons,customer_summary,customer_recommendation,updated_by)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
             ON CONFLICT (event_id) DO UPDATE SET result_summary=$2,done_well=$3,not_as_expected=$4,cost_note=$5,lessons=$6,customer_summary=$7,customer_recommendation=$8,updated_by=$9,updated_at=now()
             WHERE event_reports.status IN ('draft','returned') RETURNING *",
        )
        .bind(event_id).bind(&c.result_summary).bind(&c.done_well).bind(&c.not_as_expected).bind(&c.cost_note).bind(&c.lessons)
        .bind(&c.customer_summary).bind(&c.customer_recommendation).bind(actor)
        .fetch_optional(&self.pool).await.map_err(db_error)?
        .ok_or_else(|| EventError::Locked("Báo cáo đang chờ duyệt hoặc đã duyệt – không sửa được".into()))?;
        Ok(report_row(&row))
    }

    /// Gửi duyệt (submitted) hoặc trả lại (returned); sai trạng thái hiện tại ⇒ Locked
    pub(super) async fn move_event_report(&self, event_id: Uuid, actor: Uuid, to: &str, note: Option<String>, outbox: Outbox<'_, EventReport>) -> Result<EventReport, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let sql = if to == "submitted" {
            "UPDATE event_reports SET status='submitted',submitted_by=$2,submitted_at=now(),review_note=$3,reviewed_by=NULL,reviewed_at=NULL WHERE event_id=$1 AND status IN ('draft','returned') RETURNING *"
        } else {
            "UPDATE event_reports SET status='returned',reviewed_by=$2,reviewed_at=now(),review_note=$3 WHERE event_id=$1 AND status='submitted' RETURNING *"
        };
        let row = sqlx::query(sql).bind(event_id).bind(actor).bind(note).fetch_optional(&mut *tx).await.map_err(db_error)?
            .ok_or_else(|| EventError::Locked("Báo cáo không còn ở bước này – vui lòng tải lại trang".into()))?;
        let saved = report_row(&row);
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    /// Từng công việc: hạn, lúc nhân viên nộp bản được duyệt, số lần bị trả lại, dự toán và thực chi đã duyệt
    pub(super) async fn report_tasks(&self, event_id: Uuid) -> Result<Vec<TaskFact>, EventError> {
        let rows = sqlx::query(
            "SELECT t.id, t.title, COALESCE(p.name, t.phase) AS phase, t.status, t.due_date, t.budget, t.customer_output, t.is_customer_visible,
                    d.done_at, s.submitted_at, COALESCE(r.returned,0) AS returned, r.reason, COALESCE(c.actual,0)::bigint AS actual
             FROM event_tasks t
             LEFT JOIN event_plan_phases p ON p.id=t.phase_id
             LEFT JOIN LATERAL (SELECT max(created_at) AS done_at FROM task_progress_updates u WHERE u.task_id=t.id AND u.new_status='done') d ON true
             LEFT JOIN LATERAL (SELECT max(created_at) AS submitted_at FROM task_progress_updates u WHERE u.task_id=t.id AND u.kind='submit' AND (d.done_at IS NULL OR u.created_at<=d.done_at)) s ON true
             LEFT JOIN LATERAL (SELECT count(*) AS returned, (array_agg(u.note ORDER BY u.created_at DESC))[1] AS reason
                                FROM task_progress_updates u WHERE u.task_id=t.id AND u.kind='review' AND u.new_status<>'done') r ON true
             LEFT JOIN LATERAL (SELECT sum(amount) AS actual FROM event_costs c WHERE c.task_id=t.id AND c.status='approved' AND c.cost_type IN ('actual','extra')) c ON true
             WHERE t.event_id=$1 ORDER BY p.sort_order NULLS LAST, t.due_date NULLS LAST, t.title",
        )
        .bind(event_id).fetch_all(&self.pool).await.map_err(db_error)?;
        let now = chrono::Utc::now();
        Ok(rows
            .iter()
            .map(|r| {
                let status: String = r.get("status");
                let done = status == "done";
                let submitted: Option<chrono::DateTime<chrono::Utc>> = r.get("submitted_at");
                let finished_at = if done { submitted.or_else(|| r.get("done_at")) } else { None };
                let due = r.get("due_date");
                // Việc xong không còn lịch sử (dữ liệu cũ): không kết luận là trễ
                let days = if done && finished_at.is_none() { 0 } else { days_late(due, finished_at, now) };
                TaskFact {
                    id: r.get("id"),
                    title: r.get("title"),
                    phase: r.get("phase"),
                    due_date: due,
                    finished_at,
                    days_late: days,
                    returned: r.get("returned"),
                    return_reason: r.get("reason"),
                    budget: r.get("budget"),
                    actual: r.get("actual"),
                    customer_output: r.get("customer_output"),
                    customer_visible: r.get("is_customer_visible"),
                    status,
                }
            })
            .collect())
    }

    pub(super) async fn report_counts(&self, event_id: Uuid) -> Result<ReportCounts, EventError> {
        let r = sqlx::query(
            "SELECT (SELECT count(*) FROM event_issues WHERE event_id=$1) AS issues,
                    (SELECT count(*) FROM change_requests WHERE event_id=$1) AS changes,
                    (SELECT count(*) FROM change_requests WHERE event_id=$1 AND status='accepted') AS accepted,
                    (SELECT count(*) FROM task_comments c JOIN event_tasks t ON t.id=c.task_id WHERE t.event_id=$1 AND c.sender_role='customer') AS comments,
                    (SELECT rating FROM event_reviews WHERE event_id=$1 ORDER BY created_at DESC LIMIT 1) AS rating,
                    (SELECT comment FROM event_reviews WHERE event_id=$1 ORDER BY created_at DESC LIMIT 1) AS rating_comment",
        )
        .bind(event_id).fetch_one(&self.pool).await.map_err(db_error)?;
        Ok(ReportCounts {
            issues_total: r.get("issues"),
            changes_total: r.get("changes"),
            changes_accepted: r.get("accepted"),
            customer_comments: r.get("comments"),
            rating: r.get("rating"),
            rating_comment: r.get("rating_comment"),
        })
    }

    // ------------------------------------------------------------ đề xuất dự toán
    /// `task`: của một công việc; không có ⇒ cả sự kiện
    pub(super) async fn task_estimates(&self, event_id: Uuid, task: Option<Uuid>) -> Result<Vec<TaskEstimate>, EventError> {
        let rows = sqlx::query(&format!("{ESTIMATE_SELECT} WHERE x.event_id=$1 AND ($2::uuid IS NULL OR x.task_id=$2) ORDER BY x.created_at DESC"))
            .bind(event_id).bind(task).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.iter().map(estimate_row).collect())
    }

    pub(super) async fn get_task_estimate(&self, id: Uuid) -> Result<TaskEstimate, EventError> {
        let row = sqlx::query(&format!("{ESTIMATE_SELECT} WHERE x.id=$1")).bind(id).fetch_optional(&self.pool).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        Ok(estimate_row(&row))
    }

    pub(super) async fn suggest_estimate(&self, task_id: Uuid) -> Result<Option<EstimateSuggestion>, EventError> {
        let r = sqlx::query(
            "WITH me AS (SELECT * FROM event_tasks WHERE id=$1),
             past AS (SELECT t.event_id, sum(c.amount) AS spent FROM event_tasks t JOIN events e ON e.id=t.event_id AND e.status='completed'
                      JOIN event_costs c ON c.task_id=t.id AND c.status='approved' AND c.cost_type IN ('actual','extra')
                      WHERE t.title=(SELECT title FROM me) AND t.event_id<>(SELECT event_id FROM me) GROUP BY t.event_id)
             SELECT (SELECT round(avg(spent))::bigint FROM past) AS history, (SELECT count(*) FROM past) AS samples,
                    (SELECT (qi.quantity::bigint*qi.days::bigint*qi.unit_cost) / GREATEST(1,(SELECT count(*) FROM event_tasks s WHERE s.event_id=me.event_id AND s.quotation_item_id=me.quotation_item_id))
                     FROM me JOIN quotation_items qi ON qi.id=me.quotation_item_id)::bigint AS quoted",
        )
        .bind(task_id).fetch_one(&self.pool).await.map_err(db_error)?;
        let history: Option<i64> = r.get("history");
        let quoted: Option<i64> = r.get("quoted");
        Ok(match (history.filter(|v| *v > 0), quoted.filter(|v| *v > 0)) {
            (Some(amount), _) => Some(EstimateSuggestion { amount, basis: "history", samples: r.get("samples") }),
            (None, Some(amount)) => Some(EstimateSuggestion { amount, basis: "quotation", samples: 0 }),
            _ => None,
        })
    }

    /// Đề xuất mới thay đề xuất đang chờ của cùng công việc. `approved`: quản lý tự nhập ⇒ ghi luôn vào dự toán công việc
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn insert_task_estimate(&self, event_id: Uuid, task_id: Uuid, actor: Uuid, input: &NewTaskEstimate, amount: i64, approved: bool, outbox: Outbox<'_, TaskEstimate>) -> Result<TaskEstimate, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        sqlx::query("SELECT id FROM events WHERE id=$1 FOR UPDATE").bind(event_id).execute(&mut *tx).await.map_err(db_error)?;
        sqlx::query("UPDATE task_cost_estimates SET status='replaced' WHERE task_id=$1 AND status='pending'").bind(task_id).execute(&mut *tx).await.map_err(db_error)?;
        let id: Uuid = sqlx::query_scalar(
            "INSERT INTO task_cost_estimates(event_id,task_id,lines,amount,note,status,proposed_by,reviewed_by,reviewed_at)
             VALUES($1,$2,$3,$4,$5,CASE WHEN $7 THEN 'approved' ELSE 'pending' END,$6,CASE WHEN $7 THEN $6 END,CASE WHEN $7 THEN now() END) RETURNING id",
        )
        .bind(event_id).bind(task_id).bind(sqlx::types::Json(&input.lines)).bind(amount).bind(&input.note).bind(actor).bind(approved)
        .fetch_one(&mut *tx).await.map_err(db_error)?;
        if approved {
            apply_budget(&mut tx, event_id, task_id, amount).await?;
        }
        finish_estimate(tx, id, outbox).await
    }

    pub(super) async fn review_task_estimate(&self, id: Uuid, actor: Uuid, approve: bool, reason: Option<String>, outbox: Outbox<'_, TaskEstimate>) -> Result<TaskEstimate, EventError> {
        let current = self.get_task_estimate(id).await?;
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        sqlx::query("SELECT id FROM events WHERE id=$1 FOR UPDATE").bind(current.event_id).execute(&mut *tx).await.map_err(db_error)?;
        let changed = sqlx::query("UPDATE task_cost_estimates SET status=$2,reviewed_by=$3,reviewed_at=now(),reject_reason=$4 WHERE id=$1 AND status='pending'")
            .bind(id).bind(if approve { "approved" } else { "rejected" }).bind(actor).bind(reason).execute(&mut *tx).await.map_err(db_error)?.rows_affected();
        if changed == 0 {
            return Err(EventError::Locked("Đề xuất dự toán này đã được xử lý".into()));
        }
        if approve {
            apply_budget(&mut tx, current.event_id, current.task_id, current.amount).await?;
        }
        finish_estimate(tx, id, outbox).await
    }

    // ------------------------------------------------------------ công bố kết quả cho khách
    pub(super) async fn share_task(&self, task_id: Uuid, visible: bool, output: Option<String>) -> Result<(), EventError> {
        sqlx::query("UPDATE event_tasks SET is_customer_visible=$2, customer_output=$3, updated_at=now() WHERE id=$1")
            .bind(task_id).bind(visible).bind(output).execute(&self.pool).await.map_err(db_error)?;
        Ok(())
    }
}

async fn finish_estimate(mut tx: Transaction<'_, Postgres>, id: Uuid, outbox: Outbox<'_, TaskEstimate>) -> Result<TaskEstimate, EventError> {
    let row = sqlx::query(&format!("{ESTIMATE_SELECT} WHERE x.id=$1")).bind(id).fetch_one(&mut *tx).await.map_err(db_error)?;
    let saved = estimate_row(&row);
    write_outbox(&mut tx, &outbox(&saved)).await?;
    tx.commit().await.map_err(db_error)?;
    Ok(saved)
}

/// Ghi dự toán công việc, giữ trần tổng dự toán như `set_budgets`
async fn apply_budget(tx: &mut Transaction<'_, Postgres>, event_id: Uuid, task_id: Uuid, amount: i64) -> Result<(), EventError> {
    sqlx::query("UPDATE event_tasks SET budget=$2, updated_at=now() WHERE id=$1").bind(task_id).bind(amount).execute(&mut **tx).await.map_err(db_error)?;
    let total: i64 = sqlx::query_scalar("SELECT COALESCE(sum(budget),0)::bigint FROM event_tasks WHERE event_id=$1").bind(event_id).fetch_one(&mut **tx).await.map_err(db_error)?;
    let (net, _, _) = super::operations::contract_values(&mut **tx, event_id).await?;
    match budget_total_error(total, net) {
        Some(error) => Err(EventError::Validation(error)),
        None => Ok(()),
    }
}
