//! Repository PostgreSQL (database `event-file-service`). Chuyển trạng thái bằng `UPDATE … WHERE status = …`
//! để hai lời gọi đồng thời không cùng xử lý một tệp.

use chrono::{DateTime, Utc};
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::{
    domain::{CheckedContent, EntityType, FileError},
    ports::{AttachmentRecord, FileRecord, FileRepository, FileView, NewAttachment, NewFile},
};

pub struct PgFileRepository {
    pool: PgPool,
}
impl PgFileRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn db(error: sqlx::Error) -> FileError {
    tracing::error!(%error, "lỗi cơ sở dữ liệu");
    FileError::Internal
}

#[async_trait::async_trait]
impl FileRepository for PgFileRepository {
    async fn create_pending(&self, file: NewFile, attachment: NewAttachment) -> Result<(), FileError> {
        let mut tx = self.pool.begin().await.map_err(db)?;
        sqlx::query(
            "INSERT INTO files (id, original_name, storage_key, storage_provider, declared_mime, file_kind, size_bytes, status, uploaded_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8)",
        )
        .bind(file.id)
        .bind(&file.original_name)
        .bind(&file.storage_key)
        .bind(file.storage_provider)
        .bind(file.declared_mime)
        .bind(file.file_kind.as_str())
        .bind(file.size_bytes as i64)
        .bind(file.uploaded_by)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
        sqlx::query(
            "INSERT INTO file_attachments (file_id, event_id, entity_type, entity_id, document_type, title, is_customer_visible, attached_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
        )
        .bind(file.id)
        .bind(attachment.event_id)
        .bind(attachment.entity_type.as_str())
        .bind(attachment.entity_id)
        .bind(&attachment.document_type)
        .bind(&attachment.title)
        .bind(attachment.is_customer_visible)
        .bind(file.uploaded_by)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
        tx.commit().await.map_err(db)
    }

