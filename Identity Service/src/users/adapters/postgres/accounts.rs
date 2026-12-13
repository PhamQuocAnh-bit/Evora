use super::*;

impl PgUserRepository {
    pub(super) async fn create_user(
        &self,
        input: CreateUser,
        password_hash: String,
        created_by: Option<Uuid>,
    ) -> Result<User, UserError> {
        let mut tx = self.pool.begin().await.map_err(database_error)?;
        let id: Uuid = sqlx::query_scalar(
            "INSERT INTO users (full_name, username, email, phone, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id",
        )
        .bind(input.full_name)
        .bind(input.username)
        .bind(&input.email)
        .bind(input.phone)
        .bind(created_by)
        .fetch_one(&mut *tx)
        .await
        .map_err(database_error)?;
        // Cùng schema nên tài khoản đăng nhập được tạo trong cùng giao dịch, không cần bù trừ
        sqlx::query("INSERT INTO auth_accounts (user_id, email, password_hash) VALUES ($1,$2,$3)")
            .bind(id)
            .bind(&input.email)
            .bind(password_hash)
            .execute(&mut *tx)
            .await
            .map_err(database_error)?;
        tx.commit().await.map_err(database_error)?;
        self.get_user(id).await?.ok_or(UserError::NotFound)
    }

    pub(super) async fn get_user(&self, id: Uuid) -> Result<Option<User>, UserError> {
        let mut query = user_select();
        query.push("WHERE u.id = ").push_bind(id);
        query
            .build()
            .fetch_optional(&self.pool)
            .await
            .map_err(database_error)
            .map(|row| row.as_ref().map(user_from))
    }

    pub(super) async fn find_user_by_email(&self, email: &str) -> Result<Option<User>, UserError> {
        let mut query = user_select();
        query.push("WHERE u.email = ").push_bind(email);
        query
            .build()
            .fetch_optional(&self.pool)
            .await
            .map_err(database_error)
            .map(|row| row.as_ref().map(user_from))
    }

    pub(super) async fn list_users(&self, limit: i64, offset: i64) -> Result<Vec<User>, UserError> {
        let mut query = user_select();
        query
            .push("ORDER BY u.created_at DESC LIMIT ")
            .push_bind(limit)
            .push(" OFFSET ")
            .push_bind(offset);
        query
            .build()
            .fetch_all(&self.pool)
            .await
            .map_err(database_error)
            .map(|rows| rows.iter().map(user_from).collect())
    }

    /// Danh bạ nhân sự – lọc ở SQL (T-005): trước đây lấy 100 tài khoản mới nhất rồi mới lọc nên nhân viên cũ bị rơi mất
    pub(super) async fn list_staff(&self, filter: &DirectoryFilter) -> Result<Vec<User>, UserError> {
        let mut query = user_select();
        query.push("WHERE EXISTS (SELECT 1 FROM user_roles x JOIN roles r ON r.id=x.role_id WHERE x.user_id=u.id AND r.code <> 'customer'");
        if let Some(role) = &filter.role {
            query.push(" AND r.code = ").push_bind(role.clone());
        }
        query.push(")");
        if filter.active_only {
            query.push(" AND u.status = 'active'");
        }
        if let Some(q) = &filter.q {
            // Escape ký tự đại diện của LIKE
            let pattern = format!("%{}%", q.to_lowercase().replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
            query.push(" AND lower(u.full_name) LIKE ").push_bind(pattern);
        }
        // Chặn trên an toàn (số nhân sự của một công ty sự kiện nhỏ hơn nhiều)
        query.push(" ORDER BY u.full_name, u.id LIMIT 2000");
        query
            .build()
            .fetch_all(&self.pool)
            .await
            .map_err(database_error)
            .map(|rows| rows.iter().map(user_from).collect())
    }

    pub(super) async fn update_profile(
        &self,
        id: Uuid,
        input: UpdateProfile,
    ) -> Result<User, UserError> {
        let updated = sqlx::query("UPDATE users SET full_name=COALESCE($2,full_name), username=COALESCE($3,username), phone=COALESCE($4,phone), updated_at=now() WHERE id=$1")
            .bind(id).bind(input.full_name).bind(input.username).bind(input.phone).execute(&self.pool).await.map_err(database_error)?;
        if updated.rows_affected() == 0 {
            return Err(UserError::NotFound);
        }
        self.get_user(id).await?.ok_or(UserError::NotFound)
    }

    pub(super) async fn set_status(
        &self,
        id: Uuid,
        status_value: UserStatus,
    ) -> Result<User, UserError> {
        let mut tx = self.pool.begin().await.map_err(database_error)?;
        if status_value != UserStatus::Active {
            sqlx::query("SELECT pg_advisory_xact_lock(70124011)")
                .execute(&mut *tx)
                .await
                .map_err(database_error)?;
            let is_active_admin: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.id=$1 AND u.status='active' AND r.code='admin')")
                .bind(id).fetch_one(&mut *tx).await.map_err(database_error)?;
            let active_admins: i64 = sqlx::query_scalar("SELECT count(*) FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.status='active' AND r.code='admin'")
                .fetch_one(&mut *tx).await.map_err(database_error)?;
            if is_active_admin && active_admins <= 1 {
                return Err(UserError::Conflict);
            }
        }
        let updated = sqlx::query("UPDATE users SET status=$2, updated_at=now() WHERE id=$1")
            .bind(id)
            .bind(status_value.as_str())
            .execute(&mut *tx)
            .await
            .map_err(database_error)?;
        if updated.rows_affected() == 0 {
            return Err(UserError::NotFound);
        }
        // Khóa ở hồ sơ có hiệu lực ngay với đăng nhập và làm mới token (vấn đề V2 của bản 5 service)
        sqlx::query("UPDATE auth_accounts SET status=$2, updated_at=now() WHERE user_id=$1")
            .bind(id)
            .bind(status_value.as_str())
            .execute(&mut *tx)
            .await
            .map_err(database_error)?;
        if status_value != UserStatus::Active {
            revoke_sessions(&mut tx, id).await?;
        }
        tx.commit().await.map_err(database_error)?;
        self.get_user(id).await?.ok_or(UserError::NotFound)
    }

    pub(super) async fn delete_user(&self, id: Uuid) -> Result<(), UserError> {
        self.set_status(id, UserStatus::Inactive).await.map(|_| ())
    }
}
