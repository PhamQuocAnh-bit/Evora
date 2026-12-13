//! Bước 6 ("Làm rõ phân công công việc"): tải Mẫu kế hoạch theo loại hình sự kiện và gợi ý công việc
//! từ các hạng mục dịch vụ của báo giá đã được khách xác nhận. Chỉ là gợi ý – QLSK chọn, sửa rồi mới lưu nháp.

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};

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
        });
    }

    let milestones = template
        .map(|t| t.milestones.iter().map(|m| SuggestedMilestone { title: m.title.clone(), due_at: anchor + Duration::days(m.offset_days as i64) }).filter(|m| m.due_at >= now).collect())
        .unwrap_or_default();

    EventPlanSuggestion { template_code: template.map(|t| t.code.clone()), template_name: template.map(|t| t.name.clone()), phases, tasks, milestones }
}

/// Tên các phần của mục 2 "Loại hình yêu cầu" (khớp Front-end supportScope.ts)
pub fn support_part_label(key: &str) -> &str {
    match key {
        "concept_plan" => "Lên ý tưởng và kế hoạch",
        "sourcing_booking" => "Tìm kiếm và đặt chỗ",
        "production" => "Sản xuất và thi công",
        "staffing" => "Cung cấp nhân sự",
        "onsite_ops" => "Vận hành hiện trường",
        "design_build" => "Mảng thiết kế và thi công",
        "equipment" => "Mảng thiết bị sự kiện",
        "personnel" => "Mảng nhân sự",
        "concept_script" => "Mảng ý tưởng và kịch bản",
        "media" => "Mảng truyền thông và quay chụp",
        other => other,
    }
}

/// Khung giờ của một việc vận hành hiện trường: tổng duyệt trước giờ tổ chức, nghiệm thu / tháo dỡ sau giờ kết thúc, còn lại trong giờ sự kiện
fn onsite_window(lower: &str, anchor: DateTime<Utc>, event_end: DateTime<Utc>, now: DateTime<Utc>) -> (DateTime<Utc>, DateTime<Utc>) {
    if ["nghiệm thu", "tháo dỡ", "tổng kết", "hoàn trả"].iter().any(|k| lower.contains(k)) {
        (event_end, event_end + Duration::days(1))
    } else if lower.contains("tổng duyệt") || lower.contains("chạy khớp") {
        ((anchor - Duration::days(1)).max(now).min(anchor), anchor)
    } else {
        (anchor, event_end)
    }
}

/// Số ngày chuẩn bị mặc định trước ngày tổ chức (không bắt đầu trong quá khứ)
const DOSSIER_PREP_DAYS: i64 = 14;

