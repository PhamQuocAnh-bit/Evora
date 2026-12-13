use super::*;

impl PgUserRepository {
    /// Một truy vấn duy nhất: lọc khách hàng, đếm tổng/đang hoạt động/bị khóa bằng window function, phân trang.
    /// Tìm kiếm dùng chỉ mục trigram idx_users_search_trgm, sắp xếp dùng idx_users_created.
    pub(super) async fn list_customers(&self, query: &CustomerQuery, limit: i64, offset: i64) -> Result<CustomerPage, UserError> {
        let search = query
            .q
            .as_deref()
            .map(str::trim)
            .filter(|q| !q.is_empty())
            .map(like_pattern);
        let status = query.status.as_ref().map(|s| match s {
            UserStatus::Active => "active",
            UserStatus::Inactive => "inactive",
            UserStatus::Locked => "locked",
        });
        let rows = sqlx::query(
            "WITH customers AS ( \
               SELECT u.id, u.full_name, u.email, u.phone, u.status, u.created_at, a.auth_provider, a.last_login_at, \
                      COALESCE(cp.customer_type, 'individual') AS customer_type, cp.company_name, cp.address, cp.note \
               FROM users u JOIN auth_accounts a ON a.user_id = u.id LEFT JOIN customer_profiles cp ON cp.user_id = u.id \
               WHERE EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.code = 'customer') \
                 AND NOT EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.code <> 'customer') \
                 AND ($1::text IS NULL OR lower(u.full_name || ' ' || u.email || ' ' || coalesce(u.phone, '')) LIKE $1 OR lower(cp.company_name) LIKE $1) \
             ), counted AS ( \
               SELECT c.*, count(*) FILTER (WHERE $2::text IS NULL OR c.status = $2) OVER () AS total, \
                      count(*) FILTER (WHERE c.status = 'active') OVER () AS active_total, \
                      count(*) FILTER (WHERE c.status <> 'active') OVER () AS locked_total \
               FROM customers c \
             ) \
             SELECT * FROM counted WHERE ($2::text IS NULL OR status = $2) \
             ORDER BY created_at DESC, id DESC LIMIT $3 OFFSET $4",
        )
        .bind(search)
        .bind(status)
        .bind(limit)
        .bind(offset)
        .fetch_all(&self.pool)
        .await
        .map_err(database_error)?;
        let (mut total, mut active, mut locked) = (0, 0, 0);
        if let Some(first) = rows.first() {
            active = first.get::<i64, _>("active_total");
            locked = first.get::<i64, _>("locked_total");
            total = first.get::<i64, _>("total");
        }
        let items = rows
            .iter()
            .map(customer_from)
            .collect();
        Ok(CustomerPage { items, total, active, locked })
    }

