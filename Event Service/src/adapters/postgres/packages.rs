//! Gói sự kiện cố định: đọc kèm hạng mục + công việc, lưu (thay toàn bộ) trong một giao dịch, gắn gói vào hồ sơ.

use super::*;
use sqlx::types::Json;

fn item_row(r: &PgRow) -> PackageItem {
    PackageItem {
        id: r.get("id"),
        line_no: r.get("line_no"),
        category: r.get("category"),
        item_name: r.get("item_name"),
        description: r.get("description"),
        unit: r.get("unit"),
        quantity: r.get("quantity"),
        days: r.get("days"),
        unit_price: r.get("unit_price"),
        unit_cost: Some(r.get("unit_cost")),
        details: r.try_get::<Json<Vec<ItemDetail>>, _>("details").map(|j| j.0).unwrap_or_default(),
        note: r.get("note"),
    }
}

fn task_row_of(r: &PgRow) -> PackageTask {
    PackageTask {
        id: Some(r.get("id")),
        line_no: r.get("line_no"),
        item_line_no: r.get("item_line_no"),
        phase_name: r.get("phase_name"),
        title: r.get("title"),
        description: r.get("description"),
        start_offset_days: r.get("start_offset_days"),
        due_offset_days: r.get("due_offset_days"),
        priority: r.get("priority"),
        estimated_hours: r.get("estimated_hours"),
        deliverable: r.get("deliverable"),
        planned_resources: r.try_get::<Json<Vec<PlannedResource>>, _>("planned_resources").map(|j| j.0).unwrap_or_default(),
    }
}

/// Giá trọn gói tính lại từ hạng mục (cùng công thức báo giá)
fn priced(r: &PgRow, items: Vec<PackageItem>, tasks: Vec<PackageTask>) -> EventPackage {
    let vat_rate: i16 = r.get("vat_rate");
    let subtotal: i64 = items.iter().map(|i| i.quantity as i64 * i.days as i64 * i.unit_price).sum();
    EventPackage {
        id: r.get("id"),
        code: r.get("code"),
        name: r.get("name"),
        event_type: r.get("event_type"),
        description: r.get("description"),
        guest_count: r.get("guest_count"),
        duration_hours: r.get("duration_hours"),
        vat_rate,
        service_groups: r.get("service_groups"),
        is_active: r.get("is_active"),
        sort_order: r.get("sort_order"),
        price_total: quotation_grand_total(subtotal, 0, vat_rate).unwrap_or(subtotal),
        items,
        tasks,
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    }
}

