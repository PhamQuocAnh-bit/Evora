use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use uuid::Uuid;

use super::*;
use crate::auth::{
    domain::{AccessClaims, Account, SocialIdentity, OtpPurpose, PendingRegistration},
    ports::{AuthRepository, FacebookVerifier, GoogleVerifier, PasswordHasher, TokenService},
};

struct Session {
    user_id: Uuid,
    family: Uuid,
    revoked: Option<&'static str>,
}

struct Otp {
    user_id: Uuid,
    hash: String,
    attempts: i16,
    consumed: bool,
}

#[derive(Default)]
struct MemoryRepository {
    accounts: Mutex<HashMap<String, Account>>,
    sessions: Mutex<HashMap<String, Session>>,
    failures: Mutex<HashMap<Uuid, (i32, Option<DateTime<Utc>>)>>,
    otps: Mutex<Vec<Otp>>,
    /// email → (thông tin đăng ký, hash OTP, số lần nhập sai)
    pending: Mutex<HashMap<String, (PendingRegistration, String, i16)>>,
    providers: Mutex<HashMap<String, &'static str>>,
    /// user_id → (email mới, hash OTP, số lần nhập sai)
    email_changes: Mutex<HashMap<Uuid, (String, String, i16)>>,
    /// user_id → (hash mật khẩu mới, hash OTP, số lần nhập sai)
    password_changes: Mutex<HashMap<Uuid, (String, String, i16)>>,
}

impl MemoryRepository {
    fn active_sessions(&self) -> usize {
        self.sessions.lock().unwrap().values().filter(|s| s.revoked.is_none()).count()
    }
}