    async fn get(&self, id: Uuid) -> Result<Option<FileRecord>, FileError> {
        let row = sqlx::query("SELECT id, original_name, storage_key, declared_mime, mime_type, size_bytes, status, uploaded_by, created_at FROM files WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(db)?;
        row.map(|r| -> Result<FileRecord, sqlx::Error> {
            Ok(FileRecord {
                id: r.try_get("id")?,
                original_name: r.try_get("original_name")?,
                storage_key: r.try_get("storage_key")?,
                declared_mime: r.try_get("declared_mime")?,
                mime_type: r.try_get("mime_type")?,
                size_bytes: r.try_get("size_bytes")?,
                status: r.try_get("status")?,
                uploaded_by: r.try_get("uploaded_by")?,
                created_at: r.try_get("created_at")?,
            })
        })
        .transpose()
        .map_err(db)
    }

    async fn attachments(&self, file_id: Uuid) -> Result<Vec<AttachmentRecord>, FileError> {
        let rows = sqlx::query("SELECT entity_type, entity_id, is_customer_visible FROM file_attachments WHERE file_id = $1 ORDER BY created_at")
            .bind(file_id)
            .fetch_all(&self.pool)
            .await
            .map_err(db)?;
        let mut out = Vec::with_capacity(rows.len());
        for r in rows {
            let raw: String = r.try_get("entity_type").map_err(db)?;
            out.push(AttachmentRecord {
                entity_type: EntityType::parse(&raw).ok_or(FileError::Internal)?,
                entity_id: r.try_get("entity_id").map_err(db)?,
                is_customer_visible: r.try_get("is_customer_visible").map_err(db)?,
            });
        }
        Ok(out)
    }

    async fn mark_active(&self, id: Uuid, checked: &CheckedContent) -> Result<bool, FileError> {
        let result = sqlx::query(
            "UPDATE files SET status = 'active', mime_type = $2, file_kind = $3, sha256 = $4, uploaded_at = now()
             WHERE id = $1 AND status = 'pending'",
        )
        .bind(id)
        .bind(checked.mime)
        .bind(checked.kind.as_str())
        .bind(&checked.sha256)
        .execute(&self.pool)
        .await
        .map_err(db)?;
        Ok(result.rows_affected() == 1)
    }

    async fn mark_rejected(&self, id: Uuid, reason: &str) -> Result<bool, FileError> {
        let result = sqlx::query("UPDATE files SET status = 'rejected', reject_reason = $2 WHERE id = $1 AND status = 'pending'")
            .bind(id)
            .bind(reason)
            .execute(&self.pool)
            .await
            .map_err(db)?;
        Ok(result.rows_affected() == 1)
    }

    async fn soft_delete(&self, id: Uuid) -> Result<bool, FileError> {
        let result = sqlx::query("UPDATE files SET status = 'deleted', deleted_at = now() WHERE id = $1 AND status = 'active'")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(db)?;
        Ok(result.rows_affected() == 1)
    }

    async fn set_customer_visible(&self, id: Uuid, visible: bool) -> Result<bool, FileError> {
        let result = sqlx::query(
            "UPDATE file_attachments SET is_customer_visible = $2 WHERE file_id = $1 AND entity_type = 'task_progress'
             AND ($2 = false OR COALESCE(document_type, 'other') NOT IN ('invoice', 'receipt'))",
        )
        .bind(id)
        .bind(visible)
        .execute(&self.pool)
        .await
        .map_err(db)?;
        Ok(result.rows_affected() > 0)
    }

    async fn list_for_entity(&self, entity_type: EntityType, entity_id: Uuid, customer_only: bool) -> Result<Vec<FileView>, FileError> {
        let rows = sqlx::query(
            "SELECT f.id, f.original_name, f.mime_type, f.file_kind, f.size_bytes, f.status, a.document_type, a.title,
                    a.is_customer_visible, f.uploaded_by, f.uploaded_at
             FROM file_attachments a JOIN files f ON f.id = a.file_id
             WHERE a.entity_type = $1 AND a.entity_id = $2 AND f.status = 'active' AND ($3 = false OR a.is_customer_visible)
             ORDER BY f.uploaded_at DESC NULLS LAST, f.id
             LIMIT 200",
        )
        .bind(entity_type.as_str())
        .bind(entity_id)
        .bind(customer_only)
        .fetch_all(&self.pool)
        .await
        .map_err(db)?;
        rows.into_iter()
            .map(|r| -> Result<FileView, sqlx::Error> {
                Ok(FileView {
                    id: r.try_get("id")?,
                    original_name: r.try_get("original_name")?,
                    mime_type: r.try_get("mime_type")?,
                    file_kind: r.try_get("file_kind")?,
                    size_bytes: r.try_get("size_bytes")?,
                    status: r.try_get("status")?,
                    document_type: r.try_get("document_type")?,
                    title: r.try_get("title")?,
                    is_customer_visible: r.try_get("is_customer_visible")?,
                    uploaded_by: r.try_get("uploaded_by")?,
                    uploaded_at: r.try_get::<Option<DateTime<Utc>>, _>("uploaded_at")?,
                })
            })
            .collect::<Result<_, sqlx::Error>>()
            .map_err(db)
    }

    async fn count_active(&self, entity_type: EntityType, entity_id: Uuid) -> Result<Vec<(String, i64)>, FileError> {
        sqlx::query_as(
            "SELECT COALESCE(a.document_type, 'other'), count(*) FROM file_attachments a JOIN files f ON f.id = a.file_id
             WHERE a.entity_type = $1 AND a.entity_id = $2 AND f.status = 'active' GROUP BY 1 ORDER BY 1",
        )
        .bind(entity_type.as_str())
        .bind(entity_id)
        .fetch_all(&self.pool)
        .await
        .map_err(db)
    }

    async fn stale_pending(&self, before: DateTime<Utc>, limit: i64) -> Result<Vec<Uuid>, FileError> {
        sqlx::query_scalar("SELECT id FROM files WHERE status = 'pending' AND created_at < $1 ORDER BY created_at LIMIT $2")
            .bind(before)
            .bind(limit)
            .fetch_all(&self.pool)
            .await
            .map_err(db)
    }
}
