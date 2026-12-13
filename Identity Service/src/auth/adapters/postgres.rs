use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::auth::{
    domain::{Account, AuthError, NewAccount, PendingRegistration},
    ports::AuthRepository,
};

pub struct PgAuthRepository {
    pool: PgPool,
}

impl PgAuthRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

fn internal(context: &'static str) -> impl Fn(sqlx::Error) -> AuthError {
    move |error| {
        tracing::error!(error = %error, context, "auth repository operation failed");
        AuthError::Internal
    }
}

/// Tài khoản kèm chức danh và quyền hiện tại (cả hai đi vào access token)
const ACCOUNT_SELECT: &str = "SELECT a.user_id, a.email, a.password_hash, a.status, \
     COALESCE((SELECT array_agg(r.code ORDER BY r.code) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = a.user_id), ARRAY[]::text[]) AS roles, \
     COALESCE((SELECT array_agg(DISTINCT au.code ORDER BY au.code) FROM user_roles ur \
               JOIN role_authorities ra ON ra.role_id = ur.role_id JOIN authorities au ON au.id = ra.authority_id \
               WHERE ur.user_id = a.user_id), ARRAY[]::text[]) AS permissions \
     FROM auth_accounts a";

fn account_from(row: &sqlx::postgres::PgRow) -> Account {
    Account {
        user_id: row.get("user_id"),
        email: row.get("email"),
        password_hash: row.get("password_hash"),
        active: row.get::<String, _>("status") == "active",
        roles: row.get("roles"),
        permissions: row.get("permissions"),
    }
}

#[async_trait]
impl AuthRepository for PgAuthRepository {
    async fn create_account(&self, input: NewAccount) -> Result<Account, AuthError> {
        let mut tx = self.pool.begin().await.map_err(internal("begin register"))?;
        let duplicate = |error: sqlx::Error| {
            if let sqlx::Error::Database(db) = &error {
                if matches!(db.constraint(), Some("users_email_key" | "auth_accounts_email_key")) {
                    return AuthError::DuplicateEmail;
                }
            }
            tracing::error!(error = %error, "create account failed");
            AuthError::Internal
        };
        let user_id: Uuid = sqlx::query_scalar("INSERT INTO users (full_name, email, phone) VALUES ($1, $2, $3) RETURNING id")
            .bind(&input.full_name)
            .bind(&input.email)
            .bind(&input.phone)
            .fetch_one(&mut *tx)
            .await
            .map_err(duplicate)?;
        sqlx::query("INSERT INTO auth_accounts (user_id, email, password_hash, auth_provider) VALUES ($1, $2, $3, $4)")
            .bind(user_id)
            .bind(&input.email)
            .bind(&input.password_hash)
            .bind(input.provider)
            .execute(&mut *tx)
            .await
            .map_err(duplicate)?;
        let assigned = sqlx::query("INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = ANY($2)")
            .bind(user_id)
            .bind(input.roles.as_slice())
            .execute(&mut *tx)
            .await
            .map_err(internal("assign registration roles"))?;
        if assigned.rows_affected() as usize != input.roles.len() {
            tracing::error!(roles = ?input.roles, "registration role is missing from the roles table");
            return Err(AuthError::Internal);
        }
        tx.commit().await.map_err(internal("commit register"))?;
        // Đọc lại để có danh sách quyền của chức danh vừa gán
        self.find_account_by_id(user_id).await?.ok_or(AuthError::Internal)
    }

    async fn find_account_by_email(&self, email: &str) -> Result<Option<Account>, AuthError> {
        sqlx::query(&format!("{ACCOUNT_SELECT} WHERE a.email = $1"))
            .bind(email)
            .fetch_optional(&self.pool)
            .await
            .map(|row| row.as_ref().map(account_from))
            .map_err(internal("find account"))
    }

    async fn find_account_by_id(&self, user_id: Uuid) -> Result<Option<Account>, AuthError> {
        sqlx::query(&format!("{ACCOUNT_SELECT} WHERE a.user_id = $1"))
            .bind(user_id)
            .fetch_optional(&self.pool)
            .await
            .map(|row| row.as_ref().map(account_from))
            .map_err(internal("find account by id"))
    }

