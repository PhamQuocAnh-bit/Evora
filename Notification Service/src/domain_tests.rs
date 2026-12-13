use super::*;

pub(crate) fn event(notifications: Vec<NotificationSpec>, emails: Vec<EmailSpec>) -> IncomingEvent {
    IncomingEvent { id: Uuid::new_v4(), event_type: "quotation.sent".into(), aggregate_type: "quotation".into(), aggregate_id: Uuid::new_v4(), payload: EventPayload { notifications, emails } }
}

pub(crate) fn to_user(user: Uuid, title: &str) -> NotificationSpec {
    NotificationSpec { recipient_id: Some(user), recipient_permission: None, category: None, title: title.into(), body: None, link: Some("/app/requests".into()) }
}

#[test]
fn valid_event_passes() {
    let e = event(vec![to_user(Uuid::new_v4(), "Báo giá mới")], vec![EmailSpec { to: "khach@evora.test".into(), subject: "Báo giá".into(), body: "Nội dung".into() }]);
    assert_eq!(e.validate(), Ok(()));
}

#[test]
fn notification_needs_a_recipient_and_title() {
    let mut spec = to_user(Uuid::new_v4(), "x");
    spec.recipient_id = None;
    assert_eq!(event(vec![spec.clone()], vec![]).validate(), Err(NotifyError::Invalid("thông báo thiếu người nhận")));
    spec.recipient_permission = Some("  ".into());
    assert!(event(vec![spec.clone()], vec![]).validate().is_err());
    spec.recipient_permission = Some("request.process".into());
    assert_eq!(event(vec![spec.clone()], vec![]).validate(), Ok(()));
    spec.title = "   ".into();
    assert_eq!(event(vec![spec], vec![]).validate(), Err(NotifyError::Invalid("title")));
}

#[test]
fn limits_follow_the_erd() {
    let mut spec = to_user(Uuid::new_v4(), &"á".repeat(200));
    assert_eq!(event(vec![spec.clone()], vec![]).validate(), Ok(()), "200 ký tự Unicode vẫn hợp lệ");
    spec.title = "á".repeat(201);
    assert!(event(vec![spec.clone()], vec![]).validate().is_err());
    spec.title = "ok".into();
    spec.link = Some(format!("/{}", "a".repeat(300)));
    assert_eq!(event(vec![spec.clone()], vec![]).validate(), Err(NotifyError::Invalid("link")));
    spec.link = Some("https://evil.example/phish".into());
    assert_eq!(event(vec![spec.clone()], vec![]).validate(), Err(NotifyError::Invalid("link")), "chỉ nhận đường dẫn nội bộ");
    spec.link = None;
    spec.category = Some("spam".into());
    assert_eq!(event(vec![spec], vec![]).validate(), Err(NotifyError::Invalid("category")));
}

#[test]
fn only_same_app_links_are_accepted() {
    for ok in ["/app/requests/1", "/khach-hang/bao-gia/x?tab=1", "/"] {
        assert!(is_internal_link(ok), "{ok}");
    }
    for bad in ["//evil.example", "/\\evil.example", "/a\\b", "https://evil.example", "evil", "/a\nb", "/a\tb", ""] {
        assert!(!is_internal_link(bad), "{bad:?}");
    }
    let mut spec = to_user(Uuid::new_v4(), "x");
    spec.link = Some("//evil.example".into());
    assert_eq!(event(vec![spec], vec![]).validate(), Err(NotifyError::Invalid("link")));
}

#[test]
fn emails_are_checked() {
    let mail = |to: &str, subject: &str| event(vec![], vec![EmailSpec { to: to.into(), subject: subject.into(), body: "b".into() }]).validate();
    assert!(mail("a@evora.test", "Tiêu đề").is_ok());
    assert!(mail("khong-co-a-cong", "x").is_err());
    assert!(mail("@evora.test", "x").is_err());
    assert!(mail("a@", "x").is_err());
    assert!(mail("a b@evora.test", "x").is_err());
    assert!(mail("a@evora.test", "chèn\r\nBcc: x@y.z").is_err(), "chặn chèn header");
    assert!(mail("a@evora.test", "").is_err());
}

#[test]
fn category_defaults_from_aggregate() {
    assert_eq!(category_of("event_request"), "request");
    assert_eq!(category_of("quotation"), "quotation");
    assert_eq!(category_of("event"), "event");
    assert_eq!(category_of("task"), "task");
    assert_eq!(category_of("la"), "system");
    let e = event(vec![], vec![]);
    let mut spec = to_user(Uuid::new_v4(), "x");
    assert_eq!(e.category_for(&spec), "quotation");
    spec.category = Some("event".into());
    assert_eq!(e.category_for(&spec), "event");
}

#[test]
fn backoff_doubles_with_cap() {
    assert_eq!((1..=7).map(backoff_minutes).collect::<Vec<_>>(), vec![2, 4, 8, 16, 32, 60, 60]);
    assert_eq!(backoff_minutes(0), 1);
}
