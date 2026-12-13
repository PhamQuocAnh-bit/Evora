use std::{
    collections::{HashMap, HashSet},
    sync::Mutex,
};

use async_trait::async_trait;
use chrono::Utc;

use super::*;
use crate::{
    domain::{EmailSpec, IngestOutcome, PendingEmail},
    domain::tests::{event, to_user},
    ports::{Mailer, NotificationRepository},
};

/// Kho trong bộ nhớ – cùng luật với PostgreSQL (chống trùng theo event_id, quyền xem theo người nhận/quyền)
#[derive(Default)]
struct Memory {
    processed: Mutex<HashSet<Uuid>>,
    notes: Mutex<Vec<(Uuid, Option<Uuid>, Option<String>, String)>>,
    reads: Mutex<HashSet<(Uuid, Uuid)>>,
    emails: Mutex<HashMap<Uuid, (PendingEmail, String)>>,
}

impl Memory {
    fn visible(&self, user: Uuid, perms: &[String]) -> Vec<(Uuid, String)> {
        self.notes.lock().unwrap().iter().filter(|(_, r, p, _)| *r == Some(user) || p.as_ref().is_some_and(|p| perms.contains(p))).map(|(id, _, _, t)| (*id, t.clone())).collect()
    }
}

#[async_trait]
impl NotificationRepository for Memory {
    async fn ingest(&self, e: &IncomingEvent) -> Result<IngestOutcome, NotifyError> {
        if !self.processed.lock().unwrap().insert(e.id) {
            return Ok(IngestOutcome { created: false, notifications: 0, emails: 0 });
        }
        for n in &e.payload.notifications {
            self.notes.lock().unwrap().push((Uuid::new_v4(), n.recipient_id, n.recipient_permission.clone(), n.title.clone()));
        }
        for m in &e.payload.emails {
            let id = Uuid::new_v4();
            self.emails.lock().unwrap().insert(id, (PendingEmail { id, recipient_email: m.to.clone(), subject: m.subject.clone(), body: m.body.clone(), attempts: 0 }, "pending".into()));
        }
        Ok(IngestOutcome { created: true, notifications: e.payload.notifications.len() as u64, emails: e.payload.emails.len() as u64 })
    }
    async fn list(&self, user: Uuid, perms: &[String], limit: i64) -> Result<Vec<Notification>, NotifyError> {
        let reads = self.reads.lock().unwrap();
        Ok(self
            .visible(user, perms)
            .into_iter()
            .take(limit as usize)
            .map(|(id, title)| Notification { id, category: "system".into(), title, body: None, link: None, read: reads.contains(&(id, user)), created_at: Utc::now() })
            .collect())
    }
    async fn unread_count(&self, user: Uuid, perms: &[String]) -> Result<i64, NotifyError> {
        let reads = self.reads.lock().unwrap();
        Ok(self.visible(user, perms).iter().filter(|(id, _)| !reads.contains(&(*id, user))).count() as i64)
    }
    async fn mark_read(&self, user: Uuid, perms: &[String], ids: &[Uuid]) -> Result<u64, NotifyError> {
        let mut count = 0;
        for (id, _) in self.visible(user, perms) {
            if (ids.is_empty() || ids.contains(&id)) && self.reads.lock().unwrap().insert((id, user)) {
                count += 1;
            }
        }
        Ok(count)
    }
    async fn due_emails(&self, _limit: i64) -> Result<Vec<PendingEmail>, NotifyError> {
        Ok(self.emails.lock().unwrap().values().filter(|(_, s)| s == "pending").map(|(e, _)| e.clone()).collect())
    }
    async fn email_sent(&self, id: Uuid) -> Result<(), NotifyError> {
        self.emails.lock().unwrap().get_mut(&id).unwrap().1 = "sent".into();
        Ok(())
    }
    async fn email_failed(&self, id: Uuid, _error: &str, give_up: bool, _retry: i64) -> Result<(), NotifyError> {
        let mut emails = self.emails.lock().unwrap();
        let entry = emails.get_mut(&id).unwrap();
        entry.0.attempts += 1;
        if give_up {
            entry.1 = "failed".into();
        }
        Ok(())
    }
}

struct FailingMailer;
#[async_trait]
impl Mailer for FailingMailer {
    async fn send(&self, _to: &str, _subject: &str, _body: &str) -> Result<(), String> {
        Err("smtp down".into())
    }
}

fn cases(mailer: Arc<dyn Mailer>) -> (Arc<Memory>, NotificationUseCases) {
    let repo = Arc::new(Memory::default());
    (repo.clone(), NotificationUseCases::new(repo, mailer))
}
fn principal(user: Uuid, perms: &[&str]) -> Principal {
    Principal { user_id: user, permissions: perms.iter().map(|p| (*p).to_owned()).collect() }
}