    async fn change_password(&self, user_id: Uuid, new_password_hash: &str) -> Result<(), AuthError> {
        let mut tx = self.pool.begin().await.map_err(internal("begin change password"))?;
        sqlx::query("UPDATE auth_accounts SET password_hash = $2, failed_login_count = 0, locked_until = NULL, updated_at = now() WHERE user_id = $1")
            .bind(user_id)
            .bind(new_password_hash)
            .execute(&mut *tx)
            .await
            .map_err(internal("update password"))?;
        sqlx::query("UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'password_changed' WHERE user_id = $1 AND revoked_at IS NULL")
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(internal("revoke sessions after password change"))?;
        tx.commit().await.map_err(internal("commit change password"))
    }

    async fn save_password_change(&self, user_id: Uuid, new_password_hash: &str, otp_hash: &str, expires_at: DateTime<Utc>) -> Result<(), AuthError> {
        sqlx::query(
            "INSERT INTO password_change_requests (user_id, new_password_hash, otp_hash, expires_at) VALUES ($1, $2, $3, $4) \
             ON CONFLICT (user_id) DO UPDATE SET new_password_hash = EXCLUDED.new_password_hash, otp_hash = EXCLUDED.otp_hash, \
               attempt_count = 0, expires_at = EXCLUDED.expires_at, created_at = now()",
        )
        .bind(user_id)
        .bind(new_password_hash)
        .bind(otp_hash)
        .bind(expires_at)
        .execute(&self.pool)
        .await
        .map(|_| ())
        .map_err(internal("save password change"))
    }

