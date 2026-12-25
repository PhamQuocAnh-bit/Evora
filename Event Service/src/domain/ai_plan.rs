//! EV-S12: AI gợi ý thêm công việc cho kế hoạch. AI chỉ đề xuất; luật ở đây chọn dữ liệu gửi đi
//! (không gửi thông tin khách, giá tiền), lọc và chuẩn hóa ý tưởng, đặt ngày theo ngày tổ chức.
//! Kết quả vẫn là bản gợi ý: QLSK chỉnh rồi lưu, và bước lưu kế hoạch kiểm lại như dữ liệu nhập tay.
//! Luật thuần, không I/O.

use std::collections::HashSet;

use chrono::{DateTime, Duration, Utc};
use serde::Serialize;
use uuid::Uuid;

use super::{EventError, EventPlanSuggestion, QuotationItem, SuggestedPhase, SuggestedTask};

/// Tối đa việc AI được thêm trong một lần gợi ý
pub const MAX_AI_TASKS: usize = 60;
/// Giới hạn chung của một kế hoạch (bằng validate_plan)
const MAX_PLAN_TASKS: usize = 300;
const MAX_PLAN_PHASES: usize = 30;
/// Độ lệch so với ngày tổ chức: sớm nhất 60 ngày trước, muộn nhất 7 ngày sau khi kết thúc
pub const AI_OFFSET_MIN: i32 = -60;
pub const AI_OFFSET_MAX: i32 = 7;
const OTHER_CATEGORY: &str = "Hạng mục khác";

