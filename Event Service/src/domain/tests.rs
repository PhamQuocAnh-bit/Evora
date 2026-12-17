use super::*;
#[test]
fn request_state_machine_rejects_skipping_required_business_states() {
    assert!(valid_transition(
        &RequestStatus::New,
        &RequestStatus::Received
    ));
    assert!(!valid_transition(
        &RequestStatus::New,
        &RequestStatus::Accepted
    ));
    assert!(valid_transition(
        &RequestStatus::AwaitingCustomer,
        &RequestStatus::RevisionRequested
    ));
    // 06/12/2026: khách đồng ý ⇒ Quản lý duyệt hồ sơ ⇒ mới tạo sự kiện
    assert!(!valid_transition(&RequestStatus::Accepted, &RequestStatus::EventCreated));
    assert!(valid_transition(&RequestStatus::Approved, &RequestStatus::EventCreated));
}
#[test]
fn permission_gate_uses_permissions_not_role_names() {
    let p = Principal {
        user_id: Uuid::new_v4(),
        email: "a@b.com".into(),
        // Tên chức danh không còn quyết định quyền – chỉ danh sách quyền trong token
        roles: vec!["admin".into()],
        authorities: vec![perm::TASK_UPDATE.into()],
    };
    assert!(p.ensure_permission(perm::TASK_UPDATE).is_ok());
    assert_eq!(p.ensure_permission(perm::REQUEST_PROCESS), Err(EventError::Forbidden));
    assert!(p.ensure_any_permission(&[perm::EVENT_MANAGE, perm::TASK_UPDATE]).is_ok());
    assert!(!p.is_supervisor());
}
#[test]
fn quotation_total_uses_integer_money_and_detects_overflow() {
    let inputs = vec![
        CreateQuotationItem {
            item_name: "Stage".into(),
            description: None,
            quantity: 2,
            unit_price: 1_500_000,
            note: None,
            unit: None,
            category: None,
            days: 1,
            unit_cost: 0,
            details: vec![],
        },
        CreateQuotationItem {
            item_name: "Sound".into(),
            description: None,
            quantity: 1,
            unit_price: 500_000,
            note: None,
            unit: None,
            category: None,
            days: 1,
            unit_cost: 0,
            details: vec![],
        },
    ];
    assert_eq!(calculate_quotation_total(&inputs), Ok(3_500_000));
    let overflow = vec![CreateQuotationItem {
        item_name: "X".into(),
        description: None,
        quantity: i32::MAX,
        unit_price: i64::MAX,
        note: None,
        unit: None,
        category: None,
        days: 1,
        unit_cost: 0,
        details: vec![],
    }];
    assert!(calculate_quotation_total(&overflow).is_err());
}
#[test]
fn event_completion_is_only_allowed_from_in_progress() {
    assert!(valid_event_transition(
        &EventStatus::InProgress,
        &EventStatus::Completed
    ));
    assert!(!valid_event_transition(
        &EventStatus::Planning,
        &EventStatus::Completed
    ));
}
#[test]
fn quotation_grand_total_applies_discount_then_vat() {
    assert_eq!(quotation_grand_total(10_000_000, 1_000_000, 8), Ok(9_720_000));
    assert_eq!(quotation_grand_total(10_000_000, 0, 0), Ok(10_000_000));
    assert!(quotation_grand_total(1_000, 2_000, 8).is_err(), "discount larger than subtotal");
    assert!(quotation_grand_total(1_000, -1, 8).is_err(), "negative discount");
    assert!(quotation_grand_total(1_000, 0, 25).is_err(), "vat above 20%");
}
#[test]
fn quotation_totals_add_charges_before_vat_and_adjustments_after() {
    let charge = |mode: &str, value: i64| QuoteCharge { name: "Phí".into(), mode: mode.into(), value, amount: 0 };
    let mut charges = vec![charge("percent", 10), charge("amount", 500_000)];
    let adjustments = vec![QuoteAdjustment { name: "Làm tròn".into(), amount: -20_000 }, QuoteAdjustment { name: "Phụ thu".into(), amount: 100_000 }];
    let totals = quotation_totals(10_000_000, &mut charges, 1_500_000, 8, &adjustments).unwrap();
    assert_eq!(charges[0].amount, 1_000_000, "10% của tổng các nhóm");
    assert_eq!(totals.charges_total, 1_500_000);
    assert_eq!(totals.taxable, 10_000_000, "10tr + 1,5tr − 1,5tr chiết khấu");
    assert_eq!(totals.vat_amount, 800_000);
    assert_eq!(totals.adjustments_total, 80_000);
    assert_eq!(totals.total, 10_880_000, "điều chỉnh cộng sau VAT, không chịu thuế");
    assert!(quotation_totals(1_000, &mut [charge("percent", 101)], 0, 0, &[]).is_err());
    assert!(quotation_totals(1_000, &mut [charge("fee", 1)], 0, 0, &[]).is_err());
    assert!(quotation_totals(1_000, &mut [charge("amount", 500)], 1_600, 0, &[]).is_err(), "chiết khấu vượt tổng + chi phí");
    assert!(quotation_totals(1_000, &mut [], 0, 0, &[QuoteAdjustment { name: "x".into(), amount: -2_000 }]).is_err(), "tổng âm");
}
#[test]
fn supervisor_is_whoever_has_the_supervise_permission() {
    let principal = |perms: &[&str]| Principal { user_id: Uuid::new_v4(), email: "a@b.com".into(), roles: vec![], authorities: perms.iter().map(|p| (*p).to_owned()).collect() };
    assert!(principal(&[perm::EVENT_SUPERVISE]).is_supervisor());
    assert!(!principal(&[perm::EVENT_MANAGE, perm::QUOTATION_MANAGE]).is_supervisor());
    assert!(!principal(&[]).is_supervisor());
}
// (T-304) Luật cập nhật công việc của nhân viên chuyển sang domain/task_execution.rs – test ở đó
#[test]
fn event_lifecycle_supports_plan_return_pause_and_cancel_anytime_before_end() {
    use EventStatus::*;
    assert!(valid_event_transition(&New, &Planning), "gửi kế hoạch");
    assert!(valid_event_transition(&Planning, &New), "trả lại kế hoạch");
    assert!(valid_event_transition(&Planning, &Assigned), "duyệt kế hoạch");
    assert!(!valid_event_transition(&Planning, &InProgress), "không bỏ qua bước duyệt");
    assert!(valid_event_transition(&InProgress, &Paused) && valid_event_transition(&Paused, &InProgress));
    assert!(!valid_event_transition(&Paused, &Completed), "đang tạm dừng không hoàn tất được");
    for from in [New, Planning, Assigned, InProgress, Paused] {
        assert!(valid_event_transition(&from, &Cancelled));
    }
    assert!(!valid_event_transition(&Completed, &Cancelled));
    assert!(!valid_event_transition(&Cancelled, &InProgress));
}
#[test]
fn request_can_be_closed_early_but_not_after_quotation() {
    use RequestStatus::*;
    for from in [New, Received, Consulting] {
        assert!(valid_transition(&from, &Closed));
    }
    assert!(!valid_transition(&AwaitingCustomer, &Closed));
    assert!(!valid_transition(&Received, &Received), "không tiếp nhận hai lần");
}
#[test]
fn quotation_validity_uses_vietnam_calendar_day() {
    use chrono::{NaiveDate, TimeZone, Utc};
    // 16:59 UTC = 23:59 giờ VN cùng ngày; 17:00 UTC đã sang ngày hôm sau ở VN
    assert_eq!(vietnam_today(Utc.with_ymd_and_hms(2026, 11, 4, 16, 59, 0).unwrap()), NaiveDate::from_ymd_opt(2026, 11, 4).unwrap());
    assert_eq!(vietnam_today(Utc.with_ymd_and_hms(2026, 11, 4, 17, 0, 0).unwrap()), NaiveDate::from_ymd_opt(2026, 11, 5).unwrap());
    let today = NaiveDate::from_ymd_opt(2026, 11, 5).unwrap();
    assert!(is_past_validity(Some(NaiveDate::from_ymd_opt(2026, 11, 4).unwrap()), today), "quá hạn từ hôm qua");
    assert!(!is_past_validity(Some(today), today), "còn hiệu lực đến hết ngày valid_until");
    assert!(!is_past_validity(Some(NaiveDate::from_ymd_opt(2026, 12, 1).unwrap()), today));
    assert!(!is_past_validity(None, today), "không đặt hạn thì không tự hết hạn");
}
#[test]
fn only_latest_quotation_awaiting_customer_moves_request_back() {
    use RequestStatus::*;
    assert_eq!(request_after_expiry(true, &AwaitingCustomer), Some(AwaitingQuotation));
    assert_eq!(request_after_expiry(false, &AwaitingCustomer), None, "đã có phiên bản mới hơn");
    // Lần chạy thứ hai: hồ sơ đã về "Chờ lập báo giá" → không chuyển / không ghi lịch sử lần nữa
    assert_eq!(request_after_expiry(true, &AwaitingQuotation), None);
    for other in [Accepted, RevisionRequested, QuotationRejected, EventCreated] {
        assert_eq!(request_after_expiry(true, &other), None);
    }
}

