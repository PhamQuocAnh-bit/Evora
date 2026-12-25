//! EV-S11: cảnh báo trùng lịch nhân sự khi phân công. Chỉ cảnh báo, không chặn – một người vẫn có thể làm
//! hai việc ngắn trong cùng ngày; quản lý sự kiện tự quyết. Luật thuần, không I/O.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::EventError;

/// Tối đa dòng hỏi trong một lần (bằng giới hạn công việc của một kế hoạch)
pub const MAX_SCHEDULE_PROBES: usize = 300;
/// Tối đa việc trùng trả về cho mỗi dòng hỏi
pub const MAX_CONFLICTS_PER_PROBE: usize = 5;

/// Một dòng cần kiểm: người `user_id` làm việc trong khoảng [start, end]. `key` do client đặt để ghép kết quả.
#[derive(Debug, Clone, Deserialize)]
pub struct ScheduleProbe {
    pub key: String,
    pub user_id: Uuid,
    pub start: Option<DateTime<Utc>>,
    pub end: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ScheduleCheck {
    /// Sự kiện đang lập kế hoạch – việc của chính sự kiện này không tính là trùng
    pub event_id: Uuid,
    pub items: Vec<ScheduleProbe>,
}

/// Việc chưa xong của một người ở sự kiện khác còn hoạt động
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BusyTask {
    pub user_id: Uuid,
    pub task_id: Uuid,
    pub task_title: String,
    pub event_id: Uuid,
    pub event_code: String,
    pub event_name: String,
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ScheduleConflicts {
    pub key: String,
    pub user_id: Uuid,
    /// Tổng số việc trùng (danh sách `conflicts` cắt ở MAX_CONFLICTS_PER_PROBE)
    pub total: usize,
    pub conflicts: Vec<BusyTask>,
}

/// Khoảng thời gian của một việc: bắt đầu dự kiến → hạn. Thiếu bắt đầu thì coi như việc diễn ra tại hạn.
/// Không có hạn, hoặc hạn trước bắt đầu, thì không xác định được khoảng ⇒ không kiểm.
pub fn task_window(start: Option<DateTime<Utc>>, due: Option<DateTime<Utc>>) -> Option<(DateTime<Utc>, DateTime<Utc>)> {
    let end = due?;
    let start = start.unwrap_or(end);
    (start <= end).then_some((start, end))
}

/// Hai khoảng đóng có điểm chung
pub fn windows_overlap(a: (DateTime<Utc>, DateTime<Utc>), b: (DateTime<Utc>, DateTime<Utc>)) -> bool {
    a.0 <= b.1 && b.0 <= a.1
}

pub fn validate_schedule_check(check: &ScheduleCheck) -> Result<(), EventError> {
    if check.items.len() > MAX_SCHEDULE_PROBES {
        return Err(EventError::Validation(format!("Chỉ kiểm tối đa {MAX_SCHEDULE_PROBES} dòng mỗi lần")));
    }
    if check.items.iter().any(|item| item.key.chars().count() > 100) {
        return Err(EventError::Validation("Mã dòng kiểm trùng lịch quá dài".into()));
    }
    Ok(())
}

/// Khoảng bao mọi dòng hỏi – dùng để lọc sơ bộ khi truy vấn. None nếu không dòng nào có khoảng.
pub fn probes_span(items: &[ScheduleProbe]) -> Option<(DateTime<Utc>, DateTime<Utc>)> {
    items.iter().filter_map(|i| task_window(i.start, i.end)).reduce(|a, b| (a.0.min(b.0), a.1.max(b.1)))
}

/// Ghép từng dòng hỏi với việc bận của cùng người có khoảng chồng lên. Chỉ trả dòng có trùng; việc sớm nhất trước.
pub fn find_schedule_conflicts(items: &[ScheduleProbe], busy: &[BusyTask], event_id: Uuid) -> Vec<ScheduleConflicts> {
    items
        .iter()
        .filter_map(|item| {
            let window = task_window(item.start, item.end)?;
            let mut hits: Vec<&BusyTask> = busy
                .iter()
                .filter(|b| b.user_id == item.user_id && b.event_id != event_id && windows_overlap(window, (b.start, b.end)))
                .collect();
            if hits.is_empty() {
                return None;
            }
            hits.sort_by_key(|b| (b.start, b.task_id));
            Some(ScheduleConflicts {
                key: item.key.clone(),
                user_id: item.user_id,
                total: hits.len(),
                conflicts: hits.into_iter().take(MAX_CONFLICTS_PER_PROBE).cloned().collect(),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn at(day: u32, hour: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2027, 1, day, hour, 0, 0).unwrap()
    }
    fn busy(user: Uuid, event: Uuid, start: DateTime<Utc>, end: DateTime<Utc>) -> BusyTask {
        BusyTask { user_id: user, task_id: Uuid::new_v4(), task_title: "Dựng sân khấu".into(), event_id: event, event_code: "EV-1".into(), event_name: "Hội nghị".into(), start, end }
    }
    fn probe(user: Uuid, start: Option<DateTime<Utc>>, end: Option<DateTime<Utc>>) -> ScheduleProbe {
        ScheduleProbe { key: "t1".into(), user_id: user, start, end }
    }

    #[test]
    fn window_needs_a_due_date_and_falls_back_to_it() {
        assert_eq!(task_window(Some(at(1, 8)), None), None);
        assert_eq!(task_window(None, Some(at(3, 17))), Some((at(3, 17), at(3, 17))));
        assert_eq!(task_window(Some(at(5, 8)), Some(at(3, 17))), None, "hạn trước bắt đầu ⇒ không kiểm");
    }

    #[test]
    fn overlap_is_closed_on_both_ends() {
        assert!(windows_overlap((at(1, 8), at(1, 12)), (at(1, 12), at(1, 17))), "chạm mốc vẫn tính là trùng");
        assert!(windows_overlap((at(1, 8), at(5, 17)), (at(2, 8), at(2, 9))));
        assert!(!windows_overlap((at(1, 8), at(1, 11)), (at(1, 12), at(1, 17))));
    }

    #[test]
    fn conflicts_only_count_the_same_person_in_other_events() {
        let (me, other_person) = (Uuid::new_v4(), Uuid::new_v4());
        let (this_event, other_event) = (Uuid::new_v4(), Uuid::new_v4());
        let list = vec![
            busy(me, other_event, at(2, 8), at(2, 17)),
            busy(me, this_event, at(2, 8), at(2, 17)),
            busy(other_person, other_event, at(2, 8), at(2, 17)),
            busy(me, other_event, at(9, 8), at(9, 17)),
        ];
        let found = find_schedule_conflicts(&[probe(me, Some(at(1, 8)), Some(at(3, 17)))], &list, this_event);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].total, 1);
        assert_eq!(found[0].conflicts[0].event_id, other_event);
        assert_eq!(found[0].conflicts[0].start, at(2, 8));
    }

    #[test]
    fn no_conflict_rows_are_left_out_and_lists_are_capped() {
        let (me, this_event, other_event) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let list: Vec<_> = (1..=7).map(|d| busy(me, other_event, at(d, 8), at(d, 17))).collect();
        let found = find_schedule_conflicts(&[probe(me, Some(at(1, 0)), Some(at(10, 0))), probe(me, None, None)], &list, this_event);
        assert_eq!(found.len(), 1, "dòng không có khoảng thời gian thì bỏ qua");
        assert_eq!(found[0].total, 7);
        assert_eq!(found[0].conflicts.len(), MAX_CONFLICTS_PER_PROBE);
        assert_eq!(found[0].conflicts[0].start, at(1, 8), "việc sớm nhất trước");
    }

    #[test]
    fn span_covers_every_probe_and_limits_are_checked() {
        let me = Uuid::new_v4();
        let items = vec![probe(me, Some(at(4, 8)), Some(at(5, 17))), probe(me, None, Some(at(9, 17))), probe(me, None, None)];
        assert_eq!(probes_span(&items), Some((at(4, 8), at(9, 17))));
        assert_eq!(probes_span(&[probe(me, None, None)]), None);
        let many = ScheduleCheck { event_id: Uuid::new_v4(), items: vec![probe(me, None, None); MAX_SCHEDULE_PROBES + 1] };
        assert!(matches!(validate_schedule_check(&many), Err(EventError::Validation(_))));
        let ok = ScheduleCheck { event_id: Uuid::new_v4(), items };
        assert!(validate_schedule_check(&ok).is_ok());
    }
}