/// 06/12/2026: kế hoạch đi theo đúng mục 4 "Chi tiết sự kiện" của hồ sơ – mỗi phần đã tích = 1 giai đoạn,
/// mỗi hạng mục đã tích = 1 công việc. Hồ sơ chưa có chi tiết ⇒ None (dùng gợi ý theo gói / mẫu như cũ).
pub fn suggest_plan_from_dossier(areas: &[String], details: &std::collections::BTreeMap<String, Vec<String>>, start: Option<DateTime<Utc>>, end: Option<DateTime<Utc>>, now: DateTime<Utc>) -> Option<EventPlanSuggestion> {
    let mut parts: Vec<&str> = Vec::new();
    for area in areas.iter().map(String::as_str).chain(details.keys().map(String::as_str)) {
        if !parts.contains(&area) {
            parts.push(area);
        }
    }
    if parts.is_empty() {
        return None;
    }
    let anchor = start.unwrap_or(now + Duration::days(30));
    let event_end = end.filter(|e| *e >= anchor).unwrap_or(anchor + Duration::hours(8));
    let prep_start = (anchor - Duration::days(DOSSIER_PREP_DAYS)).max(now).min(anchor);
    let wrap_end = event_end + Duration::days(1);
    let mut phases = Vec::new();
    let mut tasks = Vec::new();
    for (index, key) in parts.iter().enumerate() {
        let label = support_part_label(key).to_owned();
        let onsite = *key == "onsite_ops";
        let (phase_start, phase_end) = if onsite { (anchor, wrap_end) } else { (prep_start, anchor) };
        phases.push(SuggestedPhase { name: label.clone(), planned_start_at: phase_start, planned_end_at: phase_end, objective: Some(format!("Hoàn thành các hạng mục \"{label}\" khách đã chọn trong hồ sơ")) });
        let items: Vec<String> = details.get(*key).filter(|list| !list.is_empty()).cloned().unwrap_or_else(|| vec![label.clone()]);
        for item in items {
            let lower = item.to_lowercase();
            let (task_start, due) = if onsite { onsite_window(&lower, anchor, event_end, now) } else { (prep_start, anchor) };
            tasks.push(SuggestedTask {
                title: item.chars().take(200).collect(),
                description: Some(format!("Phần: {label}")),
                phase_index: index,
                planned_start_at: task_start,
                due_date: due,
                priority: if onsite { "high" } else { "medium" }.into(),
                planned_resources: Vec::new(),
                deliverable: Some(format!("Hoàn tất: {}", item.chars().take(180).collect::<String>())),
                source: "dossier".into(),
            });
        }
    }
    Some(EventPlanSuggestion { template_code: None, template_name: Some("Theo chi tiết hồ sơ sự kiện".into()), phases, tasks, milestones: Vec::new() })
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

/// 06/12/2026: tiến độ công việc đi theo đúng "Chi tiết báo giá" đã chốt – mỗi mục (category) = 1 giai đoạn,
/// mỗi hạng mục = 1 công việc. Mặc định chuẩn bị xong trước giờ tổ chức; mục "Vận hành hiện trường" làm trong giờ sự kiện,
/// nghiệm thu / tháo dỡ sau khi kết thúc. Báo giá không có hạng mục ⇒ None.
pub fn suggest_plan_from_quotation(items: &[QuotationItem], start: Option<DateTime<Utc>>, end: Option<DateTime<Utc>>, now: DateTime<Utc>) -> Option<EventPlanSuggestion> {
    if items.is_empty() {
        return None;
    }
    let anchor = start.unwrap_or(now + Duration::days(30));
    let event_end = end.filter(|e| *e >= anchor).unwrap_or(anchor + Duration::hours(8));
    let prep_start = (anchor - Duration::days(DOSSIER_PREP_DAYS)).max(now).min(anchor);
    let grand: i64 = items.iter().map(|i| i.total_price).sum();
    let mut phases: Vec<SuggestedPhase> = Vec::new();
    let mut tasks = Vec::new();
    for item in items {
        let category = item.category.as_deref().map(str::trim).filter(|c| !c.is_empty()).unwrap_or("Hạng mục khác");
        let lower = item.item_name.to_lowercase();
        // "Lắp đặt và tháo dỡ…" là một hạng mục phải xong trước giờ tổ chức nên không tính là việc thu dọn
        let wrap_only = ["nghiệm thu", "tháo dỡ", "hoàn trả mặt bằng"].iter().any(|k| lower.contains(k)) && !["lắp", "thi công", "dựng"].iter().any(|k| lower.contains(k));
        let onsite = category.to_lowercase().contains("hiện trường");
        let (start_at, due) = if wrap_only || onsite { onsite_window(&lower, anchor, event_end, now) } else { (prep_start, anchor) };
        let phase_index = match phases.iter().position(|p| p.name == category) {
            Some(index) => {
                // Giai đoạn bao trọn các việc của nó
                phases[index].planned_start_at = phases[index].planned_start_at.min(start_at);
                phases[index].planned_end_at = phases[index].planned_end_at.max(due);
                index
            }
            None => {
                phases.push(SuggestedPhase { name: category.to_owned(), planned_start_at: start_at, planned_end_at: due, objective: Some(format!("Hoàn tất các hạng mục \"{category}\" theo báo giá đã xác nhận")) });
                phases.len() - 1
            }
        };
        let unit = item.unit.as_deref().unwrap_or("gói");
        tasks.push(SuggestedTask {
            title: item.item_name.chars().take(200).collect(),
            description: Some(format!("{} {}{}{}", item.quantity, unit, if item.days > 1 { format!(" × {} ngày", item.days) } else { String::new() }, item.description.as_deref().map(|d| format!(" – {d}")).unwrap_or_default())),
            phase_index,
            planned_start_at: start_at,
            due_date: due,
            // Hạng mục chiếm ≥ 20% giá trị báo giá thì ưu tiên cao
            priority: if grand > 0 && item.total_price * 5 >= grand { "high" } else { "medium" }.into(),
            planned_resources: item_resources(item),
            deliverable: Some(format!("Hoàn tất: {}", item.item_name.chars().take(180).collect::<String>())),
            source: "quotation".into(),
        });
    }
    Some(EventPlanSuggestion { template_code: None, template_name: Some("Theo chi tiết báo giá".into()), phases, tasks, milestones: Vec::new() })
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
        let staff = ItemDetail { kind: "staff".into(), name: "Kỹ thuật âm thanh".into(), quantity: Some(2), unit: Some("người".into()) };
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
    fn dossier_details_drive_plan_phases_and_tasks() {
        let now = Utc::now();
        let start = now + Duration::days(20);
        let end = start + Duration::hours(4);
        let areas = vec!["sourcing_booking".to_owned(), "onsite_ops".to_owned(), "staffing".to_owned()];
        let mut details = std::collections::BTreeMap::new();
        details.insert("sourcing_booking".to_owned(), vec!["Buffet".to_owned(), "Sơ đồ mặt bằng (floorplan)".to_owned()]);
        details.insert("onsite_ops".to_owned(), vec!["Đón tiếp, check-in khách mời".to_owned(), "Nghiệm thu, bàn giao báo cáo tổng kết".to_owned()]);
        // staffing được chọn nhưng chưa tích hạng mục ⇒ vẫn có giai đoạn + 1 công việc chung
        let plan = suggest_plan_from_dossier(&areas, &details, Some(start), Some(end), now).expect("có chi tiết ⇒ có kế hoạch");
        assert_eq!(plan.phases.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), vec!["Tìm kiếm và đặt chỗ", "Vận hành hiện trường", "Cung cấp nhân sự"]);
        assert_eq!(plan.tasks.len(), 5);
        assert_eq!(plan.tasks[0].title, "Buffet");
        assert_eq!(plan.tasks[0].phase_index, 0);
        assert!(plan.tasks.iter().all(|t| t.source == "dossier"));
        assert_eq!(plan.tasks[4].title, "Cung cấp nhân sự");
        assert_eq!(plan.tasks[4].phase_index, 2);
        // Chuẩn bị: kết thúc trước giờ tổ chức; vận hành hiện trường: trong ngày tổ chức
        let prep = &plan.phases[0];
        assert!(prep.planned_start_at >= now && prep.planned_end_at <= start);
        let onsite = &plan.phases[1];
        assert_eq!(onsite.planned_start_at, start);
        assert!(onsite.planned_end_at >= end);
        let checkin = plan.tasks.iter().find(|t| t.title.starts_with("Đón tiếp")).unwrap();
        assert_eq!((checkin.phase_index, checkin.planned_start_at, checkin.due_date), (1, start, end));
        // Nghiệm thu / tháo dỡ diễn ra sau giờ kết thúc
        let wrap = plan.tasks.iter().find(|t| t.title.starts_with("Nghiệm thu")).unwrap();
        assert!(wrap.planned_start_at >= end);
        assert_eq!(plan.template_code, None);
        assert!(suggest_plan_from_dossier(&[], &std::collections::BTreeMap::new(), Some(start), Some(end), now).is_none());
        assert_eq!(support_part_label("equipment"), "Mảng thiết bị sự kiện");
        assert_eq!(support_part_label("la"), "la");
    }

    #[test]
    fn quotation_categories_drive_progress_phases() {
        let now = Utc::now();
        let start = now + Duration::days(30);
        let items = vec![
            item("Tiệc", "Set menu 8 món", 100, vec![]),
            item("Kỹ thuật", "Âm thanh hội trường", 50, vec![ItemDetail { kind: "equipment".into(), name: "Loa full".into(), quantity: Some(4), unit: Some("chiếc".into()) }]),
            item("Tiệc", "Teabreak", 20, vec![]),
            item("  ", "Phát sinh", 5, vec![]),
        ];
        let plan = suggest_plan_from_quotation(&items, Some(start), Some(start + Duration::hours(5)), now).unwrap();
        assert_eq!(plan.template_name.as_deref(), Some("Theo chi tiết báo giá"));
        assert_eq!(plan.phases.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Tiệc", "Kỹ thuật", "Hạng mục khác"]);
        let titles: Vec<(&str, usize)> = plan.tasks.iter().map(|t| (t.title.as_str(), t.phase_index)).collect();
        assert_eq!(titles, [("Set menu 8 món", 0), ("Âm thanh hội trường", 1), ("Teabreak", 0), ("Phát sinh", 2)]);
        assert!(plan.tasks.iter().all(|t| t.source == "quotation" && !t.planned_resources.is_empty() && t.due_date <= start && t.planned_start_at <= t.due_date));
        assert_eq!(plan.tasks[1].planned_resources[0].name, "Loa full");
        assert!(suggest_plan_from_quotation(&[], Some(start), None, now).is_none());
    }

    #[test]
    fn onsite_and_wrap_up_quotation_items_are_not_due_at_event_start() {
        let now = Utc::now();
        let start = now + Duration::days(30);
        let end = start + Duration::hours(5);
        let items = vec![
            item("Vận hành hiện trường", "Phục vụ tiệc", 10, vec![]),
            item("Vận hành hiện trường", "Tổng duyệt chương trình", 10, vec![]),
            item("Vận hành hiện trường", "Nghiệm thu, bàn giao báo cáo tổng kết", 10, vec![]),
            item("Kỹ thuật", "Vận chuyển, lắp đặt và tháo dỡ sân khấu", 10, vec![]),
            item("Kỹ thuật", "Tháo dỡ, hoàn trả mặt bằng", 10, vec![]),
        ];
        let plan = suggest_plan_from_quotation(&items, Some(start), Some(end), now).unwrap();
        let window = |i: usize| (plan.tasks[i].planned_start_at, plan.tasks[i].due_date);
        assert_eq!(window(0), (start, end), "phục vụ trong giờ sự kiện");
        assert_eq!(window(1), (start - Duration::days(1), start), "tổng duyệt trước giờ khai mạc");
        assert_eq!(window(2), (end, end + Duration::days(1)), "nghiệm thu sau khi kết thúc");
        assert_eq!(window(3).1, start, "hạng mục gồm lắp đặt phải xong trước giờ tổ chức");
        assert_eq!(window(4), (end, end + Duration::days(1)));
        for task in &plan.tasks {
            let phase = &plan.phases[task.phase_index];
            assert!(phase.planned_start_at <= task.planned_start_at && task.due_date <= phase.planned_end_at, "giai đoạn bao trọn công việc");
        }
    }
}
