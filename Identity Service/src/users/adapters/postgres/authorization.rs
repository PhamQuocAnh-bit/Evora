use super::*;

impl PgUserRepository {
    pub(super) async fn assign_role(
        &self,
        user_id: Uuid,
        role_code: &str,
        assigned_by: Option<Uuid>,
    ) -> Result<(), UserError> {
        let mut tx = self.pool.begin().await.map_err(database_error)?;
        let result = sqlx::query("INSERT INTO user_roles(user_id,role_id,created_by) SELECT $1,id,$3 FROM roles WHERE code=$2 ON CONFLICT(user_id,role_id) DO NOTHING").bind(user_id).bind(role_code).bind(assigned_by).execute(&mut *tx).await.map_err(database_error)?;
        if result.rows_affected() == 0 {
            let role_exists: bool =
                sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM roles WHERE code=$1)")
                    .bind(role_code)
                    .fetch_one(&mut *tx)
                    .await
                    .map_err(database_error)?;
            let user_exists: bool =
                sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM users WHERE id=$1)")
                    .bind(user_id)
                    .fetch_one(&mut *tx)
                    .await
                    .map_err(database_error)?;
            if !user_exists || !role_exists {
                return Err(UserError::NotFound);
            }
            return Ok(());
        }
        revoke_sessions(&mut tx, user_id).await?;
        tx.commit().await.map_err(database_error)
    }

    pub(super) async fn remove_role(
        &self,
        user_id: Uuid,
        role_code: &str,
    ) -> Result<(), UserError> {
        let mut tx = self.pool.begin().await.map_err(database_error)?;
        if role_code == "admin" {
            sqlx::query("SELECT pg_advisory_xact_lock(70124011)")
                .execute(&mut *tx)
                .await
                .map_err(database_error)?;
            let admin_count: i64 = sqlx::query_scalar("SELECT count(*) FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE r.code='admin'").fetch_one(&mut *tx).await.map_err(database_error)?;
            let assigned: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1 AND r.code='admin')").bind(user_id).fetch_one(&mut *tx).await.map_err(database_error)?;
            if assigned && admin_count <= 1 {
                return Err(UserError::Conflict);
            }
        }
        let removed = sqlx::query("DELETE FROM user_roles ur USING roles r WHERE ur.role_id=r.id AND ur.user_id=$1 AND r.code=$2").bind(user_id).bind(role_code).execute(&mut *tx).await.map_err(database_error)?;
        if removed.rows_affected() > 0 {
            revoke_sessions(&mut tx, user_id).await?;
        }
        tx.commit().await.map_err(database_error)
    }

    pub(super) async fn create_role(&self, input: CreateRole) -> Result<Role, UserError> {
        let row = sqlx::query("INSERT INTO roles(name,code,description) VALUES($1,$2,$3) RETURNING id,name,code,description").bind(input.name).bind(input.code).bind(input.description).fetch_one(&self.pool).await.map_err(database_error)?;
        Ok(Role {
            id: row.get("id"),
            name: row.get("name"),
            code: row.get("code"),
            description: row.get("description"),
            authorities: vec![],
        })
    }

    pub(super) async fn list_roles(&self) -> Result<Vec<Role>, UserError> {
        let rows = sqlx::query("SELECT r.id,r.name,r.code,r.description,COALESCE(array_agg(a.code) FILTER (WHERE a.code IS NOT NULL),ARRAY[]::text[]) authorities FROM roles r LEFT JOIN role_authorities ra ON ra.role_id=r.id LEFT JOIN authorities a ON a.id=ra.authority_id GROUP BY r.id ORDER BY r.name").fetch_all(&self.pool).await.map_err(database_error)?;
        Ok(rows
            .into_iter()
            .map(|r| Role {
                id: r.get("id"),
                name: r.get("name"),
                code: r.get("code"),
                description: r.get("description"),
                authorities: r.get("authorities"),
            })
            .collect())
    }

    pub(super) async fn delete_role(&self, code: &str) -> Result<(), UserError> {
        let used: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE r.code=$1)").bind(code).fetch_one(&self.pool).await.map_err(database_error)?;
        if used {
            return Err(UserError::RoleInUse);
        }
        let result = sqlx::query("DELETE FROM roles WHERE code=$1 AND is_system=false")
            .bind(code)
            .execute(&self.pool)
            .await
            .map_err(database_error)?;
        if result.rows_affected() == 0 {
            let exists: bool =
                sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM roles WHERE code=$1)")
                    .bind(code)
                    .fetch_one(&self.pool)
                    .await
                    .map_err(database_error)?;
            return if exists {
                Err(UserError::Conflict)
            } else {
                Err(UserError::NotFound)
            };
        }
        Ok(())
    }

    pub(super) async fn create_authority(
        &self,
        input: CreateAuthority,
    ) -> Result<Authority, UserError> {
        let row = sqlx::query("INSERT INTO authorities(name,code,description,parent_id) VALUES($1,$2,$3,$4) RETURNING id,name,code,description,parent_id,module,sort_order").bind(input.name).bind(input.code).bind(input.description).bind(input.parent_id).fetch_one(&self.pool).await.map_err(database_error)?;
        Ok(Authority {
            id: row.get("id"),
            name: row.get("name"),
            code: row.get("code"),
            description: row.get("description"),
            parent_id: row.get("parent_id"),
            module: row.get("module"),
            sort_order: row.get("sort_order"),
        })
    }

    pub(super) async fn list_authorities(&self) -> Result<Vec<Authority>, UserError> {
        let rows = sqlx::query("SELECT id,name,code,description,parent_id,module,sort_order FROM authorities ORDER BY sort_order, code").fetch_all(&self.pool).await.map_err(database_error)?;
        Ok(rows.iter().map(|row| Authority { id: row.get("id"), name: row.get("name"), code: row.get("code"), description: row.get("description"), parent_id: row.get("parent_id"), module: row.get("module"), sort_order: row.get("sort_order") }).collect())
    }

    pub(super) async fn assign_authority(
        &self,
        role_code: &str,
        authority_code: &str,
    ) -> Result<(), UserError> {
        let mut tx = self.pool.begin().await.map_err(database_error)?;
        let result = sqlx::query("INSERT INTO role_authorities(role_id,authority_id) SELECT r.id,a.id FROM roles r CROSS JOIN authorities a WHERE r.code=$1 AND a.code=$2 ON CONFLICT(role_id,authority_id) DO NOTHING").bind(role_code).bind(authority_code).execute(&mut *tx).await.map_err(database_error)?;
        if result.rows_affected() == 0 {
            let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM roles r CROSS JOIN authorities a WHERE r.code=$1 AND a.code=$2)").bind(role_code).bind(authority_code).fetch_one(&mut *tx).await.map_err(database_error)?;
            if !exists {
                return Err(UserError::NotFound);
            }
            return Ok(());
        }
        revoke_role_sessions(&mut tx, role_code).await?;
        tx.commit().await.map_err(database_error)
    }

    pub(super) async fn remove_authority(
        &self,
        role_code: &str,
        authority_code: &str,
    ) -> Result<(), UserError> {
        let mut tx = self.pool.begin().await.map_err(database_error)?;
        let removed = sqlx::query("DELETE FROM role_authorities ra USING roles r, authorities a WHERE ra.role_id=r.id AND ra.authority_id=a.id AND r.code=$1 AND a.code=$2").bind(role_code).bind(authority_code).execute(&mut *tx).await.map_err(database_error)?;
        if removed.rows_affected() > 0 {
            revoke_role_sessions(&mut tx, role_code).await?;
        }
        tx.commit().await.map_err(database_error)
    }
}

/// Quyền của chức danh vừa đổi: thu hồi refresh token của mọi người thuộc chức danh để token mới mang quyền mới
/// (quyền cũ còn hiệu lực tối đa đến khi access token hết hạn – 15 phút)
async fn revoke_role_sessions(tx: &mut sqlx::Transaction<'_, Postgres>, role_code: &str) -> Result<(), UserError> {
    sqlx::query("UPDATE refresh_tokens SET revoked_at=now(), revoked_reason='account_changed' WHERE revoked_at IS NULL AND user_id IN (SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE r.code=$1)")
        .bind(role_code)
        .execute(&mut **tx)
        .await
        .map(|_| ())
        .map_err(database_error)
}
