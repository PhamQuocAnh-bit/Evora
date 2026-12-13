//! UC-12 (T-305): QLSK xác nhận / yêu cầu làm lại, nhắc nhở, gia hạn, phân công lại; job báo trễ hạn.
//! Mỗi thao tác 1 giao dịch: khóa công việc, kiểm trạng thái, ghi lịch sử kèm lý do (7b6) + outbox trước commit.

use chrono::{DateTime, Utc};

use super::task_execution::{lock_task, log_update, set_task_status, task_status_history};
use super::*;

/// Hạn dạng ISO dùng làm khóa "đã báo trễ cho hạn này" (so cùng biểu thức ở SQL)
const DUE_KEY: &str = "to_char(t.due_date AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')";

impl PgEventRepository {
    pub(super) async fn latest_task_report(&self, id: Uuid) -> Result<Option<Uuid>, EventError> {
        sqlx::query_scalar("SELECT id FROM task_progress_updates WHERE task_id = $1 AND kind = 'report' ORDER BY created_at DESC, id LIMIT 1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_error)
    }

    pub(super) async fn review_task(&self, id: Uuid, actor: Uuid, approve: bool, note: Option<String>, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let (status, progress) = lock_task(&mut tx, id).await?;
        if status != "pending_review" {
            return Err(EventError::Conflict);
        }
        let (to, new_progress) = if approve { ("done", 100) } else { ("in_progress", progress) };
        let mut task = set_task_status(&mut tx, id, "pending_review", to).await?;
        if approve {
            let row = sqlx::query("UPDATE event_tasks SET progress_percent = 100, updated_at = now() WHERE id = $1 RETURNING *").bind(id).fetch_one(&mut *tx).await.map_err(db_error)?;
            task = task_row(row);
        }
        // Bước 14: người + thời điểm xác nhận = updated_by / created_at của bản review (Q-T305-3)
        log_update(&mut tx, id, actor, "review", ("pending_review", progress), (to, new_progress), note.as_deref(), None, None).await?;
        let history = if approve { note.clone().or(Some("Xác nhận hoàn thành".into())) } else { note.clone() };
        task_status_history(&mut tx, id, "pending_review", to, actor, history.as_deref()).await?;
        write_outbox(&mut tx, &outbox(&task)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(task)
    }

    pub(super) async fn remind_task(&self, id: Uuid, actor: Uuid, note: Option<String>, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let (status, progress) = lock_task(&mut tx, id).await?;
        if !matches!(status.as_str(), "assigned" | "in_progress") {
            return Err(EventError::Conflict);
        }
        log_update(&mut tx, id, actor, "remind", (&status, progress), (&status, progress), note.as_deref().or(Some("Nhắc nhở tiến độ")), None, None).await?;
        let task = task_row(sqlx::query("SELECT * FROM event_tasks WHERE id = $1").bind(id).fetch_one(&mut *tx).await.map_err(db_error)?);
        write_outbox(&mut tx, &outbox(&task)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(task)
    }

    pub(super) async fn change_task_due(&self, id: Uuid, actor: Uuid, due: DateTime<Utc>, reason: String, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let (status, progress) = lock_task(&mut tx, id).await?;
        if status == "done" {
            return Err(EventError::Conflict);
        }
        let old: Option<DateTime<Utc>> = sqlx::query_scalar("SELECT due_date FROM event_tasks WHERE id = $1").bind(id).fetch_one(&mut *tx).await.map_err(db_error)?;
        let row = sqlx::query("UPDATE event_tasks SET due_date = $2, updated_at = now() WHERE id = $1 AND status <> 'done' RETURNING *")
            .bind(id)
            .bind(due)
            .fetch_optional(&mut *tx)
            .await
            .map_err(db_error)?
            .ok_or(EventError::Conflict)?;
        let fmt = |d: Option<DateTime<Utc>>| d.map(|d| d.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)).unwrap_or_else(|| "(chưa có)".into());
        let note = format!("Điều chỉnh thời hạn: {} → {} – Lý do: {reason}", fmt(old), fmt(Some(due)));
        log_update(&mut tx, id, actor, "extend", (&status, progress), (&status, progress), Some(&note), None, None).await?;
        let task = task_row(row);
        write_outbox(&mut tx, &outbox(&task)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(task)
    }

    pub(super) async fn reassign_task(&self, id: Uuid, actor: Uuid, from: Uuid, to: Uuid, reason: String, outbox: Outbox<'_, EventTask>) -> Result<EventTask, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let (status, progress) = lock_task(&mut tx, id).await?;
        if matches!(status.as_str(), "pending_review" | "done") {
            return Err(EventError::Conflict);
        }
        // Người thay giữ vai trò của người bị thay (phụ trách chính / phối hợp)
        let role: Option<String> = sqlx::query_scalar("DELETE FROM task_assignees WHERE task_id = $1 AND user_id = $2 RETURNING assignee_role").bind(id).bind(from).fetch_optional(&mut *tx).await.map_err(db_error)?;
        let Some(role) = role else {
            return Err(EventError::Validation("Người được thay không thực hiện công việc này".into()));
        };
        let added = sqlx::query("INSERT INTO task_assignees (task_id, user_id, assigned_by, note, assignee_role) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (task_id, user_id) DO NOTHING")
            .bind(id)
            .bind(to)
            .bind(actor)
            .bind(&reason)
            .bind(&role)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?
            .rows_affected();
        if added == 0 {
            return Err(EventError::Validation("Người được giao mới đã thực hiện công việc này".into()));
        }
        sqlx::query("INSERT INTO event_members (event_id, user_id, role_in_event, added_by) SELECT event_id, $2, 'event_staff', $3 FROM event_tasks WHERE id = $1 ON CONFLICT (event_id, user_id) DO NOTHING")
            .bind(id)
            .bind(to)
            .bind(actor)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?;
        let note = format!("Phân công lại: {from} → {to} – Lý do: {reason}");
        log_update(&mut tx, id, actor, "reassign", (&status, progress), (&status, progress), Some(&note), None, None).await?;
        let row = sqlx::query("SELECT t.*, ARRAY(SELECT ta.user_id FROM task_assignees ta WHERE ta.task_id = t.id ORDER BY ta.user_id) AS assignee_ids FROM event_tasks t WHERE t.id = $1")
            .bind(id)
            .fetch_one(&mut *tx)
            .await
            .map_err(db_error)?;
        let task = task_row(row);
        write_outbox(&mut tx, &outbox(&task)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(task)
    }

    pub(super) async fn overdue_unnotified(&self, limit: i64) -> Result<Vec<OverdueTask>, EventError> {
        let rows = sqlx::query(&format!(
            "SELECT t.id, t.title, t.event_id, e.name AS event_name, e.event_manager_id, t.due_date FROM event_tasks t JOIN events e ON e.id = t.event_id \
             WHERE t.due_date < now() AND t.status NOT IN ('done', 'pending_review') AND e.status IN ('assigned', 'in_progress') \
             AND NOT EXISTS (SELECT 1 FROM task_progress_updates u WHERE u.task_id = t.id AND u.kind = 'overdue' AND u.note = {DUE_KEY}) \
             ORDER BY t.due_date LIMIT $1"
        ))
        .bind(limit)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;
        Ok(rows
            .iter()
            .map(|r| OverdueTask { task_id: r.get("id"), title: r.get("title"), event_id: r.get("event_id"), event_name: r.get("event_name"), event_manager_id: r.get("event_manager_id"), due_date: r.get("due_date") })
            .collect())
    }

    pub(super) async fn mark_overdue_notified(&self, item: &OverdueTask, outbox: Outbox<'_, OverdueTask>) -> Result<bool, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        // Khóa công việc rồi kiểm lại (hạn chưa đổi, vẫn trễ, chưa báo) – hai tiến trình chạy song song không báo trùng
        let row = sqlx::query(&format!(
            "SELECT t.status, t.progress_percent, {DUE_KEY} AS due_key FROM event_tasks t WHERE t.id = $1 AND t.due_date = $2 \
             AND t.due_date < now() AND t.status NOT IN ('done', 'pending_review') FOR UPDATE"
        ))
        .bind(item.task_id)
        .bind(item.due_date)
        .fetch_optional(&mut *tx)
        .await
        .map_err(db_error)?;
        let Some(row) = row else { return Ok(false) };
        let (status, progress, key): (String, i16, String) = (row.get("status"), row.get("progress_percent"), row.get("due_key"));
        let already: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM task_progress_updates WHERE task_id = $1 AND kind = 'overdue' AND note = $2)")
            .bind(item.task_id)
            .bind(&key)
            .fetch_one(&mut *tx)
            .await
            .map_err(db_error)?;
        if already {
            return Ok(false);
        }
        // Người ghi = QLSK phụ trách (hệ thống thay mặt); note = hạn đã quá (khóa chống báo trùng)
        log_update(&mut tx, item.task_id, item.event_manager_id, "overdue", (&status, progress), (&status, progress), Some(&key), None, None).await?;
        write_outbox(&mut tx, &outbox(item)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(true)
    }
}