    /// Chỉ tài khoản thuần khách hàng (không có chức danh nhân viên)
    pub(super) async fn get_customer(&self, id: Uuid) -> Result<Option<CustomerSummary>, UserError> {
        let row = sqlx::query(
            "SELECT u.id, u.full_name, u.email, u.phone, u.status, u.created_at, a.auth_provider, a.last_login_at, \
                    COALESCE(cp.customer_type, 'individual') AS customer_type, cp.company_name, cp.address, cp.note \
             FROM users u JOIN auth_accounts a ON a.user_id = u.id LEFT JOIN customer_profiles cp ON cp.user_id = u.id \
             WHERE u.id = $1 \
               AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.code = 'customer') \
               AND NOT EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.code <> 'customer')",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await
        .map_err(database_error)?;
        Ok(row.as_ref().map(customer_from))
    }

    pub(super) async fn create_customer(&self, email: &str, input: &CustomerInput, password_hash: String, actor: Uuid) -> Result<Uuid, UserError> {
        let mut tx = self.pool.begin().await.map_err(database_error)?;
        let id: Uuid = sqlx::query_scalar("INSERT INTO users (full_name, email, phone, created_by) VALUES ($1,$2,$3,$4) RETURNING id")
            .bind(&input.full_name).bind(email).bind(&input.phone).bind(actor)
            .fetch_one(&mut *tx).await.map_err(database_error)?;
        sqlx::query("INSERT INTO auth_accounts (user_id, email, password_hash) VALUES ($1,$2,$3)")
            .bind(id).bind(email).bind(password_hash)
            .execute(&mut *tx).await.map_err(database_error)?;
        let role = sqlx::query("INSERT INTO user_roles (user_id, role_id, created_by) SELECT $1, id, $2 FROM roles WHERE code='customer'")
            .bind(id).bind(actor)
            .execute(&mut *tx).await.map_err(database_error)?;
        if role.rows_affected() == 0 {
            return Err(UserError::Internal);
        }
        save_profile(&mut tx, id, input, actor).await?;
        tx.commit().await.map_err(database_error)?;
        Ok(id)
    }

    pub(super) async fn update_customer(&self, id: Uuid, input: &CustomerInput, actor: Uuid) -> Result<(), UserError> {
        let mut tx = self.pool.begin().await.map_err(database_error)?;
        sqlx::query("UPDATE users SET full_name=$2, phone=$3, updated_at=now() WHERE id=$1")
            .bind(id).bind(&input.full_name).bind(&input.phone)
            .execute(&mut *tx).await.map_err(database_error)?;
        save_profile(&mut tx, id, input, actor).await?;
        tx.commit().await.map_err(database_error)
    }

    pub(super) async fn write_audit(&self, e: &AuditEntry) -> Result<(), UserError> {
        sqlx::query(
            "INSERT INTO account_audit_logs (actor_id, action, target_id, target_label, detail) \
             VALUES ($1, $2, $3, left(COALESCE((SELECT full_name || ' · ' || email FROM users WHERE id = $3), $4, ''), 400), left($5, 500))",
        )
        .bind(e.actor_id).bind(e.action).bind(e.target_user).bind(&e.label).bind(&e.detail)
        .execute(&self.pool).await.map(|_| ()).map_err(database_error)
    }

    pub(super) async fn list_audit(&self, query: &AuditQuery, limit: i64, offset: i64) -> Result<AuditPage, UserError> {
        let search = query.q.as_deref().map(str::trim).filter(|q| !q.is_empty()).map(like_pattern);
        let action = query.action.as_deref().map(str::trim).filter(|a| !a.is_empty());
        let rows = sqlx::query(
            "SELECT l.*, u.full_name AS actor_name, count(*) OVER () AS total \
             FROM account_audit_logs l LEFT JOIN users u ON u.id = l.actor_id \
             WHERE ($1::text IS NULL OR lower(l.target_label || ' ' || COALESCE(l.detail, '') || ' ' || COALESCE(u.full_name, '')) LIKE $1) \
               AND ($2::text IS NULL OR l.action LIKE $2 || '.%' OR l.action = $2) \
             ORDER BY l.created_at DESC, l.id DESC LIMIT $3 OFFSET $4",
        )
        .bind(search).bind(action).bind(limit).bind(offset)
        .fetch_all(&self.pool).await.map_err(database_error)?;
        Ok(AuditPage {
            total: rows.first().map(|r| r.get("total")).unwrap_or(0),
            items: rows
                .iter()
                .map(|r| AuditRecord {
                    id: r.get("id"),
                    actor_id: r.get("actor_id"),
                    actor_name: r.get("actor_name"),
                    action: r.get("action"),
                    target_id: r.get("target_id"),
                    target_label: r.get("target_label"),
                    detail: r.get("detail"),
                    created_at: r.get("created_at"),
                })
                .collect(),
        })
    }
}

async fn save_profile(tx: &mut sqlx::Transaction<'_, Postgres>, id: Uuid, i: &CustomerInput, actor: Uuid) -> Result<(), UserError> {
    sqlx::query(
        "INSERT INTO customer_profiles (user_id, customer_type, company_name, address, note, updated_by) VALUES ($1,$2,$3,$4,$5,$6) \
         ON CONFLICT (user_id) DO UPDATE SET customer_type=$2, company_name=$3, address=$4, note=$5, updated_by=$6, updated_at=now()",
    )
    .bind(id).bind(&i.customer_type).bind(&i.company_name).bind(&i.address).bind(&i.note).bind(actor)
    .execute(&mut **tx).await.map(|_| ()).map_err(database_error)
}

/// Escape ký tự đặc biệt của LIKE để người dùng gõ "%" hay "_" không thành ký tự đại diện
fn like_pattern(q: &str) -> String {
    format!("%{}%", q.to_lowercase().replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"))
}

fn customer_from(row: &sqlx::postgres::PgRow) -> CustomerSummary {
    CustomerSummary {
        id: row.get("id"),
        full_name: row.get("full_name"),
        email: row.get("email"),
        phone: row.get("phone"),
        status: status_from(row.get::<String, _>("status").as_str()),
        auth_provider: row.get("auth_provider"),
        last_login_at: row.get("last_login_at"),
        created_at: row.get("created_at"),
        customer_type: row.get("customer_type"),
        company_name: row.get("company_name"),
        address: row.get("address"),
        note: row.get("note"),
    }
}

fn status_from(value: &str) -> UserStatus {
    match value {
        "locked" => UserStatus::Locked,
        "inactive" => UserStatus::Inactive,
        _ => UserStatus::Active,
    }
}
