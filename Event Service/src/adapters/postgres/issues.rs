//! T-403 / UC-15: sổ vấn đề – mỗi thao tác ghi là 1 giao dịch (khóa dòng vấn đề, ghi lần xử lý, đổi trạng thái,
//! status_histories entity 'issue', outbox).
use super::*;
use chrono::Utc;
use sqlx::{Postgres, Transaction};

const ISSUE_SELECT: &str = "SELECT i.*, (SELECT t.title FROM event_tasks t WHERE t.id=i.task_id) AS task_title,
    (SELECT count(*) FROM issue_resolutions r WHERE r.issue_id=i.id) AS resolution_count,
    (SELECT r.result FROM issue_resolutions r WHERE r.issue_id=i.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1) AS last_result,
    (SELECT r.handled_at FROM issue_resolutions r WHERE r.issue_id=i.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1) AS last_handled_at
    FROM event_issues i";

fn issue_row(r: &PgRow) -> Issue {
    Issue {
        id: r.get("id"),
        event_id: r.get("event_id"),
        task_id: r.get("task_id"),
        task_title: r.try_get("task_title").unwrap_or_default(),
        title: r.get("title"),
        description: r.get("description"),
        severity: r.get("severity"),
        source: r.get("source"),
        status: r.get("status"),
        reported_by: r.get("reported_by"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
        resolution_count: r.try_get("resolution_count").unwrap_or_default(),
        last_result: r.try_get("last_result").unwrap_or_default(),
        last_handled_at: r.try_get("last_handled_at").unwrap_or_default(),
    }
}

fn resolution_row(r: &PgRow) -> IssueResolution {
    IssueResolution {
        id: r.get("id"),
        issue_id: r.get("issue_id"),
        solution: r.get("solution"),
        result: r.get("result"),
        performer: r.get("performer"),
        handled_at: r.get("handled_at"),
        note: r.get("note"),
        recorded_by: r.get("recorded_by"),
        created_at: r.get("created_at"),
    }
}

async fn load_issue(conn: &mut sqlx::PgConnection, id: Uuid) -> Result<Issue, EventError> {
    let row = sqlx::query(&format!("{ISSUE_SELECT} WHERE i.id=$1")).bind(id).fetch_optional(&mut *conn).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
    Ok(issue_row(&row))
}

async fn issue_history(tx: &mut Transaction<'_, Postgres>, id: Uuid, old: Option<&str>, new: &str, actor: Uuid, note: Option<&str>) -> Result<(), EventError> {
    sqlx::query("INSERT INTO status_histories(entity_type,entity_id,old_status,new_status,actor_id,note) VALUES('issue',$1,$2,$3,$4,$5)")
        .bind(id).bind(old).bind(new).bind(actor).bind(note)
        .execute(&mut **tx).await.map(|_| ()).map_err(db_error)
}

async fn insert_issue(tx: &mut Transaction<'_, Postgres>, event_id: Uuid, reporter: Uuid, actor: Uuid, i: &NewIssue) -> Result<Uuid, EventError> {
    let id: Uuid = sqlx::query_scalar("INSERT INTO event_issues(event_id,task_id,title,description,severity,source,reported_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id")
        .bind(event_id).bind(i.task_id).bind(&i.title).bind(&i.description)
        .bind(i.severity.as_deref().unwrap_or("medium")).bind(i.source.as_deref().unwrap_or("manager")).bind(reporter)
        .fetch_one(&mut **tx).await.map_err(db_error)?;
    issue_history(tx, id, None, "unresolved", actor, Some("Ghi nhận vấn đề")).await?;
    Ok(id)
}

impl PgEventRepository {
    pub(super) async fn list_issues(&self, event_id: Uuid, reporter: Option<Uuid>, status: Option<&str>) -> Result<Vec<Issue>, EventError> {
        let rows = sqlx::query(&format!("{ISSUE_SELECT} WHERE i.event_id=$1 AND ($2::uuid IS NULL OR i.reported_by=$2) AND ($3::text IS NULL OR i.status=$3)
                ORDER BY (i.status='unresolved') DESC, CASE i.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, i.created_at DESC"))
            .bind(event_id).bind(reporter).bind(status).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.iter().map(issue_row).collect())
    }
    pub(super) async fn get_issue(&self, id: Uuid) -> Result<Issue, EventError> {
        let mut conn = self.pool.acquire().await.map_err(db_error)?;
        load_issue(&mut conn, id).await
    }
    pub(super) async fn issue_resolutions(&self, id: Uuid) -> Result<Vec<IssueResolution>, EventError> {
        let rows = sqlx::query("SELECT * FROM issue_resolutions WHERE issue_id=$1 ORDER BY created_at, id").bind(id).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.iter().map(resolution_row).collect())
    }
    pub(super) async fn create_issue(&self, event_id: Uuid, actor: Uuid, i: NewIssue, outbox: Outbox<'_, Issue>) -> Result<Issue, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let id = insert_issue(&mut tx, event_id, actor, actor, &i).await?;
        let saved = load_issue(&mut tx, id).await?;
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }
    pub(super) async fn update_issue_severity(&self, id: Uuid, actor: Uuid, severity: &str) -> Result<Issue, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let (old, status): (String, String) = sqlx::query_as("SELECT severity, status FROM event_issues WHERE id=$1 FOR UPDATE")
            .bind(id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        if old != severity {
            sqlx::query("UPDATE event_issues SET severity=$2, updated_at=now() WHERE id=$1").bind(id).bind(severity).execute(&mut *tx).await.map_err(db_error)?;
            let note = format!("Đổi mức độ: {} → {}", issue_severity_label(&old), issue_severity_label(severity));
            issue_history(&mut tx, id, Some(&status), &status, actor, Some(&note)).await?;
        }
        let saved = load_issue(&mut tx, id).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }
    /// UC-15 bước 11–12 / 12a: lưu lần xử lý + đổi trạng thái (mở lại nếu kết quả "Đang xử lý") trong 1 giao dịch
    pub(super) async fn add_issue_resolution(&self, id: Uuid, actor: Uuid, r: NewResolution, outbox: Outbox<'_, Issue>) -> Result<Issue, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let current: String = sqlx::query_scalar("SELECT status FROM event_issues WHERE id=$1 FOR UPDATE")
            .bind(id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        sqlx::query("INSERT INTO issue_resolutions(issue_id,solution,result,performer,handled_at,note,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7)")
            .bind(id).bind(&r.solution).bind(&r.result).bind(&r.performer).bind(r.handled_at.unwrap_or_else(Utc::now)).bind(&r.note).bind(actor)
            .execute(&mut *tx).await.map_err(db_error)?;
        let next = issue_status_after(&r.result);
        sqlx::query("UPDATE event_issues SET status=$2, updated_at=now() WHERE id=$1").bind(id).bind(next).execute(&mut *tx).await.map_err(db_error)?;
        let note = if current == next {
            format!("Ghi nhận xử lý ({})", if r.result == "resolved" { "Đã xử lý" } else { "Đang xử lý" })
        } else if next == "unresolved" {
            "Mở lại – kết quả xử lý: Đang xử lý".to_owned()
        } else {
            "Ghi nhận xử lý – Đã xử lý".to_owned()
        };
        issue_history(&mut tx, id, Some(&current), next, actor, Some(&note)).await?;
        let saved = load_issue(&mut tx, id).await?;
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }
    /// Chuyển ghi chú công việc thành vấn đề: khóa ghi chú (chưa chuyển), tạo vấn đề (người báo = người ghi chú),
    /// gắn liên kết và đóng ghi chú kèm kết quả "Đã chuyển thành vấn đề"
    pub(super) async fn promote_task_note(&self, note_id: Uuid, event_id: Uuid, actor: Uuid, i: NewIssue, outbox: Outbox<'_, Issue>) -> Result<(Issue, TaskNote), EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let (author, linked): (Uuid, Option<Uuid>) = sqlx::query_as("SELECT author_id, issue_id FROM task_notes WHERE id=$1 FOR UPDATE")
            .bind(note_id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        if linked.is_some() {
            return Err(EventError::Locked("Ghi chú đã được chuyển thành vấn đề".into()));
        }
        let id = insert_issue(&mut tx, event_id, author, actor, &i).await?;
        let row = sqlx::query("UPDATE task_notes SET issue_id=$2, status='resolved', resolution=COALESCE(resolution,'Đã chuyển thành vấn đề – theo dõi ở tab Vấn đề'), resolved_by=COALESCE(resolved_by,$3), resolved_at=COALESCE(resolved_at,now()) WHERE id=$1 RETURNING *")
            .bind(note_id).bind(id).bind(actor).fetch_one(&mut *tx).await.map_err(db_error)?;
        let note = super::collaboration::note_row(&row);
        let saved = load_issue(&mut tx, id).await?;
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok((saved, note))
    }
}
