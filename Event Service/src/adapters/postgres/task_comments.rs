//! Góp ý của khách hàng trong công việc (task_comments)
use super::*;

fn comment_row(r: &PgRow) -> TaskComment {
    TaskComment {
        id: r.get("id"),
        task_id: r.get("task_id"),
        sender_id: r.get("sender_id"),
        sender_role: r.get("sender_role"),
        content: r.get("content"),
        file_ids: r.get("file_ids"),
        created_at: r.get("created_at"),
    }
}

impl PgEventRepository {
    pub(super) async fn task_comments(&self, task_id: Uuid) -> Result<Vec<TaskComment>, EventError> {
        let rows = sqlx::query("SELECT * FROM task_comments WHERE task_id=$1 ORDER BY created_at, id").bind(task_id).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.iter().map(comment_row).collect())
    }

    pub(super) async fn add_task_comment(&self, task_id: Uuid, actor: Uuid, role: &str, input: NewTaskComment, outbox: Outbox<'_, TaskComment>) -> Result<TaskComment, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let row = sqlx::query("INSERT INTO task_comments(task_id,sender_id,sender_role,content,file_ids) VALUES($1,$2,$3,$4,$5) RETURNING *")
            .bind(task_id).bind(actor).bind(role).bind(&input.content).bind(&input.file_ids).fetch_one(&mut *tx).await.map_err(db_error)?;
        let saved = comment_row(&row);
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }
}
