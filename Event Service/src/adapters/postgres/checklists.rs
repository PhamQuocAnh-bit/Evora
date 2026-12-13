//! Checklist cá nhân trong công việc – mọi câu lệnh lọc theo owner_id (người khác không đọc / sửa được)
use super::*;

fn item(r: &sqlx::postgres::PgRow) -> ChecklistItem {
    ChecklistItem { id: r.get("id"), task_id: r.get("task_id"), content: r.get("content"), is_done: r.get("is_done"), created_at: r.get("created_at"), done_at: r.get("done_at") }
}

impl PgEventRepository {
    pub(super) async fn list_checklist(&self, task_id: Uuid, owner: Uuid) -> Result<Vec<ChecklistItem>, EventError> {
        let rows = sqlx::query("SELECT * FROM task_checklist_items WHERE task_id=$1 AND owner_id=$2 ORDER BY created_at, id").bind(task_id).bind(owner).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.iter().map(item).collect())
    }
    pub(super) async fn add_checklist_item(&self, task_id: Uuid, owner: Uuid, content: &str) -> Result<ChecklistItem, EventError> {
        let r = sqlx::query("INSERT INTO task_checklist_items(task_id,owner_id,content) VALUES($1,$2,$3) RETURNING *").bind(task_id).bind(owner).bind(content).fetch_one(&self.pool).await.map_err(db_error)?;
        Ok(item(&r))
    }
    pub(super) async fn update_checklist_item(&self, id: Uuid, owner: Uuid, content: Option<&str>, done: Option<bool>) -> Result<Option<ChecklistItem>, EventError> {
        let r = sqlx::query("UPDATE task_checklist_items SET content=COALESCE($3,content), is_done=COALESCE($4,is_done), done_at=CASE WHEN $4 IS NULL THEN done_at WHEN $4 THEN COALESCE(done_at,now()) ELSE NULL END WHERE id=$1 AND owner_id=$2 RETURNING *")
            .bind(id).bind(owner).bind(content).bind(done).fetch_optional(&self.pool).await.map_err(db_error)?;
        Ok(r.as_ref().map(item))
    }
    pub(super) async fn checklist_task(&self, id: Uuid, owner: Uuid) -> Result<Option<Uuid>, EventError> {
        sqlx::query_scalar("SELECT task_id FROM task_checklist_items WHERE id=$1 AND owner_id=$2").bind(id).bind(owner).fetch_optional(&self.pool).await.map_err(db_error)
    }
    pub(super) async fn delete_checklist_item(&self, id: Uuid, owner: Uuid) -> Result<bool, EventError> {
        let done = sqlx::query("DELETE FROM task_checklist_items WHERE id=$1 AND owner_id=$2").bind(id).bind(owner).execute(&self.pool).await.map_err(db_error)?;
        Ok(done.rows_affected() > 0)
    }
}
