//! UC-11 (T-304): nhân viên thực hiện công việc. Mỗi thao tác ghi = 1 giao dịch: khóa dòng công việc (FOR UPDATE),
//! kiểm trạng thái hiện tại, cập nhật, ghi task_progress_updates (+ status_histories khi đổi trạng thái) và outbox.

use sqlx::{Postgres, Transaction};

use super::*;

/// Công việc + sự kiện + thời điểm bắt đầu (bản cập nhật kind = start đầu tiên) + lần gửi xác nhận gần nhất
const DETAIL_SELECT: &str = "SELECT t.*, \
    ARRAY(SELECT ta.user_id FROM task_assignees ta WHERE ta.task_id = t.id ORDER BY ta.user_id) AS assignee_ids, \
    e.name AS event_name, e.status AS event_status, e.event_manager_id, \
    (SELECT min(u.created_at) FROM task_progress_updates u WHERE u.task_id = t.id AND u.kind = 'start') AS started_at, \
    (SELECT max(u.created_at) FROM task_progress_updates u WHERE u.task_id = t.id AND u.kind = 'submit') AS submitted_at, \
    c.updated_by AS confirmed_by, c.created_at AS confirmed_at \
    FROM event_tasks t JOIN events e ON e.id = t.event_id \
    LEFT JOIN LATERAL (SELECT u.updated_by, u.created_at FROM task_progress_updates u WHERE u.task_id = t.id AND u.kind = 'review' AND u.new_status = 'done' ORDER BY u.created_at DESC LIMIT 1) c ON true";

fn detail_row(r: PgRow) -> TaskDetail {
    TaskDetail {
        event_name: r.get("event_name"),
        event_status: event_status(&r.get::<String, _>("event_status")),
        event_manager_id: r.get("event_manager_id"),
        started_at: r.get("started_at"),
        submitted_at: r.get("submitted_at"),
        confirmed_by: r.get("confirmed_by"),
        confirmed_at: r.get("confirmed_at"),
        task: task_row(r),
    }
}

fn update_row(r: &PgRow) -> TaskUpdate {
    TaskUpdate {
        id: r.get("id"),
        task_id: r.get("task_id"),
        kind: r.get("kind"),
        updated_by: r.get("updated_by"),
        old_status: r.get("old_status"),
        new_status: r.get("new_status"),
        old_progress: r.get("old_progress"),
        new_progress: r.get("new_progress"),
        note: r.get("note"),
        interim_result: r.get("interim_result"),
        result: r.get("result"),
        created_at: r.get("created_at"),
    }
}