    async fn take_password_change(&self, user_id: Uuid, otp_hash: &str, max_attempts: i16) -> Result<String, AuthError> {
        let mut tx = self.pool.begin().await.map_err(internal("begin confirm password change"))?;
        let Some(row) = sqlx::query("SELECT new_password_hash, otp_hash, attempt_count FROM password_change_requests WHERE user_id = $1 AND expires_at > now() FOR UPDATE")
            .bind(user_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(internal("find password change"))?
        else {
            return Err(AuthError::InvalidOtp);
        };
        if row.get::<i16, _>("attempt_count") >= max_attempts {
            return Err(AuthError::InvalidOtp);
        }
        let stored: String = row.get("otp_hash");
        if !crate::adapters::hardening::secure_eq(stored.trim(), otp_hash) {
            sqlx::query("UPDATE password_change_requests SET attempt_count = attempt_count + 1 WHERE user_id = $1")
                .bind(user_id)
                .execute(&mut *tx)
                .await
                .map_err(internal("count password change attempt"))?;
            tx.commit().await.map_err(internal("commit password change attempt"))?;
            return Err(AuthError::InvalidOtp);
        }
        sqlx::query("DELETE FROM password_change_requests WHERE user_id = $1")
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(internal("consume password change"))?;
        tx.commit().await.map_err(internal("commit confirm password change"))?;
        Ok(row.get("new_password_hash"))
    }

    async fn save_email_change(&self, user_id: Uuid, new_email: &str, otp_hash: &str, expires_at: DateTime<Utc>) -> Result<(), AuthError> {
        sqlx::query(
            "INSERT INTO email_change_requests (user_id, new_email, otp_hash, expires_at) VALUES ($1, $2, $3, $4) \
             ON CONFLICT (user_id) DO UPDATE SET new_email = EXCLUDED.new_email, otp_hash = EXCLUDED.otp_hash, \
               attempt_count = 0, expires_at = EXCLUDED.expires_at, created_at = now()",
        )
        .bind(user_id)
        .bind(new_email)
        .bind(otp_hash)
        .bind(expires_at)
        .execute(&self.pool)
        .await
        .map(|_| ())
        .map_err(internal("save email change"))
    }

    async fn take_email_change(&self, user_id: Uuid, otp_hash: &str, max_attempts: i16) -> Result<String, AuthError> {
        let mut tx = self.pool.begin().await.map_err(internal("begin confirm email change"))?;
        let Some(row) = sqlx::query("SELECT new_email, otp_hash, attempt_count FROM email_change_requests WHERE user_id = $1 AND expires_at > now() FOR UPDATE")
            .bind(user_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(internal("find email change"))?
        else {
            return Err(AuthError::InvalidOtp);
        };
        if row.get::<i16, _>("attempt_count") >= max_attempts {
            return Err(AuthError::InvalidOtp);
        }
        let stored: String = row.get("otp_hash");
        if !crate::adapters::hardening::secure_eq(stored.trim(), otp_hash) {
            sqlx::query("UPDATE email_change_requests SET attempt_count = attempt_count + 1 WHERE user_id = $1")
                .bind(user_id)
                .execute(&mut *tx)
                .await
                .map_err(internal("count email change attempt"))?;
            tx.commit().await.map_err(internal("commit email change attempt"))?;
            return Err(AuthError::InvalidOtp);
        }
        sqlx::query("DELETE FROM email_change_requests WHERE user_id = $1")
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(internal("consume email change"))?;
        tx.commit().await.map_err(internal("commit confirm email change"))?;
        Ok(row.get("new_email"))
    }

    async fn change_email(&self, user_id: Uuid, new_email: &str) -> Result<(), AuthError> {
        let duplicate = |error: sqlx::Error| {
            if let sqlx::Error::Database(db) = &error {
                if matches!(db.constraint(), Some("users_email_key" | "auth_accounts_email_key")) {
                    return AuthError::DuplicateEmail;
                }
            }
            tracing::error!(error = %error, "change email failed");
            AuthError::Internal
        };
        let mut tx = self.pool.begin().await.map_err(internal("begin change email"))?;
        sqlx::query("UPDATE users SET email = $2, updated_at = now() WHERE id = $1")
            .bind(user_id)
            .bind(new_email)
            .execute(&mut *tx)
            .await
            .map_err(duplicate)?;
        sqlx::query("UPDATE auth_accounts SET email = $2, updated_at = now() WHERE user_id = $1")
            .bind(user_id)
            .bind(new_email)
            .execute(&mut *tx)
            .await
            .map_err(duplicate)?;
        sqlx::query("UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'email_changed' WHERE user_id = $1 AND revoked_at IS NULL")
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(internal("revoke sessions after email change"))?;
        tx.commit().await.map_err(internal("commit change email"))
    }

    async fn save_refresh_session(&self, user_id: Uuid, token_hash: &str, family_id: Uuid, expires_at: DateTime<Utc>) -> Result<(), AuthError> {
        sqlx::query("INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at) VALUES ($1, $2, $3, $4)")
            .bind(user_id)
            .bind(token_hash)
            .bind(family_id)
            .bind(expires_at)
            .execute(&self.pool)
            .await
            .map(|_| ())
            .map_err(internal("save refresh token"))
    }

    async fn rotate_refresh_session_and_find_account(&self, old_hash: &str, new_hash: &str, expires_at: DateTime<Utc>) -> Result<Account, AuthError> {
        let mut tx = self.pool.begin().await.map_err(internal("begin refresh"))?;
        let Some(session) = sqlx::query("SELECT user_id, family_id, revoked_reason, revoked_at IS NULL AND expires_at > now() AS usable FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE")
            .bind(old_hash)
            .fetch_optional(&mut *tx)
            .await
            .map_err(internal("find refresh token"))?
        else {
            return Err(AuthError::InvalidRefreshToken);
        };
        let family_id: Uuid = session.get("family_id");
        if !session.get::<bool, _>("usable") {
            // Token đã xoay vòng mà bị dùng lại: có thể đã bị đánh cắp – thu hồi cả chuỗi phiên
            if session.get::<Option<String>, _>("revoked_reason").as_deref() == Some("rotated") {
                sqlx::query("UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'reuse_detected' WHERE family_id = $1 AND revoked_at IS NULL")
                    .bind(family_id)
                    .execute(&mut *tx)
                    .await
                    .map_err(internal("revoke reused family"))?;
                tx.commit().await.map_err(internal("commit reuse revocation"))?;
                tracing::warn!(%family_id, "refresh token reuse detected, session family revoked");
            }
            return Err(AuthError::InvalidRefreshToken);
        }
        let user_id: Uuid = session.get("user_id");
        let account = sqlx::query(&format!("{ACCOUNT_SELECT} WHERE a.user_id = $1"))
            .bind(user_id)
            .fetch_one(&mut *tx)
            .await
            .map(|row| account_from(&row))
            .map_err(internal("load account for refresh"))?;
        if !account.active {
            return Err(AuthError::InactiveAccount);
        }
        sqlx::query("UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'rotated' WHERE token_hash = $1")
            .bind(old_hash)
            .execute(&mut *tx)
            .await
            .map_err(internal("revoke rotated token"))?;
        sqlx::query("INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at) VALUES ($1, $2, $3, $4)")
            .bind(user_id)
            .bind(new_hash)
            .bind(family_id)
            .bind(expires_at)
            .execute(&mut *tx)
            .await
            .map_err(internal("store rotated token"))?;
        tx.commit().await.map_err(internal("commit refresh"))?;
        Ok(account)
    }

    async fn revoke_refresh_session(&self, token_hash: &str) -> Result<(), AuthError> {
        sqlx::query("UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'logout' WHERE token_hash = $1 AND revoked_at IS NULL")
            .bind(token_hash)
            .execute(&self.pool)
            .await
            .map(|_| ())
            .map_err(internal("logout"))
    }

    async fn locked_until(&self, user_id: Uuid) -> Result<Option<DateTime<Utc>>, AuthError> {
        sqlx::query_scalar::<_, Option<DateTime<Utc>>>("SELECT locked_until FROM auth_accounts WHERE user_id = $1")
            .bind(user_id)
            .fetch_optional(&self.pool)
            .await
            .map(Option::flatten)
            .map_err(internal("read lock status"))
    }

    async fn record_login_failure(&self, user_id: Uuid, max_attempts: i32, lockout_minutes: i64) -> Result<(), AuthError> {
        // Đạt ngưỡng: khóa tạm thời và đặt lại bộ đếm cho chu kỳ sau
        sqlx::query(
            "UPDATE auth_accounts SET \
               locked_until = CASE WHEN failed_login_count + 1 >= $2 THEN now() + make_interval(mins => $3::int) ELSE locked_until END, \
               failed_login_count = CASE WHEN failed_login_count + 1 >= $2 THEN 0 ELSE failed_login_count + 1 END, \
               updated_at = now() \
             WHERE user_id = $1",
        )
        .bind(user_id)
        .bind(max_attempts)
        .bind(lockout_minutes as i32)
        .execute(&self.pool)
        .await
        .map(|_| ())
        .map_err(internal("record login failure"))
    }

    async fn record_login_success(&self, user_id: Uuid) -> Result<(), AuthError> {
        sqlx::query("UPDATE auth_accounts SET failed_login_count = 0, locked_until = NULL, last_login_at = now(), updated_at = now() WHERE user_id = $1")
            .bind(user_id)
            .execute(&self.pool)
            .await
            .map(|_| ())
            .map_err(internal("record login success"))
    }

    async fn record_attempt(&self, email: &str, user_id: Option<Uuid>, ip: Option<&str>, success: bool, reason: Option<&str>) -> Result<(), AuthError> {
        sqlx::query("INSERT INTO login_attempts (email, user_id, ip_address, success, failure_reason) VALUES ($1, $2, $3::inet, $4, $5)")
            .bind(email)
            .bind(user_id)
            .bind(ip)
            .bind(success)
            .bind(reason)
            .execute(&self.pool)
            .await
            .map(|_| ())
            .map_err(internal("record login attempt"))
    }

    async fn save_reset_otp(&self, user_id: Uuid, otp_hash: &str, expires_at: DateTime<Utc>, ip: Option<&str>) -> Result<(), AuthError> {
        let mut tx = self.pool.begin().await.map_err(internal("begin save otp"))?;
        // Chỉ OTP mới nhất có hiệu lực
        sqlx::query("UPDATE password_reset_otps SET consumed_at = now() WHERE user_id = $1 AND consumed_at IS NULL")
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(internal("invalidate old otp"))?;
        sqlx::query("INSERT INTO password_reset_otps (user_id, otp_hash, expires_at, requested_ip) VALUES ($1, $2, $3, $4::inet)")
            .bind(user_id)
            .bind(otp_hash)
            .bind(expires_at)
            .bind(ip)
            .execute(&mut *tx)
            .await
            .map_err(internal("save otp"))?;
        tx.commit().await.map_err(internal("commit save otp"))
    }

    async fn reset_password_with_otp(&self, user_id: Uuid, otp_hash: &str, new_password_hash: &str, max_attempts: i16) -> Result<(), AuthError> {
        let mut tx = self.pool.begin().await.map_err(internal("begin reset password"))?;
        let Some(otp) = sqlx::query("SELECT id, otp_hash, attempt_count FROM password_reset_otps WHERE user_id = $1 AND consumed_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1 FOR UPDATE")
            .bind(user_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(internal("find otp"))?
        else {
            return Err(AuthError::InvalidOtp);
        };
        let otp_id: Uuid = otp.get("id");
        if otp.get::<i16, _>("attempt_count") >= max_attempts {
            return Err(AuthError::InvalidOtp);
        }
        let stored: String = otp.get("otp_hash");
        if !crate::adapters::hardening::secure_eq(stored.trim(), otp_hash) {
            sqlx::query("UPDATE password_reset_otps SET attempt_count = attempt_count + 1 WHERE id = $1")
                .bind(otp_id)
                .execute(&mut *tx)
                .await
                .map_err(internal("count otp attempt"))?;
            tx.commit().await.map_err(internal("commit otp attempt"))?;
            return Err(AuthError::InvalidOtp);
        }
        sqlx::query("UPDATE password_reset_otps SET consumed_at = now() WHERE id = $1")
            .bind(otp_id)
            .execute(&mut *tx)
            .await
            .map_err(internal("consume otp"))?;
        sqlx::query("UPDATE auth_accounts SET password_hash = $2, failed_login_count = 0, locked_until = NULL, updated_at = now() WHERE user_id = $1")
            .bind(user_id)
            .bind(new_password_hash)
            .execute(&mut *tx)
            .await
            .map_err(internal("update password"))?;
        sqlx::query("UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'password_reset' WHERE user_id = $1 AND revoked_at IS NULL")
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(internal("revoke sessions after reset"))?;
        tx.commit().await.map_err(internal("commit reset password"))
    }

    async fn save_pending_registration(&self, pending: &PendingRegistration, otp_hash: &str, expires_at: DateTime<Utc>, ip: Option<&str>) -> Result<(), AuthError> {
        // Đăng ký lại cùng email: thay thông tin và mã mới, đặt lại số lần thử
        sqlx::query(
            "INSERT INTO pending_registrations (email, full_name, phone, password_hash, otp_hash, expires_at, requested_ip) \
             VALUES ($1, $2, $3, $4, $5, $6, $7::inet) \
             ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name, phone = EXCLUDED.phone, \
               password_hash = EXCLUDED.password_hash, otp_hash = EXCLUDED.otp_hash, attempt_count = 0, \
               expires_at = EXCLUDED.expires_at, requested_ip = EXCLUDED.requested_ip, created_at = now()",
        )
        .bind(&pending.email)
        .bind(&pending.full_name)
        .bind(&pending.phone)
        .bind(&pending.password_hash)
        .bind(otp_hash)
        .bind(expires_at)
        .bind(ip)
        .execute(&self.pool)
        .await
        .map(|_| ())
        .map_err(internal("save pending registration"))
    }

    async fn take_pending_registration(&self, email: &str, otp_hash: &str, max_attempts: i16) -> Result<PendingRegistration, AuthError> {
        let mut tx = self.pool.begin().await.map_err(internal("begin verify registration"))?;
        let Some(row) = sqlx::query("SELECT email, full_name, phone, password_hash, otp_hash, attempt_count FROM pending_registrations WHERE email = $1 AND expires_at > now() FOR UPDATE")
            .bind(email)
            .fetch_optional(&mut *tx)
            .await
            .map_err(internal("find pending registration"))?
        else {
            return Err(AuthError::InvalidOtp);
        };
        if row.get::<i16, _>("attempt_count") >= max_attempts {
            return Err(AuthError::InvalidOtp);
        }
        let stored: String = row.get("otp_hash");
        if !crate::adapters::hardening::secure_eq(stored.trim(), otp_hash) {
            sqlx::query("UPDATE pending_registrations SET attempt_count = attempt_count + 1 WHERE email = $1")
                .bind(email)
                .execute(&mut *tx)
                .await
                .map_err(internal("count registration otp attempt"))?;
            tx.commit().await.map_err(internal("commit registration otp attempt"))?;
            return Err(AuthError::InvalidOtp);
        }
        sqlx::query("DELETE FROM pending_registrations WHERE email = $1")
            .bind(email)
            .execute(&mut *tx)
            .await
            .map_err(internal("consume pending registration"))?;
        tx.commit().await.map_err(internal("commit verify registration"))?;
        Ok(PendingRegistration {
            email: row.get("email"),
            full_name: row.get("full_name"),
            phone: row.get("phone"),
            password_hash: row.get("password_hash"),
        })
    }
}