// ---- T-301 · UC-08 Lập kế hoạch
fn plan_task(phase_id: Option<Uuid>, resources: usize) -> EventTask {
    let now = chrono::Utc::now();
    EventTask {
        id: Uuid::new_v4(), event_id: Uuid::new_v4(), title: "Dựng sân khấu".into(), description: None, phase: "before_event".into(),
        priority: "high".into(), due_date: Some(now + chrono::Duration::days(2)), progress_percent: 0, status: TaskStatus::Todo,
        is_customer_visible: false, customer_output: None, assignee_ids: vec![], created_by: Uuid::new_v4(), created_at: now, updated_at: now,
        phase_id, phase_name: None, phase_order: None, checklist_total: 0, comment_count: 0, checklist_done: 0, planned_start_at: Some(now), is_overdue: false, display_status: String::new(),
        estimated_hours: None, deliverable: None, plan_note: None, predecessor_ids: vec![], lead_id: Some(Uuid::new_v4()), quotation_item_id: None, requires_evidence: true,
        planned_resources: (0..resources).map(|_| PlannedResource { kind: ResourceType::Personnel, name: "Kỹ thuật".into(), quantity: 2, unit: "người".into(), note: None }).collect(),
    }
}
fn plan_phase(timed: bool) -> PlanPhase {
    let now = chrono::Utc::now();
    PlanPhase { id: Uuid::new_v4(), event_id: Uuid::new_v4(), name: "Chuẩn bị".into(), sort_order: 1, planned_start_at: timed.then_some(now), planned_end_at: timed.then(|| now + chrono::Duration::days(3)), objective: None, note: None }
}
#[test]
fn complete_plan_has_nothing_missing() {
    let phase = plan_phase(true);
    let task = plan_task(Some(phase.id), 1);
    assert!(plan_missing_items(1, &[phase], &[task]).is_empty());
}
#[test]
fn every_quotation_item_needs_a_task_in_the_plan() {
    let (stage, sound) = ((Uuid::new_v4(), "Sân khấu".to_owned()), (Uuid::new_v4(), "Âm thanh".to_owned()));
    let items = [stage.clone(), sound.clone()];
    let mut task = plan_task(None, 1);
    task.quotation_item_id = Some(stage.0);
    let internal = plan_task(None, 1);
    let missing = uncovered_quotation_items(&items, &[task.clone(), internal.clone()]);
    assert_eq!(missing, vec!["Hạng mục báo giá \"Âm thanh\": chưa có công việc trong kế hoạch"]);
    let mut second = internal;
    second.quotation_item_id = Some(sound.0);
    assert!(uncovered_quotation_items(&items, &[task, second]).is_empty());
    assert!(uncovered_quotation_items(&items, &[]).is_empty(), "chưa có công việc nào: đã báo ở plan_missing_items");
}
#[test]
fn submit_requires_team_lead_and_consistent_dependencies() {
    let phase = plan_phase(true);
    let mut task = plan_task(Some(phase.id), 1);
    task.lead_id = None;
    let missing = plan_missing_items(0, &[phase.clone()], &[task.clone()]);
    assert_eq!(missing[0], "Chưa thiết lập Team dự án");
    assert!(missing[1].contains("người chịu trách nhiệm chính"), "bước 14: mọi công việc phải có người phụ trách");
    // Tiền nhiệm hoàn thành SAU khi công việc sau bắt đầu → mâu thuẫn
    let before = plan_task(Some(phase.id), 1);
    let mut after = plan_task(Some(phase.id), 1);
    after.planned_start_at = Some(before.due_date.unwrap() - chrono::Duration::hours(1));
    after.predecessor_ids = vec![before.id];
    let missing = plan_missing_items(1, &[phase.clone()], &[before.clone(), after.clone()]);
    assert_eq!(missing.len(), 1);
    assert!(missing[0].contains("bắt đầu trước khi công việc tiền nhiệm"));
    after.planned_start_at = before.due_date;
    assert!(plan_missing_items(1, &[phase], &[before, after]).is_empty(), "bắt đầu đúng lúc tiền nhiệm xong là hợp lệ");
}
#[test]
fn dependency_cycles_are_detected() {
    let edge = |k: &str, p: &[&str]| (k.to_owned(), p.iter().map(|x| (*x).to_owned()).collect::<Vec<_>>());
    assert_eq!(dependency_cycle(&[edge("a", &[]), edge("b", &["a"]), edge("c", &["a", "b"])]), None);
    assert!(dependency_cycle(&[edge("a", &["c"]), edge("b", &["a"]), edge("c", &["b"])]).is_some());
}
#[test]
fn submit_lists_every_missing_item() {
    assert_eq!(plan_missing_items(1, &[], &[]), vec!["Kế hoạch chưa có giai đoạn", "Kế hoạch chưa có công việc"]);
    let phase = plan_phase(false);
    let mut task = plan_task(None, 0);
    task.planned_start_at = None;
    let missing = plan_missing_items(1, &[phase], &[task]);
    assert_eq!(missing.len(), 2);
    assert!(missing[0].contains("thiếu thời gian dự kiến"));
    assert!(missing[1].contains("giai đoạn") && missing[1].contains("thời gian bắt đầu") && missing[1].contains("nguồn lực dự kiến"));
    // Công việc gắn giai đoạn của sự kiện khác cũng tính là chưa gắn
    let other = plan_task(Some(Uuid::new_v4()), 1);
    assert!(plan_missing_items(1, &[plan_phase(true)], &[other])[0].contains("giai đoạn"));
}
#[test]
fn draft_validation_checks_format_but_allows_gaps() {
    let phase = |key: &str| PlanPhaseInput { key: key.into(), name: "Giai đoạn".into(), planned_start_at: None, planned_end_at: None, objective: None, note: None };
    let task = |phase_key: Option<&str>, priority: &str, resources: Vec<PlannedResource>| PlanTaskInput {
        id: None, key: None, phase_key: phase_key.map(str::to_owned), title: "Việc".into(), description: None, planned_start_at: None, due_date: None,
        estimated_hours: None, priority: priority.into(), is_customer_visible: false, planned_resources: resources,
        predecessor_keys: vec![], deliverable: None, note: None, lead_id: None, collaborator_ids: vec![], quotation_item_id: None, requires_evidence: true,
    };
    let plan = |phases: Vec<PlanPhaseInput>, tasks: Vec<PlanTaskInput>| SavePlanInput { summary: None, team: None, team_base: None, phases, tasks };
    let ok = plan(vec![phase("p1")], vec![task(Some("p1"), "medium", vec![])]);
    assert!(validate_plan_draft(&ok).is_ok(), "nháp được thiếu thời gian / nguồn lực / người phụ trách");
    assert!(validate_plan_draft(&plan(vec![phase("p1")], vec![task(Some("p9"), "medium", vec![])])).is_err());
    assert!(validate_plan_draft(&plan(vec![phase("p1"), phase("p1")], vec![])).is_err());
    assert!(validate_plan_draft(&plan(vec![], vec![task(None, "urgent", vec![])])).is_err());
    // Team dự án: người được giao phải thuộc team; phối hợp không trùng người chính
    let (lead, other) = (Uuid::new_v4(), Uuid::new_v4());
    let mut assigned = task(None, "medium", vec![]);
    assigned.lead_id = Some(lead);
    let mut with_team = plan(vec![], vec![assigned.clone()]);
    with_team.team = Some(vec![TeamMemberInput { user_id: lead, project_role: Some("Kỹ thuật".into()) }]);
    assert!(validate_plan_draft(&with_team).is_ok());
    with_team.tasks[0].collaborator_ids = vec![other];
    assert!(validate_plan_draft(&with_team).is_err(), "người phối hợp ngoài team");
    with_team.tasks[0].collaborator_ids = vec![lead];
    assert!(validate_plan_draft(&with_team).is_err(), "phối hợp trùng người chính");
    // Tiền nhiệm: phải là công việc trong kế hoạch, không vòng
    let mut a = task(None, "medium", vec![]);
    a.key = Some("a".into());
    let mut b = task(None, "medium", vec![]);
    b.key = Some("b".into());
    b.predecessor_keys = vec!["a".into()];
    assert!(validate_plan_draft(&plan(vec![], vec![a.clone(), b.clone()])).is_ok());
    a.predecessor_keys = vec!["b".into()];
    assert!(validate_plan_draft(&plan(vec![], vec![a.clone(), b.clone()])).is_err(), "phụ thuộc vòng");
    b.predecessor_keys = vec!["zzz".into()];
    a.predecessor_keys = vec![];
    assert!(validate_plan_draft(&plan(vec![], vec![a, b])).is_err(), "tiền nhiệm không tồn tại");
    let zero = PlannedResource { kind: ResourceType::Equipment, name: "Loa".into(), quantity: 0, unit: "bộ".into(), note: None };
    assert!(validate_resources(&[zero]).is_err(), "số lượng phải > 0");
    let resource: PlannedResource = serde_json::from_str(r#"{"type":"vendor","name":"Hoa","quantity":3,"unit":"gói"}"#).unwrap();
    assert_eq!(resource.kind, ResourceType::Vendor);
    assert!(serde_json::from_str::<PlannedResource>(r#"{"type":"robot","name":"x","quantity":1,"unit":"c"}"#).is_err());
}
#[test]
fn legacy_phase_follows_event_window_and_plan_status_rules() {
    let start = chrono::Utc::now();
    let end = start + chrono::Duration::hours(5);
    assert_eq!(legacy_phase(Some(start - chrono::Duration::days(1)), Some(start), Some(end)), "before_event");
    assert_eq!(legacy_phase(Some(start), Some(start), Some(end)), "before_event", "hạn đúng giờ khai mạc = việc chuẩn bị");
    assert_eq!(legacy_phase(Some(start + chrono::Duration::hours(1)), Some(start), Some(end)), "during_event");
    assert_eq!(legacy_phase(Some(end + chrono::Duration::days(1)), Some(start), Some(end)), "after_event");
    assert_eq!(legacy_phase(None, Some(start), Some(end)), "before_event");
    assert!(PlanStatus::Draft.editable() && PlanStatus::RevisionRequested.editable());
    assert!(!PlanStatus::PendingApproval.editable() && !PlanStatus::Approved.editable());
    assert_eq!(PlanStatus::parse("pending_approval"), PlanStatus::PendingApproval);
}
#[test]
fn plan_review_requires_reason_for_revision_and_maps_states() {
    assert_eq!(PlanDecision::Approve.outcome(), (PlanStatus::Approved, EventStatus::Assigned), "UC-09 bước 9-10");
    assert_eq!(PlanDecision::RequestRevision.outcome(), (PlanStatus::RevisionRequested, EventStatus::New), "UC-09 7a7");
    assert!(review_note(PlanDecision::RequestRevision, None).is_err());
    assert!(review_note(PlanDecision::RequestRevision, Some("   ")).is_err(), "chỉ khoảng trắng coi như trống");
    assert_eq!(review_note(PlanDecision::RequestRevision, Some(" Bổ sung nhân sự ")).unwrap().as_deref(), Some("Bổ sung nhân sự"));
    assert_eq!(review_note(PlanDecision::Approve, None).unwrap(), None, "xác nhận không bắt buộc ý kiến");
    let decision: PlanReviewInput = serde_json::from_str(r#"{"decision":"request_revision","note":"x"}"#).unwrap();
    assert_eq!(decision.decision, PlanDecision::RequestRevision);
}
#[test]
fn report_range_defaults_to_six_months_in_vietnam_time() {
    use chrono::{NaiveDate, TimeZone, Utc};
    let today = NaiveDate::from_ymd_opt(2026, 3, 15).unwrap();
    let range = OverviewQuery { from: None, to: None }.range(today, None).unwrap();
    assert_eq!(range.from, NaiveDate::from_ymd_opt(2025, 10, 1).unwrap(), "6 tháng gần nhất, qua năm");
    assert_eq!(range.start, Utc.with_ymd_and_hms(2025, 9, 30, 17, 0, 0).unwrap(), "00:00 giờ VN");
    assert_eq!(range.end, Utc.with_ymd_and_hms(2026, 3, 15, 17, 0, 0).unwrap(), "hết ngày `to` giờ VN");
    let bad = OverviewQuery { from: Some(NaiveDate::from_ymd_opt(2026, 4, 1).unwrap()), to: Some(today) };
    assert!(bad.range(today, None).is_err());
    let counts = |a, r, e| vec![StatusCount { status: "accepted".into(), count: a }, StatusCount { status: "rejected".into(), count: r }, StatusCount { status: "expired".into(), count: e }, StatusCount { status: "sent".into(), count: 9 }];
    assert_eq!(win_rate(&counts(3, 1, 0)), 0.75, "báo giá đang chờ không tính");
    assert_eq!(win_rate(&counts(0, 0, 0)), 0.0);
}
#[test]
fn event_manager_check_fails_closed() {
    let roles = |r: &[&str]| r.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    assert!(ensure_event_manager(Some(&roles(&["event_manager"]))).is_ok());
    assert!(matches!(ensure_event_manager(Some(&roles(&["event_staff"]))), Err(EventError::Validation(m)) if m.contains("Quản lý sự kiện")));
    assert!(matches!(ensure_event_manager(Some(&[])), Err(EventError::Validation(_))), "tài khoản khóa / không tồn tại");
    assert!(matches!(ensure_event_manager(None), Err(EventError::Validation(m)) if m.contains("danh bạ")), "fail-closed khi không tra được Identity");
}
#[test]
fn activity_query_pages_are_bounded() {
    assert_eq!(ActivityQuery::default().page().unwrap(), (20, 0));
    assert_eq!(ActivityQuery { limit: Some(100), offset: Some(40), ..Default::default() }.page().unwrap(), (100, 40));
    for bad in [ActivityQuery { limit: Some(0), ..Default::default() }, ActivityQuery { limit: Some(101), ..Default::default() }, ActivityQuery { offset: Some(-1), ..Default::default() }] {
        assert!(matches!(bad.page(), Err(EventError::Validation(_))), "T-703: limit 1..100, offset >= 0");
    }
}
#[test]
fn tasks_are_assigned_only_after_plan_approval() {
    use EventStatus::*;
    for status in [Assigned, InProgress, Paused] {
        assert!(assignment_allowed(&status));
    }
    for status in [New, Planning, Completed, Cancelled] {
        assert!(!assignment_allowed(&status), "UC-10: chưa xác nhận kế hoạch / đã kết thúc thì không phân công");
    }
}
#[test]
fn tasks_are_created_outside_plan_only_while_plan_is_a_draft() {
    use EventStatus::*;
    for plan in [None, Some(PlanStatus::Draft), Some(PlanStatus::RevisionRequested)] {
        assert!(task_creation_allowed(&New, plan.as_ref()), "T-309 (5): kế hoạch đang lập thì thêm được công việc");
    }
    for plan in [Some(PlanStatus::PendingApproval), Some(PlanStatus::Approved)] {
        assert!(!task_creation_allowed(&New, plan.as_ref()), "T-309 (5): kế hoạch đã gửi / đã xác nhận");
    }
    for status in [Planning, Assigned, InProgress, Paused, Completed, Cancelled] {
        assert!(!task_creation_allowed(&status, None), "T-309 (5): sự kiện đã qua bước lập kế hoạch");
    }
}
#[test]
fn assignee_must_be_active_event_staff_and_check_fails_closed() {
    let roles = |r: &[&str]| r.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    assert!(ensure_event_staff(Some(&roles(&["event_staff"]))).is_ok());
    assert!(ensure_event_staff(Some(&roles(&["cskh", "event_staff"]))).is_ok());
    assert!(matches!(ensure_event_staff(Some(&roles(&["event_manager"]))), Err(EventError::Validation(_))), "UC-10 6a");
    assert!(matches!(ensure_event_staff(Some(&[])), Err(EventError::Validation(_))), "tài khoản khóa / không tồn tại");
    match ensure_event_staff(None) {
        Err(EventError::Validation(message)) => assert!(message.contains("danh bạ"), "fail-closed khi không tra được Identity"),
        other => panic!("phải từ chối khi không tra được danh bạ, nhận {other:?}"),
    }
}

#[test]
fn quotation_only_created_while_awaiting_quotation() {
    assert!(quotation_creation_allowed(&RequestStatus::AwaitingQuotation));
    assert!(quotation_creation_allowed(&RequestStatus::RevisionRequested));
    assert!(!quotation_creation_allowed(&RequestStatus::AssignedToManager));
    assert!(!quotation_creation_allowed(&RequestStatus::Quoted));
}

#[test]
fn activity_filter_validates_type_keyword_and_dates_in_vietnam_time() {
    use chrono::{NaiveDate, TimeZone, Utc};
    let q = |entity: Option<&str>, from: Option<NaiveDate>, to: Option<NaiveDate>| ActivityQuery { limit: None, offset: None, request_id: None, entity_type: entity.map(str::to_owned), q: Some("  gala ".into()), from, to };
    let day = |d| NaiveDate::from_ymd_opt(2026, 11, d).unwrap();
    let f = q(Some("quotation"), Some(day(1)), Some(day(2))).filter().unwrap();
    assert_eq!(f.entity_type.as_deref(), Some("quotation"));
    assert_eq!(f.q.as_deref(), Some("gala"));
    assert_eq!(f.from, Some(Utc.with_ymd_and_hms(2026, 10, 31, 17, 0, 0).unwrap()), "00:00 ngày 1 giờ VN");
    assert_eq!(f.to, Some(Utc.with_ymd_and_hms(2026, 11, 2, 17, 0, 0).unwrap()), "hết ngày 2 giờ VN");
    assert!(q(Some("users"), None, None).filter().is_err(), "loại lạ");
    assert!(q(None, Some(day(5)), Some(day(1))).filter().is_err(), "từ > đến");
    assert_eq!(ActivityQuery::default().filter().unwrap(), ActivityFilter::default());
}

#[test]
fn customer_profile_checks_id_number_birth_date_and_gender() {
    let today = chrono::NaiveDate::from_ymd_opt(2026, 11, 29).unwrap();
    let base = DossierUpdate::default;
    let mut ok = base();
    ok.customer_id_number = Some(" 0012 0300 1234 ".into());
    ok.customer_birth_date = chrono::NaiveDate::from_ymd_opt(1990, 5, 1);
    ok.customer_gender = Some("female".into());
    ok.customer_occupation = Some("  Kế toán trưởng ".into());
    assert!(validate_customer_profile(&mut ok, today).is_ok());
    assert_eq!(ok.customer_id_number.as_deref(), Some("001203001234"), "bỏ khoảng trắng, CCCD 12 số");
    assert_eq!(ok.customer_occupation.as_deref(), Some("Kế toán trưởng"));
    for bad_id in ["12345", "0012030012345", "00120300123A"] {
        let mut u = base();
        u.customer_id_number = Some(bad_id.into());
        assert!(validate_customer_profile(&mut u, today).is_err(), "{bad_id}");
    }
    let mut cmnd = base();
    cmnd.customer_id_number = Some("123456789".into());
    assert!(validate_customer_profile(&mut cmnd, today).is_ok(), "CMND 9 số");
    let mut young = base();
    young.customer_birth_date = chrono::NaiveDate::from_ymd_opt(2015, 1, 1);
    assert!(validate_customer_profile(&mut young, today).is_err(), "dưới 16 tuổi");
    let mut gender = base();
    gender.customer_gender = Some("x".into());
    assert!(validate_customer_profile(&mut gender, today).is_err());
}

#[test]
fn request_scope_checks_type_parts_and_details() {
    let mk = |scope: Option<&str>, areas: &[&str], details: &[(&str, &[&str])]| DossierUpdate {
        request_scope: scope.map(str::to_owned),
        support_areas: Some(areas.iter().map(|a| (*a).to_owned()).collect()),
        area_details: Some(details.iter().map(|(k, v)| ((*k).to_owned(), v.iter().map(|x| (*x).to_owned()).collect())).collect()),
        ..DossierUpdate::default()
    };
    let mut ok = mk(Some("partial"), &["equipment", "media", "equipment"], &[("equipment", &[" Âm thanh ", "Màn LED", "Âm thanh", ""])]);
    assert!(validate_request_scope(&mut ok, None).is_ok());
    assert_eq!(ok.support_areas.as_deref(), Some(&["equipment".to_owned(), "media".to_owned()][..]), "bỏ trùng");
    assert_eq!(ok.area_details.as_ref().unwrap()["equipment"], vec!["Âm thanh".to_owned(), "Màn LED".to_owned()], "bỏ khoảng trắng, trùng, rỗng");
    let mut full = mk(Some("full"), &["concept_plan", "onsite_ops"], &[]);
    assert!(validate_request_scope(&mut full, None).is_ok());
    assert!(validate_request_scope(&mut mk(Some("vip"), &[], &[]), None).is_err(), "loại hình lạ");
    assert!(validate_request_scope(&mut mk(Some("full"), &["media_coverage"], &[("media_coverage", &["Quay phim toàn bộ sự kiện"])]), None).is_ok(), "trọn gói có phần truyền thông và quay chụp");
    assert!(validate_request_scope(&mut mk(Some("partial"), &["venue_catering"], &[("venue_catering", &["Buffet"])]), None).is_ok(), "từng mảng có mảng địa điểm và ẩm thực");
    assert!(validate_request_scope(&mut mk(Some("full"), &["venue_catering"], &[]), None).is_err(), "mảng của từng mảng khi chọn trọn gói");
    assert!(validate_request_scope(&mut mk(Some("partial"), &["concept_plan"], &[]), None).is_err(), "phần của trọn gói khi chọn từng mảng");
    assert!(validate_request_scope(&mut mk(Some("full"), &["media"], &[]), None).is_err(), "mảng khi chọn trọn gói");
    assert!(validate_request_scope(&mut mk(None, &["media"], &[]), Some("partial")).is_ok(), "không gửi loại hình ⇒ dùng loại hình đang lưu");
    assert!(validate_request_scope(&mut mk(Some("partial"), &["media"], &[("equipment", &["Loa"])]), None).is_err(), "chi tiết của phần không chọn");
}

#[test]
fn service_groups_follow_detail_item_limits() {
    // Hồ sơ trọn gói: danh sách dịch vụ = mọi hạng mục đã tích (5 phần × tối đa 40 mục, mỗi mục ≤ 150 ký tự)
    let mut many: Vec<String> = (0..35).map(|i| format!("Hạng mục {i}")).collect();
    many.push("  Hạng mục 3 ".into()); // trùng sau khi cắt khoảng trắng, không liền kề
    many.push(" ".into());
    many.push("Đàm phán thuê địa điểm (khách sạn, trung tâm hội nghị, resort, ngoài trời) và kiểm tra sơ đồ mặt bằng".into());
    let out = normalize_service_groups(many).unwrap();
    assert_eq!(out.len(), 36);
    assert_eq!(out.iter().filter(|g| *g == "Hạng mục 3").count(), 1);

    assert!(normalize_service_groups((0..200).map(|i| format!("m{i}")).collect()).is_ok());
    assert!(normalize_service_groups((0..201).map(|i| format!("m{i}")).collect()).is_err());
    assert!(normalize_service_groups(vec!["x".repeat(150)]).is_ok());
    assert!(normalize_service_groups(vec!["x".repeat(151)]).is_err());
}

#[test]
fn simplified_flow_quote_then_manager_approval() {
    use RequestStatus::*;
    // Tư vấn riêng: CSKH chuyển hồ sơ ⇒ Quản lý lập báo giá ngay (không qua đánh giá)
    for from in [Received, Consulting, AwaitingCustomerUpdate] {
        assert!(valid_transition(&from, &AwaitingQuotation), "{from:?} → Chờ lập báo giá");
    }
    // Quản lý trả hồ sơ về CSKH hoặc từ chối khi chưa lập báo giá
    assert!(valid_transition(&AwaitingQuotation, &AwaitingCustomerUpdate));
    assert!(valid_transition(&AwaitingQuotation, &Rejected));
    // Gói: khách đồng ý gói lúc tư vấn ⇒ hồ sơ "Chờ duyệt" (Accepted) ngay
    assert!(valid_transition(&Consulting, &Accepted));
    assert!(valid_transition(&AwaitingCustomerUpdate, &Accepted));
    // Quản lý duyệt / trả về / từ chối hồ sơ chờ duyệt
    assert!(valid_transition(&Accepted, &Approved));
    assert!(valid_transition(&Accepted, &AwaitingCustomerUpdate));
    assert!(valid_transition(&Accepted, &Rejected));
    // Chỉ hồ sơ đã duyệt mới tạo sự kiện
    assert!(valid_transition(&Approved, &EventCreated));
    assert!(!valid_transition(&Accepted, &EventCreated));
    assert!(!valid_transition(&New, &Accepted));
    assert!(!valid_transition(&Received, &Accepted));
    assert_eq!(Approved.as_str(), "approved");
}

#[test]
fn checklist_content_is_trimmed_and_bounded() {
    assert_eq!(clean_checklist_content("  Gọi xác nhận MC  ").unwrap(), "Gọi xác nhận MC");
    assert!(clean_checklist_content("   ").is_err());
    assert!(clean_checklist_content(&"x".repeat(300)).is_ok());
    assert!(clean_checklist_content(&"x".repeat(301)).is_err());
    assert_eq!(CHECKLIST_MAX_ITEMS, 50);
}