/// Khóa công việc, trả (trạng thái, tiến độ) hiện tại
pub(super) async fn lock_task(tx: &mut Transaction<'_, Postgres>, id: Uuid) -> Result<(String, i16), EventError> {
    let row = sqlx::query("SELECT status, progress_percent FROM event_tasks WHERE id = $1 FOR UPDATE").bind(id).fetch_optional(&mut **tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
    Ok((row.get("status"), row.get("progress_percent")))
}

#[allow(clippy::too_many_arguments)]
pub(super) async fn log_update(tx: &mut Transaction<'_, Postgres>, task: Uuid, actor: Uuid, kind: &str, old: (&str, i16), new: (&str, i16), note: Option<&str>, interim: Option<&str>, result: Option<&str>) -> Result<Uuid, EventError> {
    sqlx::query_scalar(
        "INSERT INTO task_progress_updates (task_id, updated_by, kind, old_status, new_status, old_progress, new_progress, note, interim_result, result) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id",
    )
    .bind(task)
    .bind(actor)
    .bind(kind)
    .bind(old.0)
    .bind(new.0)
    .bind(old.1)
    .bind(new.1)
    .bind(note)
    .bind(interim)
    .bind(result)
    .fetch_one(&mut **tx)
    .await
    .map_err(db_error)
}

pub(super) async fn task_status_history(tx: &mut Transaction<'_, Postgres>, task: Uuid, old: &str, new: &str, actor: Uuid, note: Option<&str>) -> Result<(), EventError> {
    sqlx::query("INSERT INTO status_histories (entity_type, entity_id, old_status, new_status, actor_id, note) VALUES ('task', $1, $2, $3, $4, $5)")
        .bind(task)
        .bind(old)
        .bind(new)
        .bind(actor)
        .bind(note)
        .execute(&mut **tx)
        .await
        .map(|_| ())
        .map_err(db_error)
}

/// Đổi trạng thái có khóa theo trạng thái cũ; trả công việc sau khi đổi
pub(super) async fn set_task_status(tx: &mut Transaction<'_, Postgres>, id: Uuid, from: &str, to: &str) -> Result<EventTask, EventError> {
    let row = sqlx::query("UPDATE event_tasks SET status = $3, updated_at = now() WHERE id = $1 AND status = $2 RETURNING *")
        .bind(id)
        .bind(from)
        .bind(to)
        .fetch_optional(&mut **tx)
        .await
        .map_err(db_error)?
        .ok_or(EventError::Conflict)?;
    Ok(task_row(row))
}

impl PgEventRepository {
    pub(super) async fn my_tasks(&self, user: Uuid) -> Result<Vec<TaskDetail>, EventError> {
        let rows = sqlx::query(&format!(
            "{DETAIL_SELECT} WHERE EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id = $1) \
             ORDER BY (t.status IN ('done')) , t.due_date NULLS LAST, t.created_at LIMIT 500"
        ))
        .bind(user)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;
        Ok(rows.into_iter().map(detail_row).collect())
    }

    pub(super) async fn task_detail(&self, id: Uuid) -> Result<Option<TaskDetail>, EventError> {
        let row = sqlx::query(&format!("{DETAIL_SELECT} WHERE t.id = $1")).bind(id).fetch_optional(&self.pool).await.map_err(db_error)?;
        Ok(row.map(detail_row))
    }

    pub(super) async fn task_updates(&self, id: Uuid) -> Result<Vec<TaskUpdate>, EventError> {
        let rows = sqlx::query("SELECT * FROM task_progress_updates WHERE task_id = $1 ORDER BY created_at DESC, id LIMIT 500")
            .bind(id)
            .fetch_all(&self.pool)
            .await
            .map_err(db_error)?;
        Ok(rows.iter().map(update_row).collect())
    }

    pub(super) async fn start_task(&self, id: Uuid, actor: Uuid, note: Option<String>, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let (status, progress) = lock_task(&mut tx, id).await?;
        if status != "assigned" {
            return Err(EventError::Conflict);
        }
        let task = set_task_status(&mut tx, id, "assigned", "in_progress").await?;
        log_update(&mut tx, id, actor, "start", ("assigned", progress), ("in_progress", progress), note.as_deref(), None, None).await?;
        task_status_history(&mut tx, id, "assigned", "in_progress", actor, note.as_deref().or(Some("Bắt đầu thực hiện"))).await?;
        write_outbox(&mut tx, &outbox(&task)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(task)
    }

    pub(super) async fn progress_task(&self, id: Uuid, actor: Uuid, progress: i16, note: String, interim: Option<String>) -> Result<EventTask, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let (status, old_progress) = lock_task(&mut tx, id).await?;
        if status != "in_progress" {
            return Err(EventError::Conflict);
        }
        let row = sqlx::query("UPDATE event_tasks SET progress_percent = $2, updated_at = now() WHERE id = $1 AND status = 'in_progress' RETURNING *")
            .bind(id)
            .bind(progress)
            .fetch_optional(&mut *tx)
            .await
            .map_err(db_error)?
            .ok_or(EventError::Conflict)?;
        log_update(&mut tx, id, actor, "progress", ("in_progress", old_progress), ("in_progress", progress), Some(&note), interim.as_deref(), None).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(task_row(row))
    }

    pub(super) async fn report_task_issue(&self, id: Uuid, actor: Uuid, title: String, description: Option<String>, outbox: Outbox<'_, EventIssue>) -> Result<EventIssue, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let (status, progress) = lock_task(&mut tx, id).await?;
        if !matches!(status.as_str(), "assigned" | "in_progress") {
            return Err(EventError::Conflict);
        }
        let r = sqlx::query(
            "INSERT INTO event_issues (event_id, task_id, title, description, reported_by) \
             SELECT event_id, id, $2, $3, $4 FROM event_tasks WHERE id = $1 RETURNING *",
        )
        .bind(id)
        .bind(&title)
        .bind(&description)
        .bind(actor)
        .fetch_one(&mut *tx)
        .await
        .map_err(db_error)?;
        let issue = EventIssue {
            id: r.get("id"),
            event_id: r.get("event_id"),
            task_id: r.get("task_id"),
            title: r.get("title"),
            description: r.get("description"),
            severity: r.get("severity"),
            status: r.get("status"),
            reported_by: r.get("reported_by"),
            created_at: r.get("created_at"),
        };
        // UC-11 8b7: công việc giữ nguyên trạng thái; lịch sử ghi lại lần báo vấn đề
        log_update(&mut tx, id, actor, "issue", (&status, progress), (&status, progress), Some(&title), None, description.as_deref()).await?;
        write_outbox(&mut tx, &outbox(&issue)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(issue)
    }

    pub(super) async fn create_task_report(&self, id: Uuid, actor: Uuid, result: Option<String>) -> Result<TaskReport, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let (status, progress) = lock_task(&mut tx, id).await?;
        if status != "in_progress" {
            return Err(EventError::Conflict);
        }
        let report_id = log_update(&mut tx, id, actor, "report", ("in_progress", progress), ("in_progress", progress), None, None, result.as_deref()).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(TaskReport { report_id, task_id: id })
    }

    pub(super) async fn task_report_author(&self, id: Uuid, report_id: Uuid) -> Result<Option<Uuid>, EventError> {
        sqlx::query_scalar("SELECT updated_by FROM task_progress_updates WHERE id = $1 AND task_id = $2 AND kind = 'report'")
            .bind(report_id)
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_error)
    }

    pub(super) async fn submit_task(&self, id: Uuid, actor: Uuid, report_id: Uuid, result: String, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let (status, progress) = lock_task(&mut tx, id).await?;
        if status != "in_progress" {
            return Err(EventError::Conflict);
        }
        // Kết quả chốt ghi vào báo cáo có minh chứng (để UC-12 xem cùng chỗ) và vào bản ghi "submit"
        sqlx::query("UPDATE task_progress_updates SET result = $3 WHERE id = $1 AND task_id = $2 AND kind = 'report'")
            .bind(report_id)
            .bind(id)
            .bind(&result)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?;
        let task = set_task_status(&mut tx, id, "in_progress", "pending_review").await?;
        let note = format!("Gửi xác nhận hoàn thành – báo cáo {report_id}");
        log_update(&mut tx, id, actor, "submit", ("in_progress", progress), ("pending_review", progress), Some(&note), None, Some(&result)).await?;
        task_status_history(&mut tx, id, "in_progress", "pending_review", actor, Some("Gửi xác nhận hoàn thành")).await?;
        write_outbox(&mut tx, &outbox(&task)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(task)
    }
}
