//! Danh mục dùng chung (catalog_items)
use super::*;

fn catalog_row(r: &PgRow) -> CatalogItem {
    CatalogItem {
        id: r.get("id"),
        kind: CatalogKind::parse(r.get("kind")),
        group_code: r.get("group_code"),
        code: r.get("code"),
        name: r.get("name"),
        description: r.get("description"),
        tone: r.get("tone"),
        sort_order: r.get("sort_order"),
        is_active: r.get("is_active"),
        updated_at: r.get("updated_at"),
    }
}

impl PgEventRepository {
    pub(super) async fn list_catalogs(&self, include_hidden: bool) -> Result<Vec<CatalogItem>, EventError> {
        let rows = sqlx::query("SELECT * FROM catalog_items WHERE ($1 OR is_active) ORDER BY kind, group_code, sort_order, name")
            .bind(include_hidden).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.iter().map(catalog_row).collect())
    }

    pub(super) async fn get_catalog(&self, id: Uuid) -> Result<Option<CatalogItem>, EventError> {
        let row = sqlx::query("SELECT * FROM catalog_items WHERE id=$1").bind(id).fetch_optional(&self.pool).await.map_err(db_error)?;
        Ok(row.as_ref().map(catalog_row))
    }

    pub(super) async fn create_catalog(&self, actor: Uuid, kind: CatalogKind, i: &CatalogInput) -> Result<CatalogItem, EventError> {
        let row = sqlx::query("INSERT INTO catalog_items(kind,name,description,tone,sort_order,is_active,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *")
            .bind(kind.as_str()).bind(&i.name).bind(&i.description).bind(&i.tone).bind(i.sort_order).bind(i.is_active).bind(actor)
            .fetch_one(&self.pool).await.map_err(db_error)?;
        Ok(catalog_row(&row))
    }

    pub(super) async fn update_catalog(&self, id: Uuid, actor: Uuid, i: &CatalogInput) -> Result<CatalogItem, EventError> {
        let row = sqlx::query("UPDATE catalog_items SET name=$2,description=$3,tone=$4,sort_order=$5,is_active=$6,updated_by=$7,updated_at=now() WHERE id=$1 RETURNING *")
            .bind(id).bind(&i.name).bind(&i.description).bind(&i.tone).bind(i.sort_order).bind(i.is_active).bind(actor)
            .fetch_optional(&self.pool).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        Ok(catalog_row(&row))
    }

    pub(super) async fn catalog_in_use(&self, item: &CatalogItem) -> Result<bool, EventError> {
        let sql = match item.kind {
            CatalogKind::EventType => "SELECT EXISTS(SELECT 1 FROM event_requests WHERE event_type=$1) OR EXISTS(SELECT 1 FROM events WHERE event_type=$1) OR EXISTS(SELECT 1 FROM event_packages WHERE event_type=$1)",
            CatalogKind::Service => "SELECT EXISTS(SELECT 1 FROM event_packages WHERE $1 = ANY(service_groups)) OR EXISTS(SELECT 1 FROM event_requests WHERE $1 = ANY(service_groups))",
            CatalogKind::Status => return Ok(true),
        };
        sqlx::query_scalar(sql).bind(&item.name).fetch_one(&self.pool).await.map_err(db_error)
    }

    pub(super) async fn delete_catalog(&self, id: Uuid) -> Result<(), EventError> {
        let done = sqlx::query("DELETE FROM catalog_items WHERE id=$1 AND kind <> 'status'").bind(id).execute(&self.pool).await.map_err(db_error)?;
        if done.rows_affected() == 0 { Err(EventError::NotFound) } else { Ok(()) }
    }
}