#[async_trait]
impl AuthRepository for MemoryRepository {
    async fn locked_until(&self, user_id: Uuid) -> Result<Option<DateTime<Utc>>, AuthError> {
        Ok(self.failures.lock().unwrap().get(&user_id).and_then(|entry| entry.1))
    }
    async fn record_login_failure(&self, user_id: Uuid, max: i32, minutes: i64) -> Result<(), AuthError> {
        let mut failures = self.failures.lock().unwrap();
        let entry = failures.entry(user_id).or_insert((0, None));
        entry.0 += 1;
        if entry.0 >= max {
            entry.1 = Some(Utc::now() + chrono::Duration::minutes(minutes));
        }
        Ok(())
    }
    async fn record_login_success(&self, user_id: Uuid) -> Result<(), AuthError> {
        self.failures.lock().unwrap().remove(&user_id);
        Ok(())
    }
    async fn create_account(&self, input: NewAccount) -> Result<Account, AuthError> {
        let mut accounts = self.accounts.lock().unwrap();
        if accounts.contains_key(&input.email) {
            return Err(AuthError::DuplicateEmail);
        }
        let account = Account {
            user_id: Uuid::new_v4(),
            email: input.email.clone(),
            password_hash: input.password_hash,
            active: true,
            roles: input.roles,
            permissions: vec![],
        };
        self.providers.lock().unwrap().insert(input.email.clone(), input.provider);
        accounts.insert(input.email, account.clone());
        Ok(account)
    }
    async fn find_account_by_email(&self, email: &str) -> Result<Option<Account>, AuthError> {
        Ok(self.accounts.lock().unwrap().get(email).cloned())
    }
    async fn find_account_by_id(&self, user_id: Uuid) -> Result<Option<Account>, AuthError> {
        Ok(self.accounts.lock().unwrap().values().find(|a| a.user_id == user_id).cloned())
    }
    async fn change_password(&self, user_id: Uuid, new_password_hash: &str) -> Result<(), AuthError> {
        for account in self.accounts.lock().unwrap().values_mut().filter(|a| a.user_id == user_id) {
            account.password_hash = new_password_hash.into();
        }
        for session in self.sessions.lock().unwrap().values_mut().filter(|s| s.user_id == user_id && s.revoked.is_none()) {
            session.revoked = Some("password_changed");
        }
        Ok(())
    }
    async fn save_password_change(&self, user_id: Uuid, new_password_hash: &str, otp_hash: &str, _expires_at: DateTime<Utc>) -> Result<(), AuthError> {
        self.password_changes.lock().unwrap().insert(user_id, (new_password_hash.into(), otp_hash.into(), 0));
        Ok(())
    }
    async fn take_password_change(&self, user_id: Uuid, otp_hash: &str, max_attempts: i16) -> Result<String, AuthError> {
        let mut changes = self.password_changes.lock().unwrap();
        let entry = changes.get_mut(&user_id).ok_or(AuthError::InvalidOtp)?;
        if entry.2 >= max_attempts {
            return Err(AuthError::InvalidOtp);
        }
        if entry.1 != otp_hash {
            entry.2 += 1;
            return Err(AuthError::InvalidOtp);
        }
        Ok(changes.remove(&user_id).unwrap().0)
    }
    async fn save_email_change(&self, user_id: Uuid, new_email: &str, otp_hash: &str, _expires_at: DateTime<Utc>) -> Result<(), AuthError> {
        self.email_changes.lock().unwrap().insert(user_id, (new_email.into(), otp_hash.into(), 0));
        Ok(())
    }
    async fn take_email_change(&self, user_id: Uuid, otp_hash: &str, max_attempts: i16) -> Result<String, AuthError> {
        let mut changes = self.email_changes.lock().unwrap();
        let entry = changes.get_mut(&user_id).ok_or(AuthError::InvalidOtp)?;
        if entry.2 >= max_attempts {
            return Err(AuthError::InvalidOtp);
        }
        if entry.1 != otp_hash {
            entry.2 += 1;
            return Err(AuthError::InvalidOtp);
        }
        Ok(changes.remove(&user_id).unwrap().0)
    }
    async fn change_email(&self, user_id: Uuid, new_email: &str) -> Result<(), AuthError> {
        let mut accounts = self.accounts.lock().unwrap();
        if accounts.contains_key(new_email) {
            return Err(AuthError::DuplicateEmail);
        }
        let old = accounts.iter().find(|(_, a)| a.user_id == user_id).map(|(email, _)| email.clone()).ok_or(AuthError::Internal)?;
        let mut account = accounts.remove(&old).unwrap();
        account.email = new_email.into();
        accounts.insert(new_email.into(), account);
        for session in self.sessions.lock().unwrap().values_mut().filter(|s| s.user_id == user_id && s.revoked.is_none()) {
            session.revoked = Some("email_changed");
        }
        Ok(())
    }
    async fn save_refresh_session(&self, user_id: Uuid, token_hash: &str, family: Uuid, _expires_at: DateTime<Utc>) -> Result<(), AuthError> {
        self.sessions.lock().unwrap().insert(token_hash.into(), Session { user_id, family, revoked: None });
        Ok(())
    }
    async fn rotate_refresh_session_and_find_account(&self, old_hash: &str, new_hash: &str, _expires_at: DateTime<Utc>) -> Result<Account, AuthError> {
        let mut sessions = self.sessions.lock().unwrap();
        let session = sessions.get(old_hash).ok_or(AuthError::InvalidRefreshToken)?;
        let (user_id, family, revoked) = (session.user_id, session.family, session.revoked);
        if revoked == Some("rotated") {
            for s in sessions.values_mut().filter(|s| s.family == family && s.revoked.is_none()) {
                s.revoked = Some("reuse_detected");
            }
            return Err(AuthError::InvalidRefreshToken);
        }
        if revoked.is_some() {
            return Err(AuthError::InvalidRefreshToken);
        }
        let account = self
            .accounts
            .lock()
            .unwrap()
            .values()
            .find(|a| a.user_id == user_id)
            .cloned()
            .ok_or(AuthError::InvalidRefreshToken)?;
        if !account.active {
            return Err(AuthError::InactiveAccount);
        }
        sessions.get_mut(old_hash).unwrap().revoked = Some("rotated");
        sessions.insert(new_hash.into(), Session { user_id, family, revoked: None });
        Ok(account)
    }
    async fn revoke_refresh_session(&self, token_hash: &str) -> Result<(), AuthError> {
        if let Some(session) = self.sessions.lock().unwrap().get_mut(token_hash) {
            session.revoked.get_or_insert("logout");
        }
        Ok(())
    }
    async fn save_reset_otp(&self, user_id: Uuid, otp_hash: &str, _expires_at: DateTime<Utc>, _ip: Option<&str>) -> Result<(), AuthError> {
        let mut otps = self.otps.lock().unwrap();
        for otp in otps.iter_mut().filter(|o| o.user_id == user_id) {
            otp.consumed = true;
        }
        otps.push(Otp { user_id, hash: otp_hash.into(), attempts: 0, consumed: false });
        Ok(())
    }
    async fn reset_password_with_otp(&self, user_id: Uuid, otp_hash: &str, new_password_hash: &str, max_attempts: i16) -> Result<(), AuthError> {
        let mut otps = self.otps.lock().unwrap();
        let otp = otps.iter_mut().rev().find(|o| o.user_id == user_id && !o.consumed).ok_or(AuthError::InvalidOtp)?;
        if otp.attempts >= max_attempts {
            return Err(AuthError::InvalidOtp);
        }
        if otp.hash != otp_hash {
            otp.attempts += 1;
            return Err(AuthError::InvalidOtp);
        }
        otp.consumed = true;
        for account in self.accounts.lock().unwrap().values_mut().filter(|a| a.user_id == user_id) {
            account.password_hash = new_password_hash.into();
        }
        for session in self.sessions.lock().unwrap().values_mut().filter(|s| s.user_id == user_id && s.revoked.is_none()) {
            session.revoked = Some("password_reset");
        }
        self.failures.lock().unwrap().remove(&user_id);
        Ok(())
    }
    async fn save_pending_registration(&self, pending: &PendingRegistration, otp_hash: &str, _expires_at: DateTime<Utc>, _ip: Option<&str>) -> Result<(), AuthError> {
        self.pending.lock().unwrap().insert(pending.email.clone(), (pending.clone(), otp_hash.into(), 0));
        Ok(())
    }
    async fn take_pending_registration(&self, email: &str, otp_hash: &str, max_attempts: i16) -> Result<PendingRegistration, AuthError> {
        let mut pending = self.pending.lock().unwrap();
        let entry = pending.get_mut(email).ok_or(AuthError::InvalidOtp)?;
        if entry.2 >= max_attempts {
            return Err(AuthError::InvalidOtp);
        }
        if entry.1 != otp_hash {
            entry.2 += 1;
            return Err(AuthError::InvalidOtp);
        }
        Ok(pending.remove(email).unwrap().0)
    }
}

