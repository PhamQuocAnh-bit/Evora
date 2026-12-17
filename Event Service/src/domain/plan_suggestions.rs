//! Bước 6 ("Làm rõ phân công công việc"): tải Mẫu kế hoạch theo loại hình sự kiện và gợi ý công việc
//! từ các hạng mục dịch vụ của báo giá đã được khách xác nhận. Chỉ là gợi ý – QLSK chọn, sửa rồi mới lưu nháp.

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};

use super::work_breakdown::{work_steps, Schedule, WorkStep};
use super::{EventTemplate, PlannedResource, QuotationItem, ResourceType};

/// Giai đoạn mặc định của mẫu kế hoạch, tính theo ngày tổ chức (âm = trước sự kiện)
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct TemplatePhase {
    pub name: String,
    pub start_offset_days: i32,
    pub end_offset_days: i32,
    #[serde(default)]
    pub objective: Option<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct SuggestedPhase {
    pub name: String,
    pub planned_start_at: DateTime<Utc>,
    pub planned_end_at: DateTime<Utc>,
    pub objective: Option<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct SuggestedTask {
    pub title: String,
    pub description: Option<String>,
    /// Vị trí giai đoạn trong `phases`
    pub phase_index: usize,
    pub planned_start_at: DateTime<Utc>,
    pub due_date: DateTime<Utc>,
    pub priority: String,
    pub planned_resources: Vec<PlannedResource>,
    pub deliverable: Option<String>,
    /// "quotation" = từ nhóm hạng mục báo giá, "template" = từ giai đoạn của mẫu
    pub source: String,
    /// Hạng mục báo giá mà công việc này phục vụ (một hạng mục có thể có nhiều công việc)
    pub quotation_item_id: Option<uuid::Uuid>,
    /// Thời lượng ước tính (giờ)
    pub estimated_hours: Option<i32>,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct SuggestedMilestone {
    pub title: String,
    pub due_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct EventPlanSuggestion {
    pub template_code: Option<String>,
    pub template_name: Option<String>,
    pub phases: Vec<SuggestedPhase>,
    pub tasks: Vec<SuggestedTask>,
    pub milestones: Vec<SuggestedMilestone>,
}

/// Mẫu chưa cấu hình giai đoạn (hoặc không tìm được mẫu): Chuẩn bị → Tổ chức → Kết thúc
fn default_phases(prep_days: i32) -> Vec<TemplatePhase> {
    vec![
        TemplatePhase { name: "Chuẩn bị".into(), start_offset_days: -prep_days.max(2), end_offset_days: -1, objective: Some("Chốt nhà cung cấp, nội dung, hậu cần".into()) },
        TemplatePhase { name: "Tổ chức sự kiện".into(), start_offset_days: 0, end_offset_days: 0, objective: Some("Điều phối chương trình tại sự kiện".into()) },
        TemplatePhase { name: "Kết thúc & nghiệm thu".into(), start_offset_days: 1, end_offset_days: 3, objective: Some("Thu hồi thiết bị, nghiệm thu, quyết toán".into()) },
    ]
}

fn resource_kind(detail_kind: &str) -> ResourceType {
    match detail_kind {
        "staff" => ResourceType::Personnel,
        "equipment" => ResourceType::Equipment,
        _ => ResourceType::Other,
    }
}

/// Dựng gợi ý kế hoạch. `start`/`end` là thời gian sự kiện (thiếu thì lấy 30 ngày sau `now`, kéo dài 8 giờ).
/// Giai đoạn trước sự kiện không bắt đầu trong quá khứ (dồn về `now`).
pub fn suggest_event_plan(template: Option<&EventTemplate>, items: &[QuotationItem], start: Option<DateTime<Utc>>, end: Option<DateTime<Utc>>, now: DateTime<Utc>) -> EventPlanSuggestion {
    let anchor = start.unwrap_or(now + Duration::days(30));
    let event_end = end.filter(|e| *e >= anchor).unwrap_or(anchor + Duration::hours(8));
    let template_phases = template.map(|t| t.plan_phases.clone()).filter(|p| !p.is_empty()).unwrap_or_else(|| default_phases(template.map_or(14, |t| t.min_prep_days)));

    let phases: Vec<SuggestedPhase> = template_phases
        .iter()
        .map(|p| {
            let (from, to) = (p.start_offset_days.min(p.end_offset_days), p.start_offset_days.max(p.end_offset_days));
            let mut planned_start = if from == 0 { anchor } else { anchor + Duration::days(from as i64) };
            let mut planned_end = match to {
                0 => event_end,
                // Giai đoạn trước sự kiện kết thúc trước giờ tổ chức; giai đoạn sau kéo hết ngày cuối
                t if t < 0 => (anchor + Duration::days(t as i64 + 1)).min(anchor),
                t => event_end + Duration::days(t as i64),
            };
            if to < 0 {
                planned_start = planned_start.max(now).min(planned_end);
            }
            if planned_end < planned_start {
                planned_end = planned_start;
            }
            SuggestedPhase { name: p.name.clone(), planned_start_at: planned_start, planned_end_at: planned_end, objective: p.objective.clone() }
        })
        .collect();

    // Nhóm hạng mục báo giá theo thứ tự xuất hiện → mỗi nhóm một công việc ở giai đoạn đầu tiên
    let mut groups: Vec<(String, Vec<&QuotationItem>)> = Vec::new();
    for item in items {
        let name = item.category.as_deref().map(str::trim).filter(|c| !c.is_empty()).unwrap_or("Hạng mục khác").to_owned();
        match groups.iter_mut().find(|(g, _)| *g == name) {
            Some((_, list)) => list.push(item),
            None => groups.push((name, vec![item])),
        }
    }
    let grand: i64 = items.iter().map(|i| i.total_price).sum();
    let mut tasks = Vec::new();
    if let Some(first) = phases.first() {
        for (group, list) in &groups {
            let amount: i64 = list.iter().map(|i| i.total_price).sum();
            let description = list
                .iter()
                .map(|i| format!("• {} – {} {}{}", i.item_name, i.quantity, i.unit.as_deref().unwrap_or("gói"), if i.days > 1 { format!(" × {} ngày", i.days) } else { String::new() }))
                .collect::<Vec<_>>()
                .join("\n");
            let mut resources: Vec<PlannedResource> = list
                .iter()
                .flat_map(|i| {
                    if i.details.is_empty() {
                        vec![PlannedResource { kind: ResourceType::Vendor, name: i.item_name.chars().take(150).collect(), quantity: i.quantity.max(1), unit: i.unit.clone().unwrap_or_else(|| "gói".into()).chars().take(30).collect(), note: None }]
                    } else {
                        i.details
                            .iter()
                            .map(|d| PlannedResource {
                                kind: resource_kind(&d.kind),
                                name: d.name.chars().take(150).collect(),
                                quantity: d.quantity.unwrap_or(1).max(1),
                                unit: d.unit.clone().filter(|u| !u.trim().is_empty()).unwrap_or_else(|| "gói".into()).chars().take(30).collect(),
                                note: None,
                            })
                            .collect()
                    }
                })
                .collect();
            resources.truncate(50);
            tasks.push(SuggestedTask {
                title: format!("Triển khai hạng mục: {group}").chars().take(200).collect(),
                description: Some(description),
                phase_index: 0,
                planned_start_at: first.planned_start_at,
                due_date: first.planned_end_at,
                // Nhóm chiếm ≥ 30% giá trị báo giá thì ưu tiên cao
                priority: if grand > 0 && amount * 10 >= grand * 3 { "high" } else { "medium" }.into(),
                planned_resources: resources,
                deliverable: Some(format!("Hoàn tất {} hạng mục \"{group}\" theo báo giá đã xác nhận", list.len())),
                source: "quotation".into(),
                quotation_item_id: None,
                estimated_hours: None,
            });
        }
    }
    // Các giai đoạn còn lại: một công việc điều phối theo mục tiêu của giai đoạn
    for (index, phase) in phases.iter().enumerate().skip(1) {
        tasks.push(SuggestedTask {
            title: phase.name.clone(),
            description: phase.objective.clone(),
            phase_index: index,
            planned_start_at: phase.planned_start_at,
            due_date: phase.planned_end_at,
            priority: if template_phases[index].end_offset_days == 0 { "high" } else { "medium" }.into(),
            planned_resources: vec![PlannedResource { kind: ResourceType::Personnel, name: "Nhân sự điều phối".into(), quantity: 1, unit: "người".into(), note: None }],
            deliverable: phase.objective.as_ref().map(|o| format!("Hoàn thành: {o}")),
            source: "template".into(),
            quotation_item_id: None,
            estimated_hours: None,
        });
    }

    let milestones = template
        .map(|t| t.milestones.iter().map(|m| SuggestedMilestone { title: m.title.clone(), due_at: anchor + Duration::days(m.offset_days as i64) }).filter(|m| m.due_at >= now).collect())
        .unwrap_or_default();

    EventPlanSuggestion { template_code: template.map(|t| t.code.clone()), template_name: template.map(|t| t.name.clone()), phases, tasks, milestones }
}

/// Tên các phần của mục 3 "Loại hình yêu cầu" (khớp Front-end supportScope.ts)
pub fn support_part_label(key: &str) -> &str {
    match key {
        "concept_plan" => "Lên ý tưởng và kế hoạch",
        "sourcing_booking" => "Tìm kiếm và đặt chỗ",
        "production" => "Sản xuất và thi công",
        "staffing" => "Cung cấp nhân sự",
        "media_coverage" => "Truyền thông và quay chụp",
        "onsite_ops" => "Vận hành hiện trường",
        "design_build" => "Mảng thiết kế và thi công",
        "equipment" => "Mảng thiết bị sự kiện",
        "personnel" => "Mảng nhân sự",
        "concept_script" => "Mảng ý tưởng và kịch bản",
        "venue_catering" => "Mảng địa điểm và ẩm thực",
        "media" => "Mảng truyền thông và quay chụp",
        other => other,
    }
}

/// Nhân sự công ty làm các bước không dùng nhà cung cấp (QLSK chọn người cụ thể ở "Người phụ trách")
pub(super) fn staff_resource() -> PlannedResource {
    PlannedResource { kind: ResourceType::Personnel, name: "Nhân sự phụ trách".into(), quantity: 1, unit: "người".into(), note: None }
}

/// Một thứ công ty cung cấp (dòng báo giá hoặc hạng mục trong hồ sơ)
struct SuppliedItem<'a> {
    section: &'a str,
    name: &'a str,
    description: String,
    resources: Vec<PlannedResource>,
    /// Chiếm phần lớn giá trị báo giá ⇒ mọi việc của nó ưu tiên cao
    major: bool,
    quotation_item_id: Option<uuid::Uuid>,
}

/// Mỗi mục = 1 giai đoạn (theo thứ tự xuất hiện), mỗi hạng mục = các công việc phải làm để cung cấp được nó (`work_rules.txt`)
fn plan_from_items(items: &[SuppliedItem], source: &str, template_name: &str, start: Option<DateTime<Utc>>, end: Option<DateTime<Utc>>, now: DateTime<Utc>) -> EventPlanSuggestion {
    let needed = items.iter().flat_map(|i| work_steps(i.name, i.section)).map(|s| -s.from).max().unwrap_or(0);
    let schedule = Schedule::new(start, end, now, needed);
    let mut names: Vec<&str> = Vec::new();
    let mut tasks: Vec<SuggestedTask> = Vec::new();
    for item in items {
        let phase_index = names.iter().position(|n| *n == item.section).unwrap_or_else(|| {
            names.push(item.section);
            names.len() - 1
        });
        for step in work_steps(item.name, item.section) {
            let mut title = step.title(item.name);
            // Hai hạng mục cùng loại sinh ra việc trùng tên: ghi rõ của hạng mục nào
            if tasks.iter().any(|t| t.title == title) {
                title = format!("{title} – {}", item.name).chars().take(200).collect();
            }
            let (planned_start_at, due_date) = schedule.window(step.from, step.to);
            tasks.push(SuggestedTask {
                title,
                description: Some(item.description.clone()),
                phase_index,
                planned_start_at,
                due_date,
                priority: if item.major { "high".into() } else { step.priority.clone() },
                planned_resources: step_resources(step, &item.resources),
                deliverable: step.deliverable(item.name),
                source: source.into(),
                quotation_item_id: item.quotation_item_id,
                estimated_hours: Some(step.hours),
            });
        }
    }
    // Giai đoạn bao trọn các việc của nó
    let phases = names
        .iter()
        .enumerate()
        .map(|(index, name)| {
            let own = || tasks.iter().filter(move |t| t.phase_index == index);
            SuggestedPhase {
                name: (*name).to_owned(),
                planned_start_at: own().map(|t| t.planned_start_at).min().unwrap_or(now),
                planned_end_at: own().map(|t| t.due_date).max().unwrap_or(now),
                objective: Some(format!("Cung cấp đủ các hạng mục \"{name}\" đã thống nhất với khách")),
            }
        })
        .collect();
    EventPlanSuggestion { template_code: None, template_name: Some(template_name.into()), phases, tasks, milestones: Vec::new() }
}

fn step_resources(step: &WorkStep, supplied: &[PlannedResource]) -> Vec<PlannedResource> {
    if step.supplied && !supplied.is_empty() { supplied.to_vec() } else { vec![staff_resource()] }
}

/// Giai đoạn của các việc công ty luôn phải làm khi nhận trọn gói (không thành dòng báo giá)
const MANAGEMENT_PHASE: &str = "Điều phối chung";

/// Trọn gói: thêm vào cuối kế hoạch các việc điều phối chung, không thuộc riêng hạng mục nào.
/// Báo giá đã có dòng tương ứng (hồ sơ lập theo danh mục cũ) thì không thêm trùng.
pub fn add_management_tasks(mut plan: EventPlanSuggestion, start: Option<DateTime<Utc>>, end: Option<DateTime<Utc>>, now: DateTime<Utc>) -> EventPlanSuggestion {
    // (tên việc, từ khóa nhận ra dòng báo giá trùng, ngày bắt đầu, ngày kết thúc, ưu tiên, số giờ, kết quả bàn giao)
    let rows = [
        ("Lập kế hoạch tổng thể và timeline", "kế hoạch tổng thể", -35, -30, "high", 8, Some("Kế hoạch tổng thể, timeline chuẩn bị")),
        ("Lập dự toán, theo dõi ngân sách", "dự toán", -35, -28, "medium", 6, Some("Bảng dự toán")),
        ("Lập phương án dự phòng rủi ro", "dự phòng rủi ro", -20, -12, "medium", 4, Some("Phương án dự phòng thời tiết, kỹ thuật, y tế")),
        ("Giám sát thi công, kiểm tra an toàn kỹ thuật", "giám sát chất lượng thi công", -1, -1, "high", 8, Some("Biên bản kiểm tra an toàn")),
        ("Đón tiếp, phân luồng khách, xử lý sự cố tại chỗ", "xử lý sự cố", 0, 0, "high", 5, None),
        ("Nghiệm thu, lập báo cáo tổng kết", "nghiệm thu", 1, 3, "medium", 6, Some("Biên bản nghiệm thu, báo cáo tổng kết")),
    ];
    let schedule = Schedule::new(start, end, now, 35);
    let titles: Vec<String> = plan.tasks.iter().map(|t| t.title.to_lowercase()).collect();
    let phase_index = plan.phases.len();
    let own: Vec<SuggestedTask> = rows
        .into_iter()
        .filter(|(_, key, ..)| !titles.iter().any(|t| t.contains(key)))
        .map(|(title, _, from, to, priority, hours, deliverable)| {
            let (planned_start_at, due_date) = schedule.window(from, to);
            SuggestedTask {
                title: title.into(),
                description: Some("Việc chung của sự kiện, ngoài báo giá".into()),
                phase_index,
                planned_start_at,
                due_date,
                priority: priority.into(),
                planned_resources: vec![staff_resource()],
                deliverable: deliverable.map(str::to_owned),
                source: "template".into(),
                quotation_item_id: None,
                estimated_hours: Some(hours),
            }
        })
        .collect();
    if let (Some(from), Some(to)) = (own.iter().map(|t| t.planned_start_at).min(), own.iter().map(|t| t.due_date).max()) {
        plan.phases.push(SuggestedPhase { name: MANAGEMENT_PHASE.into(), planned_start_at: from, planned_end_at: to, objective: Some("Việc chung của sự kiện, ngoài báo giá".into()) });
        plan.tasks.extend(own);
    }
    plan
}

/// Kế hoạch theo mục 4 "Chi tiết sự kiện" của hồ sơ (báo giá không có hạng mục) – mỗi phần = 1 giai đoạn.
/// Hồ sơ chưa có chi tiết ⇒ None (dùng gợi ý theo gói / mẫu).
pub fn suggest_plan_from_dossier(areas: &[String], details: &std::collections::BTreeMap<String, Vec<String>>, start: Option<DateTime<Utc>>, end: Option<DateTime<Utc>>, now: DateTime<Utc>) -> Option<EventPlanSuggestion> {
    let mut parts: Vec<&str> = Vec::new();
    for area in areas.iter().map(String::as_str).chain(details.keys().map(String::as_str)) {
        if !parts.contains(&area) {
            parts.push(area);
        }
    }
    let mut items = Vec::new();
    for key in parts {
        let label = support_part_label(key);
        // Phần chưa chọn hạng mục nào: cả phần là một hạng mục
        let chosen: Vec<&str> = details.get(key).filter(|list| !list.is_empty()).map(|list| list.iter().map(String::as_str).collect()).unwrap_or_else(|| vec![label]);
        items.extend(chosen.into_iter().map(|name| SuppliedItem { section: label, name, description: format!("Hạng mục: {name}"), resources: Vec::new(), major: false, quotation_item_id: None }));
    }
    (!items.is_empty()).then(|| plan_from_items(&items, "dossier", "Theo chi tiết hồ sơ sự kiện", start, end, now))
}

/// Nguồn lực dự kiến của một hạng mục báo giá: chi tiết (nhân sự / thiết bị) nếu có, không thì cả hạng mục là 1 gói nhà cung cấp
fn item_resources(i: &QuotationItem) -> Vec<PlannedResource> {
    if i.details.is_empty() {
        return vec![PlannedResource { kind: ResourceType::Vendor, name: i.item_name.chars().take(150).collect(), quantity: i.quantity.max(1), unit: i.unit.clone().unwrap_or_else(|| "gói".into()).chars().take(30).collect(), note: None }];
    }
    let mut list: Vec<PlannedResource> = i
        .details
        .iter()
        .map(|d| PlannedResource {
            kind: resource_kind(&d.kind),
            name: d.name.chars().take(150).collect(),
            quantity: d.quantity.unwrap_or(1).max(1),
            unit: d.unit.clone().filter(|u| !u.trim().is_empty()).unwrap_or_else(|| "gói".into()).chars().take(30).collect(),
            note: None,
        })
        .collect();
    list.truncate(50);
    list
}

/// Tên mục của một hạng mục báo giá (= tên giai đoạn trong kế hoạch)
pub fn quotation_section(category: Option<&str>) -> &str {
    category.map(str::trim).filter(|c| !c.is_empty()).unwrap_or("Hạng mục khác")
}

/// Kế hoạch theo "Chi tiết báo giá" đã chốt – mỗi mục (category) = 1 giai đoạn, mỗi hạng mục được chia thành các công việc
/// phải làm để cung cấp hạng mục đó. Báo giá không có hạng mục ⇒ None.
pub fn suggest_plan_from_quotation(items: &[QuotationItem], start: Option<DateTime<Utc>>, end: Option<DateTime<Utc>>, now: DateTime<Utc>) -> Option<EventPlanSuggestion> {
    if items.is_empty() {
        return None;
    }
    let grand: i64 = items.iter().map(|i| i.total_price).sum();
    let supplied: Vec<SuppliedItem> = items
        .iter()
        .map(|item| {
            let days = if item.days > 1 { format!(" × {} ngày", item.days) } else { String::new() };
            let note = item.description.as_deref().map(str::trim).filter(|d| !d.is_empty()).map(|d| format!(" – {d}")).unwrap_or_default();
            SuppliedItem {
                section: quotation_section(item.category.as_deref()),
                name: &item.item_name,
                description: format!("Hạng mục: {} · {} {}{days}{note}", item.item_name, item.quantity, item.unit.as_deref().unwrap_or("gói")),
                resources: item_resources(item),
                // Hạng mục chiếm ≥ 20% giá trị báo giá thì ưu tiên cao
                major: grand > 0 && item.total_price * 5 >= grand,
                quotation_item_id: Some(item.id),
            }
        })
        .collect();
    Some(plan_from_items(&supplied, "quotation", "Theo chi tiết báo giá", start, end, now))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{ItemDetail, TemplateMilestone};
    use uuid::Uuid;

    fn item(category: &str, name: &str, total: i64, details: Vec<ItemDetail>) -> QuotationItem {
        QuotationItem {
            id: Uuid::new_v4(), quotation_id: Uuid::nil(), item_name: name.into(), description: None, quantity: 2, unit_price: total / 2, total_price: total,
            note: None, unit: Some("bộ".into()), category: Some(category.into()), days: 1, unit_cost: None, details,
        }
    }

    fn template() -> EventTemplate {
        EventTemplate {
            code: "HOI_NGHI".into(), name: "Hội nghị".into(), event_type: "Hội nghị".into(), description: None, base_guests: 100, min_prep_days: 21, staff_per_100_guests: 5,
            milestones: vec![TemplateMilestone { offset_days: -7, title: "Gửi thư mời".into() }, TemplateMilestone { offset_days: -60, title: "Quá khứ".into() }],
            items: vec![],
            plan_phases: vec![
                TemplatePhase { name: "Chuẩn bị".into(), start_offset_days: -21, end_offset_days: -2, objective: Some("Chốt".into()) },
                TemplatePhase { name: "Tổ chức".into(), start_offset_days: 0, end_offset_days: 0, objective: Some("Điều phối".into()) },
                TemplatePhase { name: "Nghiệm thu".into(), start_offset_days: 1, end_offset_days: 5, objective: None },
            ],
        }
    }

    #[test]
    fn groups_quotation_items_into_tasks_and_follows_template_phases() {
        let now = Utc::now();
        let start = now + Duration::days(30);
        let end = start + Duration::hours(6);
        let staff = ItemDetail { kind: "staff".into(), name: "Kỹ thuật âm thanh".into(), quantity: Some(2), unit: Some("người".into()), customer_visible: false };
        let items = vec![item("Kỹ thuật", "Âm thanh", 8_000_000, vec![staff]), item("Địa điểm", "Hội trường", 1_000_000, vec![]), item("Kỹ thuật", "Ánh sáng", 1_000_000, vec![])];
        let s = suggest_event_plan(Some(&template()), &items, Some(start), Some(end), now);

        assert_eq!(s.phases.len(), 3);
        assert_eq!(s.phases[1].planned_start_at, start);
        assert_eq!(s.phases[1].planned_end_at, end, "giai đoạn ngày tổ chức = thời gian sự kiện");
        assert!(s.phases[0].planned_end_at <= start, "chuẩn bị xong trước giờ tổ chức");
        assert!(s.phases[2].planned_start_at > end);

        let from_quote: Vec<_> = s.tasks.iter().filter(|t| t.source == "quotation").collect();
        assert_eq!(from_quote.len(), 2, "mỗi nhóm hạng mục một công việc");
        assert_eq!(from_quote[0].title, "Triển khai hạng mục: Kỹ thuật");
        assert_eq!(from_quote[0].priority, "high", "nhóm chiếm 90% giá trị");
        assert_eq!(from_quote[0].planned_resources[0].kind, ResourceType::Personnel);
        assert_eq!(from_quote[1].planned_resources[0].kind, ResourceType::Vendor, "hạng mục không có chi tiết → nhà cung cấp");
        assert_eq!(s.tasks.iter().filter(|t| t.source == "template").count(), 2, "giai đoạn 2..n có công việc điều phối");
        assert_eq!(s.milestones.len(), 1, "bỏ mốc đã qua");
    }

    #[test]
    fn without_template_or_dates_uses_defaults_and_never_starts_in_the_past() {
        let now = Utc::now();
        let s = suggest_event_plan(None, &[], Some(now + Duration::days(3)), None, now);
        assert_eq!(s.phases.len(), 3);
        assert!(s.phases[0].planned_start_at >= now, "14 ngày chuẩn bị nhưng sự kiện còn 3 ngày → bắt đầu từ bây giờ");
        assert!(s.template_code.is_none() && s.milestones.is_empty());
        assert!(s.tasks.iter().all(|t| t.planned_start_at <= t.due_date));
    }

    #[test]
    fn full_service_adds_management_tasks() {
        let now = Utc::now();
        let start = now + Duration::days(40);
        let end = start + Duration::hours(4);
        let quote = |names: &[(&str, &str)]| names.iter().map(|(c, n)| item(c, n, 1_000_000, vec![])).collect::<Vec<_>>();
        let items = quote(&[("Tìm kiếm và đặt chỗ", "Thuê địa điểm tổ chức"), ("Truyền thông và quay chụp", "Quay phim toàn bộ sự kiện"), ("Vận hành hiện trường", "Tháo dỡ, hoàn trả mặt bằng")]);
        let base = suggest_plan_from_quotation(&items, Some(start), Some(end), now).unwrap();
        let supplied = base.tasks.len();
        let plan = add_management_tasks(base, Some(start), Some(end), now);
        assert_eq!((plan.phases.len(), plan.phases[3].name.as_str()), (4, MANAGEMENT_PHASE));
        let own = &plan.tasks[supplied..];
        assert_eq!(own.len(), 6);
        assert!(own.iter().all(|t| t.phase_index == 3 && t.quotation_item_id.is_none() && !t.planned_resources.is_empty() && t.planned_start_at >= now && t.due_date > t.planned_start_at));
        assert!(own.iter().all(|t| t.planned_start_at >= plan.phases[3].planned_start_at && t.due_date <= plan.phases[3].planned_end_at));

        // Báo giá lập theo danh mục cũ đã có các dòng việc ⇒ giữ nguyên tên, không thêm trùng
        let old = quote(&[("A", "Kế hoạch tổng thể (master plan)"), ("A", "Dự toán ngân sách chi tiết"), ("A", "Phương án dự phòng rủi ro (thời tiết, kỹ thuật, y tế)"),
            ("A", "Giám sát chất lượng thi công"), ("A", "Xử lý sự cố tức thời"), ("A", "Nghiệm thu, bàn giao báo cáo tổng kết")]);
        let same = add_management_tasks(suggest_plan_from_quotation(&old, Some(start), Some(end), now).unwrap(), Some(start), Some(end), now);
        assert_eq!(same.tasks.iter().map(|t| t.title.as_str()).collect::<Vec<_>>(), old.iter().map(|i| i.item_name.as_str()).collect::<Vec<_>>());
        // Sự kiện gấp (còn 1 ngày): không việc nào bắt đầu trong quá khứ hoặc có thời lượng bằng 0
        let soon = now + Duration::days(1);
        let rush = add_management_tasks(suggest_plan_from_quotation(&items, Some(soon), None, now).unwrap(), Some(soon), None, now);
        assert!(rush.tasks.iter().all(|t| t.planned_start_at >= now && t.due_date > t.planned_start_at));
    }

    #[test]
    fn dossier_details_drive_plan_phases_and_tasks() {
        let now = Utc::now();
        let start = now + Duration::days(40);
        let areas = vec!["venue_catering".to_owned(), "onsite_ops".to_owned(), "staffing".to_owned()];
        let mut details = std::collections::BTreeMap::new();
        details.insert("venue_catering".to_owned(), vec!["Buffet".to_owned()]);
        details.insert("onsite_ops".to_owned(), vec!["Nghiệm thu, bàn giao báo cáo tổng kết".to_owned()]);
        // staffing được chọn nhưng chưa tích hạng mục ⇒ vẫn có giai đoạn và việc thống nhất hạng mục
        let plan = suggest_plan_from_dossier(&areas, &details, Some(start), None, now).expect("có chi tiết ⇒ có kế hoạch");
        assert_eq!(plan.phases.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Mảng địa điểm và ẩm thực", "Vận hành hiện trường", "Cung cấp nhân sự"]);
        let titles: Vec<(usize, &str)> = plan.tasks.iter().map(|t| (t.phase_index, t.title.as_str())).collect();
        assert_eq!(titles, [
            (0, "Chốt thực đơn, số suất buffet"), (0, "Giám sát phục vụ buffet"), (1, "Nghiệm thu, bàn giao báo cáo tổng kết"),
            (2, "Thống nhất các hạng mục cần có: cung cấp nhân sự"), (2, "Triển khai: cung cấp nhân sự"),
        ]);
        assert!(plan.tasks.iter().all(|t| t.source == "dossier" && t.quotation_item_id.is_none() && !t.planned_resources.is_empty()));
        assert!(suggest_plan_from_dossier(&[], &std::collections::BTreeMap::new(), Some(start), None, now).is_none());
        assert_eq!(support_part_label("equipment"), "Mảng thiết bị sự kiện");
        assert_eq!(support_part_label("la"), "la");
    }

    #[test]
    fn quotation_items_are_split_into_the_work_behind_them() {
        let now = Utc::now();
        let start = now + Duration::days(40);
        let end = start + Duration::hours(5);
        let items = vec![
            item("Tiệc", "Teabreak", 100, vec![]),
            item("Kỹ thuật", "Âm thanh hội trường", 50, vec![ItemDetail { kind: "equipment".into(), name: "Loa full".into(), quantity: Some(4), unit: Some("chiếc".into()), customer_visible: false }]),
            item("Tiệc", "Teabreak", 20, vec![]),
            item("  ", "Phát sinh", 5, vec![]),
            item("Kỹ thuật", "Vận chuyển, lắp đặt và tháo dỡ sân khấu", 10, vec![]),
        ];
        let plan = suggest_plan_from_quotation(&items, Some(start), Some(end), now).unwrap();
        assert_eq!(plan.template_name.as_deref(), Some("Theo chi tiết báo giá"));
        assert_eq!(plan.phases.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Tiệc", "Kỹ thuật", "Hạng mục khác"]);
        let of = |n: usize| plan.tasks.iter().filter(|t| t.quotation_item_id == Some(items[n].id)).collect::<Vec<_>>();
        assert!((0..items.len()).all(|n| !of(n).is_empty()), "hạng mục nào cũng có việc");
        assert!(plan.tasks.iter().all(|t| !items.iter().any(|i| i.item_name == t.title)), "việc không phải là tên hạng mục");
        let sound = of(1);
        assert_eq!(sound.iter().map(|t| t.title.as_str()).collect::<Vec<_>>(), ["Đặt thuê âm thanh hội trường", "Lắp đặt, chạy thử âm thanh hội trường", "Trực kỹ thuật âm thanh hội trường"]);
        assert!(sound.iter().all(|t| t.planned_resources[0].name == "Loa full" && t.phase_index == 1 && t.estimated_hours.is_some()));
        assert_eq!((sound[1].planned_start_at, sound[1].due_date), (start - Duration::days(1), start), "lắp đặt xong trước giờ tổ chức");
        assert_eq!((sound[2].planned_start_at, sound[2].due_date, &sound[2].deliverable), (start, end, &None), "trực trong giờ sự kiện");
        assert_eq!(of(4).iter().map(|t| t.planned_start_at).max(), Some(end), "tháo dỡ sau khi kết thúc");
        for task in &plan.tasks {
            let phase = &plan.phases[task.phase_index];
            assert!(phase.planned_start_at <= task.planned_start_at && task.due_date <= phase.planned_end_at, "giai đoạn bao trọn công việc");
        }
        assert!(suggest_plan_from_quotation(&[], Some(start), None, now).is_none());
    }
}