impl PgEventRepository {
    pub(super) async fn list_packages(&self, include_inactive: bool) -> Result<Vec<EventPackage>, EventError> {
        let rows = sqlx::query("SELECT * FROM event_packages WHERE ($1 OR is_active) ORDER BY sort_order, code").bind(include_inactive).fetch_all(&self.pool).await.map_err(db_error)?;
        let ids: Vec<Uuid> = rows.iter().map(|r| r.get("id")).collect();
        let items = sqlx::query("SELECT * FROM event_package_items WHERE package_id = ANY($1) ORDER BY line_no").bind(&ids).fetch_all(&self.pool).await.map_err(db_error)?;
        let tasks = sqlx::query("SELECT * FROM event_package_tasks WHERE package_id = ANY($1) ORDER BY line_no").bind(&ids).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows
            .iter()
            .map(|r| {
                let id: Uuid = r.get("id");
                let own_items = items.iter().filter(|i| i.get::<Uuid, _>("package_id") == id).map(item_row).collect();
                let own_tasks = tasks.iter().filter(|t| t.get::<Uuid, _>("package_id") == id).map(task_row_of).collect();
                priced(r, own_items, own_tasks)
            })
            .collect())
    }

    pub(super) async fn get_package(&self, id: Uuid) -> Result<Option<EventPackage>, EventError> {
        let Some(row) = sqlx::query("SELECT * FROM event_packages WHERE id=$1").bind(id).fetch_optional(&self.pool).await.map_err(db_error)? else {
            return Ok(None);
        };
        let items = sqlx::query("SELECT * FROM event_package_items WHERE package_id=$1 ORDER BY line_no").bind(id).fetch_all(&self.pool).await.map_err(db_error)?;
        let tasks = sqlx::query("SELECT * FROM event_package_tasks WHERE package_id=$1 ORDER BY line_no").bind(id).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(Some(priced(&row, items.iter().map(item_row).collect(), tasks.iter().map(task_row_of).collect())))
    }

    /// Tạo (id = None) hoặc sửa gói – thay toàn bộ hạng mục + công việc trong một giao dịch. Trùng mã ⇒ 409.
    pub(super) async fn save_package(&self, id: Option<Uuid>, actor: Uuid, i: &PackageInput) -> Result<Uuid, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let id: Uuid = match id {
            Some(id) => sqlx::query_scalar("UPDATE event_packages SET code=$2,name=$3,event_type=$4,description=$5,guest_count=$6,duration_hours=$7,vat_rate=$8,service_groups=$9,is_active=$10,sort_order=$11,updated_at=now() WHERE id=$1 RETURNING id")
                .bind(id).bind(&i.code).bind(&i.name).bind(&i.event_type).bind(&i.description).bind(i.guest_count).bind(i.duration_hours).bind(i.vat_rate).bind(&i.service_groups).bind(i.is_active).bind(i.sort_order)
                .fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::NotFound)?,
            None => sqlx::query_scalar("INSERT INTO event_packages(code,name,event_type,description,guest_count,duration_hours,vat_rate,service_groups,is_active,sort_order,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id")
                .bind(&i.code).bind(&i.name).bind(&i.event_type).bind(&i.description).bind(i.guest_count).bind(i.duration_hours).bind(i.vat_rate).bind(&i.service_groups).bind(i.is_active).bind(i.sort_order).bind(actor)
                .fetch_one(&mut *tx).await.map_err(db_error)?,
        };
        sqlx::query("DELETE FROM event_package_items WHERE package_id=$1").bind(id).execute(&mut *tx).await.map_err(db_error)?;
        sqlx::query("DELETE FROM event_package_tasks WHERE package_id=$1").bind(id).execute(&mut *tx).await.map_err(db_error)?;
        for (n, item) in i.items.iter().enumerate() {
            sqlx::query("INSERT INTO event_package_items(package_id,line_no,category,item_name,description,unit,quantity,days,unit_price,unit_cost,details,note) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)")
                .bind(id).bind(n as i32 + 1).bind(&item.category).bind(&item.item_name).bind(&item.description).bind(&item.unit).bind(item.quantity).bind(item.days).bind(item.unit_price).bind(item.unit_cost).bind(Json(&item.details)).bind(&item.note)
                .execute(&mut *tx).await.map_err(db_error)?;
        }
        for (n, task) in i.tasks.iter().enumerate() {
            sqlx::query("INSERT INTO event_package_tasks(package_id,line_no,phase_name,title,description,start_offset_days,due_offset_days,priority,estimated_hours,deliverable,planned_resources,item_line_no) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)")
                .bind(id).bind(n as i32 + 1).bind(&task.phase_name).bind(&task.title).bind(&task.description).bind(task.start_offset_days).bind(task.due_offset_days).bind(&task.priority).bind(task.estimated_hours).bind(&task.deliverable).bind(Json(&task.planned_resources)).bind(task.item_line_no)
                .execute(&mut *tx).await.map_err(db_error)?;
        }
        tx.commit().await.map_err(db_error)?;
        Ok(id)
    }

    pub(super) async fn save_package_snapshot(&self, request_id: Uuid, package: &EventPackage) -> Result<(), EventError> {
        sqlx::query("UPDATE event_requests SET package_snapshot=$2 WHERE id=$1").bind(request_id).bind(Json(package)).execute(&self.pool).await.map(|_| ()).map_err(db_error)
    }

    pub(super) async fn package_snapshot(&self, request_id: Uuid) -> Result<Option<EventPackage>, EventError> {
        let row = sqlx::query("SELECT package_snapshot FROM event_requests WHERE id=$1").bind(request_id).fetch_optional(&self.pool).await.map_err(db_error)?.ok_or(EventError::NotFound)?;
        Ok(row.get::<Option<Json<EventPackage>>, _>("package_snapshot").map(|snapshot| snapshot.0))
    }

    /// Gắn / bỏ gói cho hồ sơ. Gắn gói thì điền số khách, ngân sách (= giá gói), thời lượng, nhóm dịch vụ trong CÙNG câu lệnh.
    pub(super) async fn set_request_package(&self, request_id: Uuid, package: Option<&EventPackage>) -> Result<EventRequest, EventError> {
        let row = match package {
            Some(p) => sqlx::query("UPDATE event_requests SET package_id=$2, guest_count=$3, expected_budget=$4, expected_duration_hours=$5, service_groups=$6, updated_at=now() WHERE id=$1 RETURNING *")
                .bind(request_id).bind(p.id).bind(p.guest_count).bind(p.price_total).bind(p.duration_hours).bind(&p.service_groups)
                .fetch_optional(&self.pool).await,
            None => sqlx::query("UPDATE event_requests SET package_id=NULL, updated_at=now() WHERE id=$1 RETURNING *").bind(request_id).fetch_optional(&self.pool).await,
        };
        Ok(request_row(row.map_err(db_error)?.ok_or(EventError::NotFound)?))
    }
}
