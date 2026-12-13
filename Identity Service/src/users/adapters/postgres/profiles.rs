use super::*;

impl PgUserRepository {
    pub(super) async fn create_staff_profile(
        &self,
        user_id: Uuid,
        input: CreateStaffProfile,
    ) -> Result<StaffProfile, UserError> {
        let mut tx = self.pool.begin().await.map_err(database_error)?;
        let row = sqlx::query("INSERT INTO staff_profiles(user_id,employee_code,department,position,joined_at) VALUES($1,$2,$3,$4,$5) RETURNING id,user_id,employee_code,department,position,status,joined_at,date_of_birth,id_number,address,created_at,updated_at")
            .bind(user_id).bind(input.employee_code).bind(input.department).bind(input.position).bind(input.joined_at).fetch_one(&mut *tx).await.map_err(database_error)?;
        let assigned = sqlx::query("INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='event_staff' ON CONFLICT(user_id,role_id) DO NOTHING").bind(user_id).execute(&mut *tx).await.map_err(database_error)?;
        if assigned.rows_affected() == 0 {
            let role_exists: bool =
                sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM roles WHERE code='event_staff')")
                    .fetch_one(&mut *tx)
                    .await
                    .map_err(database_error)?;
            if !role_exists {
                return Err(UserError::Internal);
            }
        } else {
            // Vai trò mới phải có trong token kế tiếp
            revoke_sessions(&mut tx, user_id).await?;
        }
        tx.commit().await.map_err(database_error)?;
        Ok(staff_from(&row))
    }

    /// Admin tạo nhân viên: hồ sơ người dùng, tài khoản đăng nhập, chức danh và hồ sơ nhân viên trong một giao dịch
    pub(super) async fn create_staff(
        &self,
        input: CreateStaff,
        password_hash: String,
        created_by: Uuid,
    ) -> Result<StaffAccount, UserError> {
        let mut tx = self.pool.begin().await.map_err(database_error)?;
        // Chức danh phải có thật và không phải tài khoản khách hàng
        let role_name: Option<String> = sqlx::query_scalar("SELECT name FROM roles WHERE code=$1 AND code<>'customer'")
            .bind(&input.role_code)
            .fetch_optional(&mut *tx)
            .await
            .map_err(database_error)?;
        let role_name = role_name.ok_or_else(|| UserError::Validation("Chức danh không tồn tại hoặc không phải chức danh nhân viên".into()))?;
        let user_id: Uuid = sqlx::query_scalar("INSERT INTO users (full_name, email, phone, created_by) VALUES ($1,$2,$3,$4) RETURNING id")
            .bind(&input.full_name)
            .bind(&input.email)
            .bind(&input.phone)
            .bind(created_by)
            .fetch_one(&mut *tx)
            .await
            .map_err(database_error)?;
        sqlx::query("INSERT INTO auth_accounts (user_id, email, password_hash) VALUES ($1,$2,$3)")
            .bind(user_id)
            .bind(&input.email)
            .bind(password_hash)
            .execute(&mut *tx)
            .await
            .map_err(database_error)?;
        sqlx::query("INSERT INTO user_roles (user_id, role_id, created_by) SELECT $1, id, $3 FROM roles WHERE code=$2")
            .bind(user_id)
            .bind(&input.role_code)
            .bind(created_by)
            .execute(&mut *tx)
            .await
            .map_err(database_error)?;
        let row = sqlx::query(
            "INSERT INTO staff_profiles (user_id, employee_code, position, joined_at, date_of_birth, id_number, address) \
             VALUES ($1, 'NV' || lpad(nextval('staff_code_seq')::text, 4, '0'), $2, now(), $3, $4, $5) \
             RETURNING id,user_id,employee_code,department,position,status,joined_at,date_of_birth,id_number,address,created_at,updated_at",
        )
        .bind(user_id)
        .bind(role_name)
        .bind(input.date_of_birth)
        .bind(&input.id_number)
        .bind(&input.address)
        .fetch_one(&mut *tx)
        .await
        .map_err(database_error)?;
        tx.commit().await.map_err(database_error)?;
        let user = self.get_user(user_id).await?.ok_or(UserError::Internal)?;
        Ok(StaffAccount { user, profile: staff_from(&row) })
    }

    pub(super) async fn get_staff_profile(
        &self,
        user_id: Uuid,
    ) -> Result<Option<StaffProfile>, UserError> {
        sqlx::query("SELECT id,user_id,employee_code,department,position,status,joined_at,date_of_birth,id_number,address,created_at,updated_at FROM staff_profiles WHERE user_id=$1").bind(user_id).fetch_optional(&self.pool).await.map_err(database_error).map(|row| row.as_ref().map(staff_from))
    }
}
