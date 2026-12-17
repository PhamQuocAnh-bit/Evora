use chrono::Duration;

use super::*;

fn task(phase: Option<Uuid>, status: TaskStatus, progress: i16, overdue: bool) -> EventTask {
    let now = Utc::now();
    EventTask {
        id: Uuid::new_v4(),
        event_id: Uuid::nil(),
        title: "Việc".into(),
        description: None,
        phase: "before_event".into(),
        priority: "medium".into(),
        due_date: None,
        progress_percent: progress,
        status,
        is_customer_visible: false,
        customer_output: None,
        assignee_ids: vec![],
        created_by: Uuid::nil(),
        created_at: now,
        updated_at: now,
        phase_id: phase, phase_name: None, phase_order: None, checklist_total: 0, comment_count: 0, checklist_done: 0,
        planned_start_at: None,
        planned_resources: vec![],
        estimated_hours: None,
        deliverable: None,
        plan_note: None,
        predecessor_ids: vec![],
        lead_id: None,
        quotation_item_id: None,
        requires_evidence: true,
        is_overdue: overdue,
        display_status: String::new(),
    }
}

fn phase(id: Uuid, name: &str, order: i32) -> PlanPhase {
    PlanPhase { id, event_id: Uuid::nil(), name: name.into(), sort_order: order, planned_start_at: None, planned_end_at: None, objective: None, note: None }
}

#[test]
fn overdue_only_when_past_due_and_not_done_or_waiting_review() {
    let now = Utc::now();
    let past = Some(now - Duration::hours(1));
    assert!(task_is_overdue(past, &TaskStatus::InProgress, now));
    assert!(task_is_overdue(past, &TaskStatus::Assigned, now));
    assert!(!task_is_overdue(past, &TaskStatus::Done, now));
    assert!(!task_is_overdue(past, &TaskStatus::PendingReview, now), "đang chờ QLSK xác nhận – không tính trễ cho nhân viên");
    assert!(!task_is_overdue(Some(now + Duration::hours(1)), &TaskStatus::InProgress, now), "gia hạn ⇒ hết trễ");
    assert!(!task_is_overdue(None, &TaskStatus::InProgress, now));
    assert_eq!(task_display_status(past, &TaskStatus::InProgress, now), "overdue");
    assert_eq!(task_display_status(past, &TaskStatus::PendingReview, now), "pending_review");
}

#[test]
fn revision_requires_reason_and_formats_items() {
    let input = |decision, note: Option<&str>, items: &[&str]| TaskReviewInput { decision, note: note.map(Into::into), items: items.iter().map(|s| (*s).to_owned()).collect() };
    assert_eq!(task_review_note(&input(TaskReviewDecision::Approve, None, &[])).unwrap(), None);
    assert!(task_review_note(&input(TaskReviewDecision::RequestRevision, Some("  "), &["Ảnh"])).is_err(), "12a: bắt buộc lý do");
    assert_eq!(task_review_note(&input(TaskReviewDecision::RequestRevision, Some("Thiếu ảnh"), &[" Ảnh sân khấu ", ""])).unwrap(), Some("Thiếu ảnh\n- Ảnh sân khấu".into()));
    assert!(task_review_note(&input(TaskReviewDecision::RequestRevision, Some("x"), &["a"; 31])).is_err());
}

#[test]
fn due_date_must_be_in_the_future() {
    let now = Utc::now();
    assert!(validate_due_date(now + Duration::minutes(1), now).is_ok());
    assert!(validate_due_date(now, now).is_err());
    assert!(reason(&Some(" ".into()), "lý do").is_err());
    assert_eq!(reason(&Some(" Nhà cung cấp trễ ".into()), "lý do").unwrap(), "Nhà cung cấp trễ");
}

#[test]
fn progress_averages_tasks_per_phase_and_overall() {
    let (a, b) = (Uuid::new_v4(), Uuid::new_v4());
    let phases = [phase(b, "Trong sự kiện", 2), phase(a, "Chuẩn bị", 1)];
    let tasks = vec![
        task(Some(a), TaskStatus::Done, 0, false),        // done tính 100
        task(Some(a), TaskStatus::InProgress, 50, true),  // trễ hạn
        task(Some(b), TaskStatus::PendingReview, 80, false),
        task(None, TaskStatus::Assigned, 0, false),
    ];
    let p = event_progress(Uuid::nil(), &phases, tasks);
    assert_eq!(p.phases.iter().map(|g| g.name.as_str()).collect::<Vec<_>>(), vec!["Chuẩn bị", "Trong sự kiện", "Khác"], "theo thứ tự giai đoạn");
    assert_eq!(p.phases[0].percent, 75);
    assert_eq!((p.phases[0].done, p.phases[0].overdue), (1, 1));
    assert_eq!(p.phases[1].percent, 80);
    assert_eq!(p.overall_percent, 58, "(100 + 50 + 80 + 0) / 4 = 57.5 → 58");
    assert_eq!((p.task_count, p.done, p.pending_review, p.in_progress, p.overdue), (4, 1, 1, 1, 1));
    assert_eq!(event_progress(Uuid::nil(), &[], vec![]).overall_percent, 0);
}