#[tokio::test]
async fn same_event_twice_creates_one_notification() {
    let (repo, cases) = cases(Arc::new(crate::adapters::mailer::LogMailer));
    let user = Uuid::new_v4();
    let e = event(vec![to_user(user, "Báo giá mới")], vec![]);
    assert!(cases.ingest(e.clone()).await.unwrap().created);
    assert!(!cases.ingest(e).await.unwrap().created, "gửi lại cùng event_id");
    assert_eq!(repo.notes.lock().unwrap().len(), 1);
    assert_eq!(cases.unread_count(&principal(user, &[])).await.unwrap(), 1);
}

#[tokio::test]
async fn invalid_event_is_rejected_before_writing() {
    let (repo, cases) = cases(Arc::new(crate::adapters::mailer::LogMailer));
    let mut spec = to_user(Uuid::new_v4(), "x");
    spec.recipient_id = None;
    assert!(matches!(cases.ingest(event(vec![spec], vec![])).await, Err(NotifyError::Invalid(_))));
    assert!(repo.processed.lock().unwrap().is_empty(), "sự kiện lỗi không được đánh dấu đã xử lý");
}

#[tokio::test]
async fn users_only_see_and_mark_their_own_notifications() {
    let (_, cases) = cases(Arc::new(crate::adapters::mailer::LogMailer));
    let (alice, bob) = (Uuid::new_v4(), Uuid::new_v4());
    let mut by_permission = to_user(alice, "Yêu cầu mới");
    by_permission.recipient_id = None;
    by_permission.recipient_permission = Some("request.process".into());
    cases.ingest(event(vec![to_user(alice, "Riêng Alice"), by_permission], vec![])).await.unwrap();

    let alice_p = principal(alice, &[]);
    let sales = principal(bob, &["request.process"]);
    assert_eq!(cases.list(&alice_p, None).await.unwrap().len(), 1, "Alice không có quyền request.process");
    let bob_list = cases.list(&sales, None).await.unwrap();
    assert_eq!(bob_list.iter().map(|n| n.title.as_str()).collect::<Vec<_>>(), vec!["Yêu cầu mới"]);

    // Bob đánh dấu id thông báo riêng của Alice ⇒ bỏ qua im lặng, Alice vẫn chưa đọc
    let alice_note = cases.list(&alice_p, None).await.unwrap()[0].id;
    assert_eq!(cases.mark_read(&sales, vec![alice_note]).await.unwrap(), 0);
    assert_eq!(cases.unread_count(&alice_p).await.unwrap(), 1);
    // Đánh dấu tất cả chỉ tác động thông báo của mình; thông báo theo quyền đọc riêng từng người
    assert_eq!(cases.mark_read(&sales, vec![]).await.unwrap(), 1);
    assert_eq!(cases.unread_count(&sales).await.unwrap(), 0);
    assert_eq!(cases.unread_count(&principal(Uuid::new_v4(), &["request.process"])).await.unwrap(), 1);
    assert!(cases.mark_read(&sales, vec![Uuid::new_v4(); 201]).await.is_err());
}

#[tokio::test]
async fn emails_are_logged_in_dev_and_retried_then_failed() {
    let mail = || vec![EmailSpec { to: "khach@evora.test".into(), subject: "Báo giá".into(), body: "x".into() }];
    let (repo, ok) = cases(Arc::new(crate::adapters::mailer::LogMailer));
    ok.ingest(event(vec![], mail())).await.unwrap();
    assert_eq!(ok.deliver_emails().await.unwrap(), 1);
    assert!(repo.emails.lock().unwrap().values().all(|(_, s)| s == "sent"));

    let (repo, failing) = cases(Arc::new(FailingMailer));
    failing.ingest(event(vec![], mail())).await.unwrap();
    for _ in 0..MAX_EMAIL_ATTEMPTS {
        failing.deliver_emails().await.unwrap();
    }
    let (email, status) = repo.emails.lock().unwrap().values().next().cloned().unwrap();
    assert_eq!((email.attempts, status.as_str()), (MAX_EMAIL_ATTEMPTS, "failed"));
    assert_eq!(failing.deliver_emails().await.unwrap(), 0, "email failed không gửi lại nữa");
}

#[tokio::test]
async fn list_limit_is_clamped() {
    let (_, cases) = cases(Arc::new(crate::adapters::mailer::LogMailer));
    let user = Uuid::new_v4();
    cases.ingest(event((0..30).map(|i| to_user(user, &format!("t{i}"))).collect(), vec![])).await.unwrap();
    assert_eq!(cases.list(&principal(user, &[]), Some(0)).await.unwrap().len(), 1);
    assert_eq!(cases.list(&principal(user, &[]), Some(10_000)).await.unwrap().len(), 30);
}