/// Một dòng báo giá gửi cho AI: chỉ tên, mục, đơn vị, số lượng – không có giá, ghi chú hay thông tin khách
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct AiPlanLine {
    pub item_id: Uuid,
    pub category: String,
    pub name: String,
    pub unit: Option<String>,
    pub quantity: i32,
    pub days: i32,
    /// Việc đã có trong gợi ý theo luật cho dòng này – AI chỉ bổ sung việc còn thiếu
    pub existing_tasks: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct AiPlanContext {
    pub event_type: String,
    pub guest_count: Option<i32>,
    /// Số ngày diễn ra (tối thiểu 1)
    pub event_days: i64,
    pub lines: Vec<AiPlanLine>,
    /// Việc chung không gắn dòng báo giá đã có
    pub general_tasks: Vec<String>,
}

/// Một ý tưởng công việc AI trả về (đã đọc từ JSON, chưa kiểm)
#[derive(Debug, Clone, PartialEq)]
pub struct AiTaskIdea {
    pub item_id: Option<Uuid>,
    pub title: String,
    pub description: Option<String>,
    /// Số ngày so với ngày bắt đầu (âm = chuẩn bị trước); dương tính từ ngày kết thúc
    pub offset_days: i32,
    pub estimated_hours: Option<i32>,
    pub priority: String,
}

/// Kết quả gộp: kế hoạch đã thêm việc của AI và số việc được nhận
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct AiPlanSuggestion {
    #[serde(flatten)]
    pub plan: EventPlanSuggestion,
    pub ai_added: usize,
    pub ai_rejected: usize,
}

fn category_of(item: &QuotationItem) -> String {
    item.category.as_deref().map(str::trim).filter(|c| !c.is_empty()).unwrap_or(OTHER_CATEGORY).to_owned()
}

fn norm(title: &str) -> String {
    title.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

/// Dữ liệu gửi cho AI. Sự kiện chưa có ngày hoặc báo giá rỗng thì không gợi ý được.
pub fn ai_plan_context(
    event_type: &str,
    guest_count: Option<i32>,
    start: Option<DateTime<Utc>>,
    end: Option<DateTime<Utc>>,
    items: &[QuotationItem],
    plan: &EventPlanSuggestion,
) -> Result<AiPlanContext, EventError> {
    let start = start.ok_or_else(|| EventError::Validation("Sự kiện chưa có ngày tổ chức nên chưa gợi ý được kế hoạch".into()))?;
    if items.is_empty() {
        return Err(EventError::Validation("Báo giá chưa có hạng mục nên chưa gợi ý được kế hoạch".into()));
    }
    let event_days = end.map(|end| (end.date_naive() - start.date_naive()).num_days() + 1).unwrap_or(1).max(1);
    let lines = items
        .iter()
        .map(|item| AiPlanLine {
            item_id: item.id,
            category: category_of(item),
            name: item.item_name.trim().to_owned(),
            unit: item.unit.clone(),
            quantity: item.quantity,
            days: item.days,
            existing_tasks: plan.tasks.iter().filter(|t| t.quotation_item_id == Some(item.id)).map(|t| t.title.clone()).collect(),
        })
        .collect();
    let general_tasks = plan.tasks.iter().filter(|t| t.quotation_item_id.is_none()).map(|t| t.title.clone()).collect();
    Ok(AiPlanContext { event_type: event_type.trim().to_owned(), guest_count, event_days, lines, general_tasks })
}

fn phase_for_offset(offset: i32) -> &'static str {
    match offset {
        o if o < 0 => "Chuẩn bị",
        0 => "Tổ chức sự kiện",
        _ => "Kết thúc & nghiệm thu",
    }
}

/// Giai đoạn theo tên; chưa có thì thêm (nếu còn chỗ). Mở rộng khoảng ngày của giai đoạn cho vừa việc mới.
fn phase_index(phases: &mut Vec<SuggestedPhase>, name: &str, begin: DateTime<Utc>, due: DateTime<Utc>) -> Option<usize> {
    if let Some(i) = phases.iter().position(|p| p.name == name) {
        let phase = &mut phases[i];
        phase.planned_start_at = phase.planned_start_at.min(begin);
        phase.planned_end_at = phase.planned_end_at.max(due);
        return Some(i);
    }
    if phases.len() >= MAX_PLAN_PHASES {
        return None;
    }
    phases.push(SuggestedPhase { name: name.to_owned(), planned_start_at: begin, planned_end_at: due, objective: None });
    Some(phases.len() - 1)
}

/// Gộp ý tưởng của AI vào gợi ý theo luật. Bỏ ý tưởng: tên quá ngắn, trùng việc đã có, độ lệch ngoài khoảng,
/// hoặc vượt giới hạn. Dòng báo giá lạ thì coi như việc chung. Ngày không sớm hơn `now`.
pub fn merge_ai_tasks(
    mut plan: EventPlanSuggestion,
    ideas: Vec<AiTaskIdea>,
    items: &[QuotationItem],
    start: DateTime<Utc>,
    end: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> AiPlanSuggestion {
    let mut seen: HashSet<String> = plan.tasks.iter().map(|t| norm(&t.title)).collect();
    let (mut added, mut rejected) = (0, 0);
    for idea in ideas {
        let title: String = idea.title.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(200).collect();
        let full = added >= MAX_AI_TASKS || plan.tasks.len() >= MAX_PLAN_TASKS;
        if full || title.chars().count() < 3 || !(AI_OFFSET_MIN..=AI_OFFSET_MAX).contains(&idea.offset_days) || !seen.insert(norm(&title)) {
            rejected += 1;
            continue;
        }
        let item = idea.item_id.and_then(|id| items.iter().find(|i| i.id == id));
        let hours = idea.estimated_hours.filter(|h| (1..=200).contains(h));
        let span = Duration::hours(i64::from(hours.unwrap_or(8)));
        // Âm: xong trước giờ bắt đầu N ngày · 0: làm trong sự kiện, tính từ giờ bắt đầu · dương: N ngày sau khi kết thúc
        let (begin, due) = match idea.offset_days {
            0 => (start, start + span),
            o if o > 0 => {
                let due = end.unwrap_or(start) + Duration::days(i64::from(o));
                (due - span, due)
            }
            o => {
                let due = start + Duration::days(i64::from(o));
                (due - span, due)
            }
        };
        let begin = begin.max(now);
        let due = due.max(begin + Duration::hours(1));
        let phase_name = item.map(category_of).unwrap_or_else(|| phase_for_offset(idea.offset_days).to_owned());
        let Some(phase_index) = phase_index(&mut plan.phases, &phase_name, begin, due) else {
            rejected += 1;
            continue;
        };
        let priority = match idea.priority.trim().to_lowercase().as_str() {
            p @ ("low" | "medium" | "high") => p.to_owned(),
            _ => "medium".to_owned(),
        };
        let description = idea.description.map(|d| d.trim().chars().take(1000).collect::<String>()).filter(|d| !d.is_empty());
        plan.tasks.push(SuggestedTask {
            title,
            description,
            phase_index,
            planned_start_at: begin,
            due_date: due,
            priority,
            planned_resources: Vec::new(),
            deliverable: None,
            source: "ai".into(),
            quotation_item_id: item.map(|i| i.id),
            estimated_hours: hours,
        });
        added += 1;
    }
    AiPlanSuggestion { plan, ai_added: added, ai_rejected: rejected }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn at(day: u32, hour: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2027, 3, day, hour, 0, 0).unwrap()
    }
    fn item(name: &str, category: Option<&str>) -> QuotationItem {
        QuotationItem {
            id: Uuid::new_v4(),
            quotation_id: Uuid::new_v4(),
            item_name: name.into(),
            description: Some("Ghi chú riêng của khách".into()),
            quantity: 2,
            unit_price: 5_000_000,
            total_price: 10_000_000,
            note: Some("SĐT anh Nam 09xx".into()),
            unit: Some("bộ".into()),
            category: category.map(str::to_owned),
            days: 1,
            unit_cost: Some(3_000_000),
            details: Vec::new(),
        }
    }
    fn plan_with(task: &str, item: Option<Uuid>) -> EventPlanSuggestion {
        EventPlanSuggestion {
            template_code: None,
            template_name: None,
            phases: vec![SuggestedPhase { name: "Âm thanh".into(), planned_start_at: at(10, 8), planned_end_at: at(19, 17), objective: None }],
            tasks: vec![SuggestedTask {
                title: task.into(),
                description: None,
                phase_index: 0,
                planned_start_at: at(10, 8),
                due_date: at(19, 17),
                priority: "medium".into(),
                planned_resources: Vec::new(),
                deliverable: None,
                source: "quotation".into(),
                quotation_item_id: item,
                estimated_hours: None,
            }],
            milestones: Vec::new(),
        }
    }
    fn idea(item: Option<Uuid>, title: &str, offset: i32) -> AiTaskIdea {
        AiTaskIdea { item_id: item, title: title.into(), description: None, offset_days: offset, estimated_hours: Some(4), priority: "high".into() }
    }

    #[test]
    fn context_sends_no_prices_notes_or_customer_text() {
        let sound = item("Loa line array", Some("Âm thanh"));
        let plan = plan_with("Thuê loa", Some(sound.id));
        let ctx = ai_plan_context("Hội nghị", Some(300), Some(at(20, 8)), Some(at(21, 17)), std::slice::from_ref(&sound), &plan).unwrap();
        let json = serde_json::to_string(&ctx).unwrap();
        for secret in ["5000000", "3000000", "Ghi chú riêng", "SĐT"] {
            assert!(!json.contains(secret), "không được gửi {secret}");
        }
        assert_eq!(ctx.event_days, 2);
        assert_eq!(ctx.lines[0].existing_tasks, ["Thuê loa"]);
    }

    #[test]
    fn context_needs_a_date_and_quotation_lines() {
        let plan = plan_with("x", None);
        assert!(matches!(ai_plan_context("Tiệc", None, None, None, &[item("A", None)], &plan), Err(EventError::Validation(_))));
        assert!(matches!(ai_plan_context("Tiệc", None, Some(at(20, 8)), None, &[], &plan), Err(EventError::Validation(_))));
    }

    #[test]
    fn ideas_are_placed_by_item_category_or_offset_and_dated_from_the_event() {
        let sound = item("Loa line array", Some("Âm thanh"));
        let plan = plan_with("Thuê loa", Some(sound.id));
        let ideas = vec![
            idea(Some(sound.id), "Kiểm tra âm thanh tại hội trường", -1),
            idea(None, "Thu hồi thiết bị, bàn giao mặt bằng", 1),
            idea(Some(Uuid::new_v4()), "Việc của dòng không tồn tại", 0),
        ];
        let out = merge_ai_tasks(plan, ideas, std::slice::from_ref(&sound), at(20, 8), Some(at(21, 17)), at(1, 0));
        assert_eq!(out.ai_added, 3);
        let check = &out.plan.tasks[1];
        assert_eq!((check.phase_index, check.source.as_str(), check.quotation_item_id), (0, "ai", Some(sound.id)));
        assert_eq!(check.due_date, at(19, 8));
        assert_eq!(check.planned_start_at, at(19, 4));
        let after = &out.plan.tasks[2];
        assert_eq!(out.plan.phases[after.phase_index].name, "Kết thúc & nghiệm thu");
        assert_eq!(after.due_date, at(22, 17), "việc sau sự kiện tính từ ngày kết thúc");
        let unknown = &out.plan.tasks[3];
        assert_eq!((unknown.quotation_item_id, out.plan.phases[unknown.phase_index].name.as_str()), (None, "Tổ chức sự kiện"));
        assert_eq!((unknown.planned_start_at, unknown.due_date), (at(20, 8), at(20, 12)), "việc trong ngày bắt đầu từ giờ khai mạc, không trước đó");
    }

    #[test]
    fn duplicates_short_titles_and_far_offsets_are_rejected() {
        let plan = plan_with("Thuê loa", None);
        let ideas = vec![idea(None, "  thuê   LOA ", -3), idea(None, "ab", -3), idea(None, "Đặt cọc sớm", -90), idea(None, "Chốt kịch bản", -5), idea(None, "chốt kịch bản", -4)];
        let out = merge_ai_tasks(plan, ideas, &[], at(20, 8), None, at(1, 0));
        assert_eq!((out.ai_added, out.ai_rejected), (1, 4));
        assert_eq!(out.plan.tasks.len(), 2);
    }

    #[test]
    fn dates_never_start_in_the_past_and_priority_is_normalised() {
        let plan = plan_with("Thuê loa", None);
        let mut late = idea(None, "Gửi thư mời", -10);
        late.priority = "urgent".into();
        let out = merge_ai_tasks(plan, vec![late], &[], at(20, 8), None, at(18, 9));
        let task = &out.plan.tasks[1];
        assert_eq!(task.planned_start_at, at(18, 9));
        assert!(task.due_date > task.planned_start_at);
        assert_eq!(task.priority, "medium");
    }

    #[test]
    fn ai_additions_are_capped() {
        let plan = plan_with("Thuê loa", None);
        let ideas: Vec<_> = (0..MAX_AI_TASKS + 5).map(|i| idea(None, &format!("Việc bổ sung số {i}"), -2)).collect();
        let out = merge_ai_tasks(plan, ideas, &[], at(20, 8), None, at(1, 0));
        assert_eq!(out.ai_added, MAX_AI_TASKS);
        assert_eq!(out.ai_rejected, 5);
    }
}