struct TestHasher;
impl PasswordHasher for TestHasher {
    fn hash(&self, password: &str) -> Result<String, AuthError> {
        Ok(format!("test:{password}"))
    }
    fn verify(&self, password: &str, hash: &str) -> Result<bool, AuthError> {
        Ok(hash == format!("test:{password}"))
    }
}

struct TestTokens;
impl TokenService for TestTokens {
    fn issue(&self, user_id: Uuid, _email: &str, roles: &[String], _perms: &[String]) -> Result<(String, i64), AuthError> {
        Ok((format!("access:{user_id}:{}", roles.join(",")), 900))
    }
    fn new_refresh_token(&self) -> String {
        Uuid::new_v4().to_string()
    }
    fn hash_refresh_token(&self, raw: &str) -> String {
        format!("hash:{raw}")
    }
    fn refresh_expiry(&self) -> DateTime<Utc> {
        Utc::now() + chrono::Duration::days(1)
    }
    /// Đọc lại token giả dạng "access:<user_id>:<roles>" do `issue` sinh ra
    fn verify_access_token(&self, token: &str) -> Result<AccessClaims, AuthError> {
        let sub = token
            .strip_prefix("access:")
            .and_then(|rest| rest.split(':').next())
            .and_then(|id| id.parse().ok())
            .ok_or(AuthError::InvalidAccessToken)?;
        Ok(AccessClaims { sub, email: String::new(), roles: vec![], perms: vec![], exp: 0, iat: 0, iss: String::new(), aud: String::new(), typ: "access".into() })
    }
    fn new_otp(&self) -> String {
        "123456".into()
    }
}

/// Ghi lại OTP đã gửi để kiểm thử thay cho email
#[derive(Default)]
struct CapturingSender {
    sent: Mutex<Vec<(String, String)>>,
    purposes: Mutex<Vec<OtpPurpose>>,
    /// (người nhận, tiêu đề) của thư báo
    notices: Mutex<Vec<(String, String)>>,
}
#[async_trait]
impl crate::auth::ports::OtpSender for CapturingSender {
    async fn send_otp(&self, email: &str, otp: &str, purpose: OtpPurpose) -> Result<(), AuthError> {
        self.sent.lock().unwrap().push((email.into(), otp.into()));
        self.purposes.lock().unwrap().push(purpose);
        Ok(())
    }
    async fn send_notice(&self, email: &str, subject: &str, _body: &str) -> Result<(), AuthError> {
        self.notices.lock().unwrap().push((email.into(), subject.into()));
        Ok(())
    }
}

/// Google giả: chỉ chấp nhận token "valid:<email>"
struct FakeGoogle;
#[async_trait]
impl GoogleVerifier for FakeGoogle {
    async fn verify(&self, access_token: &str) -> Result<SocialIdentity, AuthError> {
        access_token
            .strip_prefix("valid:")
            .map(|email| SocialIdentity { email: email.into(), name: Some("Người Dùng Google".into()) })
            .ok_or(AuthError::GoogleAuthFailed)
    }
}

/// Facebook giả: "fb:<email>" hợp lệ, "fb-noemail" là tài khoản không chia sẻ email
struct FakeFacebook;
#[async_trait]
impl FacebookVerifier for FakeFacebook {
    async fn verify(&self, access_token: &str) -> Result<SocialIdentity, AuthError> {
        if access_token == "fb-noemail" {
            return Err(AuthError::SocialEmailMissing);
        }
        access_token
            .strip_prefix("fb:")
            .map(|email| SocialIdentity { email: email.into(), name: Some("Người Dùng Facebook".into()) })
            .ok_or(AuthError::FacebookAuthFailed)
    }
}

#[tokio::test]
async fn facebook_login_creates_customer_once_and_links_to_existing_email() {
    let (service, repo, _) = service_with_mail();
    let service = service.with_facebook(Arc::new(FakeFacebook));
    let tokens = service.login_with_facebook("fb:Khach@Gmail.com", None).await.unwrap();
    assert!(tokens.access_token.ends_with(":customer"));
    assert_eq!(repo.providers.lock().unwrap().get("khach@gmail.com"), Some(&"facebook"));
    // Cùng email đăng nhập bằng Google sau đó: dùng lại đúng tài khoản
    service.login_with_google("valid:khach@gmail.com", None).await.unwrap();
    service.login_with_facebook("fb:khach@gmail.com", None).await.unwrap();
    assert_eq!(repo.accounts.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn facebook_login_rejects_forged_token_missing_email_and_missing_config() {
    let (plain, _) = service();
    assert_eq!(plain.login_with_facebook("fb:a@gmail.com", None).await.unwrap_err(), AuthError::FacebookNotConfigured);
    let (service, repo, _) = service_with_mail();
    let service = service.with_facebook(Arc::new(FakeFacebook));
    assert_eq!(service.login_with_facebook("forged", None).await.unwrap_err(), AuthError::FacebookAuthFailed);
    assert_eq!(service.login_with_facebook("fb-noemail", None).await.unwrap_err(), AuthError::SocialEmailMissing);
    assert_eq!(service.login_with_facebook(" ", None).await.unwrap_err(), AuthError::FacebookAuthFailed);
    assert!(repo.accounts.lock().unwrap().is_empty());
}

fn service_with_mail() -> (AuthUseCases, Arc<MemoryRepository>, Arc<CapturingSender>) {
    let repo = Arc::new(MemoryRepository::default());
    let sender = Arc::new(CapturingSender::default());
    let service = AuthUseCases::new(repo.clone(), Arc::new(TestHasher), Arc::new(TestTokens))
        .with_otp_sender(sender.clone())
        .with_google(Arc::new(FakeGoogle));
    (service, repo, sender)
}

fn profile(name: &str) -> RegisterProfile {
    RegisterProfile { full_name: Some(name.into()), phone: Some("0901234567".into()) }
}

#[tokio::test]
async fn registration_sends_otp_and_creates_account_only_after_verification() {
    let (service, repo, sender) = service_with_mail();
    service.start_registration(" New@Example.com ", "correct-horse", profile("Khách Mới"), None).await.unwrap();
    assert!(repo.accounts.lock().unwrap().is_empty(), "no account before the email is verified");
    let (email, otp) = sender.sent.lock().unwrap()[0].clone();
    assert_eq!(email, "new@example.com");
    assert_eq!(sender.purposes.lock().unwrap()[0], OtpPurpose::Register);

    let tokens = service.verify_registration("new@example.com", &otp).await.unwrap();
    assert!(tokens.access_token.ends_with(":customer"));
    assert!(repo.accounts.lock().unwrap().contains_key("new@example.com"));
    assert!(service.login("new@example.com", "correct-horse").await.is_ok());
    // Mã đã dùng không dùng lại được
    assert_eq!(service.verify_registration("new@example.com", &otp).await.unwrap_err(), AuthError::InvalidOtp);
}

#[tokio::test]
async fn registration_otp_is_blocked_after_too_many_wrong_codes() {
    let (service, repo, sender) = service_with_mail();
    service.start_registration("new@example.com", "correct-horse", profile("Khách Mới"), None).await.unwrap();
    let otp = sender.sent.lock().unwrap()[0].1.clone();
    for _ in 0..OTP_MAX_ATTEMPTS {
        assert_eq!(service.verify_registration("new@example.com", "000000").await.unwrap_err(), AuthError::InvalidOtp);
    }
    assert_eq!(service.verify_registration("new@example.com", &otp).await.unwrap_err(), AuthError::InvalidOtp);
    assert!(repo.accounts.lock().unwrap().is_empty());
    // Đăng ký lại thì nhận mã mới và xác thực được
    service.start_registration("new@example.com", "correct-horse", profile("Khách Mới"), None).await.unwrap();
    let fresh = sender.sent.lock().unwrap()[1].1.clone();
    assert!(service.verify_registration("new@example.com", &fresh).await.is_ok());
}

#[tokio::test]
async fn registration_rejects_existing_email_and_bad_input_without_sending_mail() {
    let (service, _, sender) = service_with_mail();
    service.register("taken@example.com", "correct-horse").await.unwrap();
    assert_eq!(service.start_registration("taken@example.com", "correct-horse", profile("Ai Đó"), None).await.unwrap_err(), AuthError::DuplicateEmail);
    assert!(matches!(service.start_registration("x@example.com", "short", profile("Ai Đó"), None).await, Err(AuthError::Validation(_))));
    assert!(sender.sent.lock().unwrap().is_empty());
}

#[tokio::test]
async fn registration_without_mail_delivery_fails_cleanly() {
    let (service, repo) = service();
    assert_eq!(service.start_registration("new@example.com", "correct-horse", profile("Khách"), None).await.unwrap_err(), AuthError::EmailDeliveryFailed);
    assert!(repo.pending.lock().unwrap().is_empty());
}

#[tokio::test]
async fn google_login_creates_customer_account_once_and_reuses_it() {
    let (service, repo, _) = service_with_mail();
    let first = service.login_with_google("valid:Khach@Gmail.com", None).await.unwrap();
    assert!(first.access_token.ends_with(":customer"));
    assert_eq!(repo.providers.lock().unwrap().get("khach@gmail.com"), Some(&"google"));
    service.login_with_google("valid:khach@gmail.com", None).await.unwrap();
    assert_eq!(repo.accounts.lock().unwrap().len(), 1, "second Google login reuses the account");
}

#[tokio::test]
async fn google_login_links_to_existing_password_account() {
    let (service, repo, _) = service_with_mail();
    service.register("khach@gmail.com", "correct-horse").await.unwrap();
    service.login_with_google("valid:khach@gmail.com", None).await.unwrap();
    assert_eq!(repo.accounts.lock().unwrap().len(), 1);
    assert!(service.login("khach@gmail.com", "correct-horse").await.is_ok(), "password still works");
}

#[tokio::test]
async fn google_login_rejects_bad_token_locked_account_and_missing_config() {
    let (plain, _) = service();
    let (service, repo, _) = service_with_mail();
    assert_eq!(service.login_with_google("forged", None).await.unwrap_err(), AuthError::GoogleAuthFailed);
    service.register("locked@gmail.com", "correct-horse").await.unwrap();
    repo.accounts.lock().unwrap().get_mut("locked@gmail.com").unwrap().active = false;
    assert_eq!(service.login_with_google("valid:locked@gmail.com", None).await.unwrap_err(), AuthError::InactiveAccount);
    assert_eq!(plain.login_with_google("valid:a@gmail.com", None).await.unwrap_err(), AuthError::GoogleNotConfigured);
}

fn service() -> (AuthUseCases, Arc<MemoryRepository>) {
    let repo = Arc::new(MemoryRepository::default());
    (
        AuthUseCases::new(repo.clone(), Arc::new(TestHasher), Arc::new(TestTokens)),
        repo,
    )
}

#[tokio::test]
async fn account_is_locked_after_repeated_wrong_passwords() {
    let repo = Arc::new(MemoryRepository::default());
    let service = AuthUseCases::new(repo.clone(), Arc::new(TestHasher), Arc::new(TestTokens))
        .with_policy(LoginPolicy { max_failed_attempts: 3, lockout_minutes: 15 });
    service.register("person@example.com", "correct-horse").await.unwrap();
    for _ in 0..3 {
        assert_eq!(service.login("person@example.com", "wrong-pass").await.unwrap_err(), AuthError::InvalidCredentials);
    }
    // Ngay cả mật khẩu đúng cũng bị chặn khi đang khóa
    assert_eq!(service.login("person@example.com", "correct-horse").await.unwrap_err(), AuthError::AccountLocked);
}

#[tokio::test]
async fn successful_login_resets_failure_counter() {
    let (service, repo) = service();
    service.register("person@example.com", "correct-horse").await.unwrap();
    service.login("person@example.com", "wrong-pass").await.unwrap_err();
    service.login("person@example.com", "correct-horse").await.unwrap();
    assert!(repo.failures.lock().unwrap().is_empty());
}

#[tokio::test]
async fn registration_creates_customer_account_and_puts_roles_in_token() {
    let (service, repo) = service();
    let profile = RegisterProfile { full_name: Some("Nguyễn Văn A".into()), phone: Some(" 0901234567 ".into()) };
    let tokens = service.register_with_profile("person@example.com", "correct-horse", profile).await.unwrap();
    let account = repo.accounts.lock().unwrap().get("person@example.com").cloned().unwrap();
    assert_eq!(account.roles, vec!["customer".to_owned()]);
    assert!(tokens.access_token.ends_with(":customer"), "roles travel inside the access token");
}

#[tokio::test]
async fn bootstrap_admin_email_gets_admin_role_on_registration() {
    let repo = Arc::new(MemoryRepository::default());
    let service = AuthUseCases::new(repo.clone(), Arc::new(TestHasher), Arc::new(TestTokens))
        .with_bootstrap_admins(vec!["admin@evora.vn".into()]);
    let tokens = service.register("Admin@Evora.vn", "correct-horse").await.unwrap();
    assert!(tokens.access_token.ends_with(":customer,admin"));
}

#[tokio::test]
async fn register_validates_full_name() {
    let (service, _) = service();
    let profile = RegisterProfile { full_name: Some(" ".into()), phone: None };
    assert!(matches!(service.register_with_profile("person@example.com", "correct-horse", profile).await, Err(AuthError::Validation(_))));
}

#[tokio::test]
async fn register_normalizes_email_and_creates_tokens() {
    let (service, repo) = service();
    let tokens = service.register(" Person@Example.com ", "correct-horse").await.unwrap();
    assert_eq!(tokens.token_type, "Bearer");
    assert_eq!(tokens.expires_in, 900);
    assert!(repo.accounts.lock().unwrap().contains_key("person@example.com"));
    assert_eq!(repo.active_sessions(), 1);
}

#[tokio::test]
async fn register_rejects_duplicate_email() {
    let (service, _) = service();
    service.register("person@example.com", "correct-horse").await.unwrap();
    assert_eq!(service.register("person@example.com", "another-pass").await.unwrap_err(), AuthError::DuplicateEmail);
}

#[tokio::test]
async fn login_requires_valid_password_and_active_account() {
    let (service, _) = service();
    service.register("person@example.com", "correct-horse").await.unwrap();
    assert_eq!(service.login("person@example.com", "wrong-password").await.unwrap_err(), AuthError::InvalidCredentials);
    assert_eq!(service.login("missing@example.com", "correct-horse").await.unwrap_err(), AuthError::InvalidCredentials);
    assert!(service.login("person@example.com", "correct-horse").await.is_ok());
}

#[tokio::test]
async fn login_rejects_inactive_account() {
    let (service, repo) = service();
    service.register("person@example.com", "correct-horse").await.unwrap();
    repo.accounts.lock().unwrap().get_mut("person@example.com").unwrap().active = false;
    assert_eq!(service.login("person@example.com", "correct-horse").await.unwrap_err(), AuthError::InactiveAccount);
}

#[tokio::test]
async fn refresh_rotates_token_and_rejects_reuse() {
    let (service, repo) = service();
    let initial = service.register("person@example.com", "correct-horse").await.unwrap();
    let rotated = service.refresh(&initial.refresh_token).await.unwrap();
    assert_ne!(initial.refresh_token, rotated.refresh_token);
    assert!(service.refresh(&rotated.refresh_token).await.is_ok());
    assert_eq!(repo.active_sessions(), 1);
}

#[tokio::test]
async fn reusing_a_rotated_refresh_token_revokes_the_whole_session_family() {
    let (service, repo) = service();
    let initial = service.register("person@example.com", "correct-horse").await.unwrap();
    let rotated = service.refresh(&initial.refresh_token).await.unwrap();
    // Kẻ trộm dùng lại token cũ: bị từ chối và phiên hợp lệ mới nhất cũng bị thu hồi
    assert_eq!(service.refresh(&initial.refresh_token).await.unwrap_err(), AuthError::InvalidRefreshToken);
    assert_eq!(service.refresh(&rotated.refresh_token).await.unwrap_err(), AuthError::InvalidRefreshToken);
    assert_eq!(repo.active_sessions(), 0);
}

#[tokio::test]
async fn logout_revokes_refresh_token() {
    let (service, _) = service();
    let initial = service.register("person@example.com", "correct-horse").await.unwrap();
    service.logout(&initial.refresh_token).await.unwrap();
    assert_eq!(service.refresh(&initial.refresh_token).await.unwrap_err(), AuthError::InvalidRefreshToken);
}

#[tokio::test]
async fn registration_rejects_weak_password_before_writing() {
    let (service, repo) = service();
    assert!(matches!(service.register("person@example.com", "weak").await, Err(AuthError::Validation(_))));
    assert!(repo.accounts.lock().unwrap().is_empty());
}

#[tokio::test]
async fn password_reset_with_otp_changes_password_and_revokes_sessions() {
    let repo = Arc::new(MemoryRepository::default());
    let sender = Arc::new(CapturingSender::default());
    let service = AuthUseCases::new(repo.clone(), Arc::new(TestHasher), Arc::new(TestTokens)).with_otp_sender(sender.clone());
    service.register("person@example.com", "correct-horse").await.unwrap();
    service.request_password_reset("Person@Example.com", None).await.unwrap();
    let (email, otp) = sender.sent.lock().unwrap()[0].clone();
    assert_eq!(email, "person@example.com");

    service.reset_password("person@example.com", &otp, "new-secret-pass").await.unwrap();
    assert_eq!(repo.active_sessions(), 0, "old sessions are revoked after a reset");
    assert_eq!(service.login("person@example.com", "correct-horse").await.unwrap_err(), AuthError::InvalidCredentials);
    assert!(service.login("person@example.com", "new-secret-pass").await.is_ok());
    // OTP chỉ dùng được một lần
    assert_eq!(service.reset_password("person@example.com", &otp, "third-password").await.unwrap_err(), AuthError::InvalidOtp);
}

#[tokio::test]
async fn otp_is_blocked_after_too_many_wrong_codes() {
    let (service, _) = service();
    service.register("person@example.com", "correct-horse").await.unwrap();
    service.request_password_reset("person@example.com", None).await.unwrap();
    for _ in 0..OTP_MAX_ATTEMPTS {
        assert_eq!(service.reset_password("person@example.com", "000000", "new-secret-pass").await.unwrap_err(), AuthError::InvalidOtp);
    }
    // Đã hết lượt: kể cả mã đúng cũng bị từ chối, phải xin mã mới
    assert_eq!(service.reset_password("person@example.com", "123456", "new-secret-pass").await.unwrap_err(), AuthError::InvalidOtp);
}

#[tokio::test]
async fn password_reset_request_does_not_reveal_unknown_emails() {
    let repo = Arc::new(MemoryRepository::default());
    let sender = Arc::new(CapturingSender::default());
    let service = AuthUseCases::new(repo, Arc::new(TestHasher), Arc::new(TestTokens)).with_otp_sender(sender.clone());
    assert!(service.request_password_reset("nobody@example.com", None).await.is_ok());
    assert!(service.request_password_reset("not-an-email", None).await.is_ok());
    assert!(sender.sent.lock().unwrap().is_empty());
}

#[tokio::test]
async fn change_password_requires_current_password_and_logs_out_other_devices() {
    let (service, repo, sender) = service_with_mail();
    let first = service.register("person@example.com", "correct-horse").await.unwrap();
    let other_device = service.login("person@example.com", "correct-horse").await.unwrap();

    assert_eq!(service.request_password_change(&first.access_token, "wrong-pass", "new-secret-pass").await.unwrap_err(), AuthError::WrongPassword);
    assert!(matches!(service.request_password_change(&first.access_token, "correct-horse", "short").await, Err(AuthError::Validation(_))));
    assert!(matches!(service.request_password_change(&first.access_token, "correct-horse", "correct-horse").await, Err(AuthError::Validation(_))));
    assert_eq!(service.request_password_change("forged", "correct-horse", "new-secret-pass").await.unwrap_err(), AuthError::InvalidAccessToken);

    // Bước 1: đúng mật khẩu hiện tại → OTP gửi về email tài khoản; mật khẩu chưa đổi
    service.request_password_change(&first.access_token, "correct-horse", "new-secret-pass").await.unwrap();
    let (to, otp) = sender.sent.lock().unwrap().last().cloned().unwrap();
    assert_eq!(to, "person@example.com");
    assert_eq!(*sender.purposes.lock().unwrap().last().unwrap(), OtpPurpose::ChangePassword);
    assert!(service.login("person@example.com", "correct-horse").await.is_ok(), "old password still valid before OTP");
    // Bước 2: mã sai bị từ chối, mã đúng mới đổi
    assert_eq!(service.confirm_password_change(&first.access_token, "000000").await.unwrap_err(), AuthError::InvalidOtp);
    let fresh = service.confirm_password_change(&first.access_token, &otp).await.unwrap();
    assert_eq!(service.confirm_password_change(&fresh.access_token, &otp).await.unwrap_err(), AuthError::InvalidOtp, "code is single-use");
    // Thiết bị khác bị đăng xuất, thiết bị đang dùng nhận phiên mới
    assert_eq!(service.refresh(&other_device.refresh_token).await.unwrap_err(), AuthError::InvalidRefreshToken);
    assert!(service.refresh(&fresh.refresh_token).await.is_ok());
    assert_eq!(service.login("person@example.com", "correct-horse").await.unwrap_err(), AuthError::InvalidCredentials);
    assert!(service.login("person@example.com", "new-secret-pass").await.is_ok());
    assert_eq!(sender.notices.lock().unwrap()[0].0, "person@example.com", "owner is told the password changed");
    // fresh + lần đăng nhập thử ở bước 1 bị thu hồi + lần đăng nhập bằng mật khẩu mới
    assert!(repo.active_sessions() >= 2);
}

#[tokio::test]
async fn email_change_needs_password_and_otp_sent_to_the_new_address() {
    let (service, repo, sender) = service_with_mail();
    let session = service.register("old@example.com", "correct-horse").await.unwrap();
    let other_device = service.login("old@example.com", "correct-horse").await.unwrap();

    assert_eq!(service.request_email_change(&session.access_token, "new@example.com", "wrong-pass").await.unwrap_err(), AuthError::WrongPassword);
    assert!(matches!(service.request_email_change(&session.access_token, "old@example.com", "correct-horse").await, Err(AuthError::Validation(_))));
    let new_email = service.request_email_change(&session.access_token, " New@Example.com ", "correct-horse").await.unwrap();
    assert_eq!(new_email, "new@example.com");
    let (to, otp) = sender.sent.lock().unwrap().last().cloned().unwrap();
    assert_eq!(to, "new@example.com", "code goes to the NEW address to prove ownership");
    assert_eq!(*sender.purposes.lock().unwrap().last().unwrap(), OtpPurpose::ChangeEmail);
    // Chưa xác nhận thì email chưa đổi
    assert!(repo.accounts.lock().unwrap().contains_key("old@example.com"));

    assert_eq!(service.confirm_email_change(&session.access_token, "000000").await.unwrap_err(), AuthError::InvalidOtp);
    let fresh = service.confirm_email_change(&session.access_token, &otp).await.unwrap();
    assert!(repo.accounts.lock().unwrap().contains_key("new@example.com"));
    assert!(!repo.accounts.lock().unwrap().contains_key("old@example.com"));
    assert!(service.login("new@example.com", "correct-horse").await.is_ok());
    assert_eq!(service.login("old@example.com", "correct-horse").await.unwrap_err(), AuthError::InvalidCredentials);
    assert_eq!(service.refresh(&other_device.refresh_token).await.unwrap_err(), AuthError::InvalidRefreshToken);
    assert!(service.refresh(&fresh.refresh_token).await.is_ok());
    let notices = sender.notices.lock().unwrap();
    assert!(notices.iter().any(|(to, _)| to == "old@example.com"), "old address is warned about the change");
    drop(notices);
    // Mã đã dùng không dùng lại được
    assert_eq!(service.confirm_email_change(&fresh.access_token, &otp).await.unwrap_err(), AuthError::InvalidOtp);
}

#[tokio::test]
async fn email_change_rejects_address_of_another_account() {
    let (service, _, _) = service_with_mail();
    let session = service.register("me@example.com", "correct-horse").await.unwrap();
    service.register("taken@example.com", "correct-horse").await.unwrap();
    assert_eq!(service.request_email_change(&session.access_token, "taken@example.com", "correct-horse").await.unwrap_err(), AuthError::DuplicateEmail);
}
