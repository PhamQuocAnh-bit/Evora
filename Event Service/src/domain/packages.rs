//! Gói sự kiện cố định (docs/superpowers/specs/2026-11-29-goi-su-kien-design.md): gói có sẵn chi tiết báo giá và toàn bộ
//! công việc; CSKH gợi ý gói trong lúc tư vấn, áp dụng gói thì hồ sơ / báo giá / kế hoạch lấy từ gói.

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{CreateQuotation, CreateQuotationItem, EventError, EventPlanSuggestion, ItemDetail, PlannedResource, SuggestedPhase, SuggestedTask};
use super::plan_suggestions::staff_resource;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PackageItem {
    pub id: Uuid,
    pub line_no: i32,
    pub category: Option<String>,
    pub item_name: String,
    pub description: Option<String>,
    pub unit: Option<String>,
    pub quantity: i32,
    pub days: i32,
    pub unit_price: i64,
    /// Giá vốn NỘI BỘ – None khi người xem không có quyền báo giá
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit_cost: Option<i64>,
    #[serde(default)]
    pub details: Vec<ItemDetail>,
    pub note: Option<String>,
}

/// Công việc của gói – ngày tính theo ngày tổ chức (âm = trước sự kiện)
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct PackageTask {
    #[serde(default)]
    pub id: Option<Uuid>,
    #[serde(default)]
    pub line_no: i32,
    /// Hạng mục báo giá của gói (`PackageItem.line_no`, đếm từ 1) mà công việc thực hiện; None = việc chung, ngoài báo giá
    #[serde(default)]
    pub item_line_no: Option<i32>,
    /// Công việc gắn hạng mục: máy chủ lấy theo mục (category) của hạng mục đó
    #[serde(default)]
    pub phase_name: String,
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    pub start_offset_days: i32,
    pub due_offset_days: i32,
    pub priority: String,
    #[serde(default)]
    pub estimated_hours: Option<i32>,
    #[serde(default)]
    pub deliverable: Option<String>,
    #[serde(default)]
    pub planned_resources: Vec<PlannedResource>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct EventPackage {
    pub id: Uuid,
    pub code: String,
    pub name: String,
    pub event_type: String,
    pub description: Option<String>,
    pub guest_count: i32,
    pub duration_hours: i32,
    pub vat_rate: i16,
    pub service_groups: Vec<String>,
    pub is_active: bool,
    pub sort_order: i32,
    /// Giá trọn gói = (tổng hạng mục) × (1 + VAT%) – máy chủ tính
    pub price_total: i64,
    pub items: Vec<PackageItem>,
    pub tasks: Vec<PackageTask>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

impl EventPackage {
    /// Người không có quyền báo giá không thấy giá vốn
    /// Gói đã soạn công việc theo từng hạng mục báo giá (gói cũ chỉ có việc ghi gộp thì không)
    pub fn has_item_tasks(&self) -> bool {
        self.tasks.iter().any(|t| t.item_line_no.is_some())
    }

    /// Khách hàng xem gói: hạng mục + giá bán; không có giá vốn, công việc, ghi chú và chi tiết chưa đánh dấu cho khách
    pub fn customer_view(self) -> Self {
        let mut pkg = self.hide_costs();
        pkg.tasks = Vec::new();
        for item in &mut pkg.items {
            item.note = None;
            item.details.retain(|d| d.customer_visible);
        }
        pkg
    }

    pub fn hide_costs(mut self) -> Self {
        for item in &mut self.items {
            item.unit_cost = None;
        }
        self
    }
}

/// Tạo / sửa gói (thay toàn bộ hạng mục + công việc)
#[derive(Clone, Debug, Deserialize)]
pub struct PackageInput {
    pub code: String,
    pub name: String,
    pub event_type: String,
    #[serde(default)]
    pub description: Option<String>,
    pub guest_count: i32,
    pub duration_hours: i32,
    #[serde(default)]
    pub vat_rate: i16,
    #[serde(default)]
    pub service_groups: Vec<String>,
    #[serde(default = "yes")]
    pub is_active: bool,
    #[serde(default)]
    pub sort_order: i32,
    pub items: Vec<CreateQuotationItem>,
    #[serde(default)]
    pub tasks: Vec<PackageTask>,
}
fn yes() -> bool {
    true
}

/// Áp dụng / bỏ gói cho hồ sơ
#[derive(Clone, Debug, Deserialize)]
pub struct ApplyPackageInput {
    pub package_id: Option<Uuid>,
}

/// Giá trọn gói = (Σ SL × số ngày × đơn giá) × (1 + VAT%) – cùng công thức báo giá
pub fn package_price(items: &[CreateQuotationItem], vat_rate: i16) -> Result<i64, EventError> {
    super::quotation_grand_total(super::calculate_quotation_total(items)?, 0, vat_rate)
}

/// Số ngày hiệu lực mặc định của báo giá dựng từ gói (Quản lý sửa được trước khi gửi)
pub const PACKAGE_QUOTE_VALID_DAYS: i64 = 14;

/// Khách đồng ý gói: báo giá nháp dựng từ hạng mục của gói (đơn giá, giá vốn, chi tiết, VAT của gói) – tổng = giá gói
pub fn package_quotation(package: &EventPackage, today: chrono::NaiveDate) -> CreateQuotation {
    CreateQuotation {
        valid_until: Some(today + Duration::days(PACKAGE_QUOTE_VALID_DAYS)),
        payment_terms: None,
        note: Some(format!("Báo giá theo gói {} – {} (khách đã đồng ý gói)", package.code, package.name)),
        payment_method: None,
        payment_schedule: None,
        service_conditions: None,
        customer_notes: None,
        discount_amount: None,
        vat_rate: Some(package.vat_rate),
        items: package
            .items
            .iter()
            .map(|i| CreateQuotationItem {
                item_name: i.item_name.clone(),
                description: i.description.clone(),
                quantity: i.quantity,
                unit_price: i.unit_price,
                note: i.note.clone(),
                unit: i.unit.clone(),
                category: i.category.clone(),
                days: i.days,
                unit_cost: i.unit_cost.unwrap_or(0),
                details: i.details.clone(),
            })
            .collect(),
        template_code: None,
        extra_charges: vec![],
        adjustments: vec![],
        included_costs: None,
        excluded_costs: None,
    }
}

/// Báo giá gói + ghi chú cần ghi nhận "khách đã chấp nhận" khi Quản lý duyệt hồ sơ
#[derive(Clone, Debug)]
pub struct PackageAcceptance {
    pub quotation: CreateQuotation,
    pub note: String,
}

/// So khớp loại sự kiện: giống nhau (không phân biệt hoa thường / khoảng trắng) hoặc cùng mẫu theo loại sự kiện
fn same_type(a: &str, b: &str) -> bool {
    let (a, b) = (a.trim().to_lowercase(), b.trim().to_lowercase());
    a == b || super::template_code_for(&a).is_some_and(|code| super::template_code_for(&b) == Some(code))
}

/// Mức chênh tối đa giữa giá gói và ngân sách khách nêu để coi là "gói tương tự"
pub const PACKAGE_BUDGET_GAP: i64 = 50_000_000;

/// Gói "phù hợp" với yêu cầu: cùng loại sự kiện; số khách lệch ≤ 30% so với khách nêu; giá gói chênh ngân sách khách nêu ≤ 50 triệu.
/// Khách chưa nêu số khách / ngân sách thì bỏ qua tiêu chí đó.
pub fn package_matches(package: &EventPackage, event_type: Option<&str>, guests: Option<i32>, budget: Option<i64>) -> bool {
    let Some(event_type) = event_type.filter(|t| !t.trim().is_empty()) else { return false };
    if !same_type(&package.event_type, event_type) {
        return false;
    }
    let guests_ok = guests.filter(|g| *g > 0).is_none_or(|g| (package.guest_count as i64 - g as i64).abs() * 100 <= g as i64 * 30);
    let budget_ok = budget.filter(|b| *b > 0).is_none_or(|b| (package.price_total as i128 - b as i128).abs() <= PACKAGE_BUDGET_GAP as i128);
    guests_ok && budget_ok
}

/// Kiểm tra gói trước khi lưu
pub fn validate_package(input: &mut PackageInput) -> Result<(), EventError> {
    let bad = |m: &str| Err(EventError::Validation(m.into()));
    input.code = input.code.trim().to_uppercase();
    if input.code.is_empty() || input.code.len() > 30 || !input.code.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return bad("Mã gói bắt buộc, tối đa 30 ký tự gồm chữ, số, '-' hoặc '_'");
    }
    input.name = super::clean_required(&input.name, "Tên gói", 150)?;
    input.event_type = super::clean_required(&input.event_type, "Loại sự kiện", 100)?;
    input.description = input.description.as_deref().map(str::trim).filter(|d| !d.is_empty()).map(str::to_owned);
    if input.description.as_ref().is_some_and(|d| d.chars().count() > 2000) {
        return bad("Mô tả gói tối đa 2000 ký tự");
    }
    if !(1..=100_000).contains(&input.guest_count) {
        return bad("Số khách của gói phải lớn hơn 0");
    }
    if !(1..=720).contains(&input.duration_hours) {
        return bad("Thời lượng gói từ 1 giờ đến 30 ngày");
    }
    input.service_groups = input.service_groups.iter().map(|g| g.trim().to_owned()).filter(|g| !g.is_empty()).collect();
    if input.items.len() > 200 || input.tasks.len() > 300 {
        return bad("Gói tối đa 200 hạng mục và 300 công việc");
    }
    for item in &mut input.items {
        item.item_name = super::clean_required(&item.item_name, "Tên hạng mục", 200)?;
        item.category = item.category.as_deref().map(str::trim).filter(|c| !c.is_empty()).map(str::to_owned);
        super::clean_details(&mut item.details)?;
    }
    package_price(&input.items, input.vat_rate)?;
    for task in &mut input.tasks {
        task.title = super::clean_required(&task.title, "Tên công việc", 200)?;
        if let Some(line) = task.item_line_no {
            let Some(item) = usize::try_from(line - 1).ok().and_then(|index| input.items.get(index)) else {
                return Err(EventError::Validation(format!("Công việc \"{}\": hạng mục báo giá không có trong gói", task.title)));
            };
            task.phase_name = super::quotation_section(item.category.as_deref()).to_owned();
        }
        task.phase_name = super::clean_required(&task.phase_name, "Giai đoạn của công việc", 150)?;
        if task.due_offset_days < task.start_offset_days {
            return Err(EventError::Validation(format!("Công việc \"{}\": hạn phải sau ngày bắt đầu", task.title)));
        }
        if !(-365..=365).contains(&task.start_offset_days) || !(-365..=365).contains(&task.due_offset_days) {
            return Err(EventError::Validation(format!("Công việc \"{}\": ngày lệch tối đa 365 ngày so với ngày tổ chức", task.title)));
        }
        if !matches!(task.priority.as_str(), "low" | "medium" | "high") {
            return bad("Mức độ ưu tiên phải là low, medium hoặc high");
        }
        if task.estimated_hours.is_some_and(|h| !(1..=10_000).contains(&h)) {
            return bad("Thời lượng ước tính từ 1 đến 10.000 giờ");
        }
        super::validate_resources(&task.planned_resources)?;
    }
    Ok(())
}

/// Công việc của gói → gợi ý kế hoạch: giai đoạn theo thứ tự xuất hiện, ngày tính theo ngày tổ chức
/// (offset 0 của hạn = giờ kết thúc sự kiện); giai đoạn trước sự kiện không bắt đầu trong quá khứ.
pub fn package_plan(package: &EventPackage, start: Option<DateTime<Utc>>, end: Option<DateTime<Utc>>, now: DateTime<Utc>) -> EventPlanSuggestion {
    let anchor = start.unwrap_or(now + Duration::days(30));
    let event_end = end.filter(|e| *e >= anchor).unwrap_or(anchor + Duration::hours(package.duration_hours.max(1) as i64));
    // offset < 0: trước ngày tổ chức; 0: trong giờ tổ chức; > 0: sau khi kết thúc
    let start_at = |offset: i32| match offset {
        0 => anchor,
        o if o < 0 => (anchor + Duration::days(o as i64)).max(now).min(anchor),
        o => event_end + Duration::days(o as i64),
    };
    let due_at = |offset: i32| match offset {
        0 => event_end,
        o if o < 0 => (anchor + Duration::days(o as i64)).max(now).min(anchor),
        o => event_end + Duration::days(o as i64),
    };
    let mut names: Vec<&str> = Vec::new();
    for task in &package.tasks {
        if !names.contains(&task.phase_name.as_str()) {
            names.push(&task.phase_name);
        }
    }
    let tasks: Vec<SuggestedTask> = package
        .tasks
        .iter()
        .map(|t| {
            let planned_start_at = start_at(t.start_offset_days);
            SuggestedTask {
                title: t.title.clone(),
                description: t.description.clone(),
                phase_index: names.iter().position(|n| *n == t.phase_name).unwrap_or(0),
                planned_start_at,
                due_date: due_at(t.due_offset_days).max(planned_start_at),
                priority: t.priority.clone(),
                planned_resources: t.planned_resources.clone(),
                deliverable: t.deliverable.clone(),
                source: "package".into(),
                quotation_item_id: None,
                estimated_hours: t.estimated_hours,
            }
        })
        .collect();
    let phases = names
        .iter()
        .enumerate()
        .map(|(index, name)| {
            let own: Vec<&SuggestedTask> = tasks.iter().filter(|t| t.phase_index == index).collect();
            SuggestedPhase {
                name: (*name).to_owned(),
                planned_start_at: own.iter().map(|t| t.planned_start_at).min().unwrap_or(anchor),
                planned_end_at: own.iter().map(|t| t.due_date).max().unwrap_or(event_end),
                objective: None,
            }
        })
        .collect();
    EventPlanSuggestion { template_code: Some(package.code.clone()), template_name: Some(package.name.clone()), phases, tasks, milestones: vec![] }
}

/// Kế hoạch của sự kiện theo gói: khung là chi tiết báo giá (mục = giai đoạn), hạng mục nào có trong gói (trùng tên) thì các việc
/// gợi ý của nó được thay bằng việc chi tiết của gói; việc chung của gói thành giai đoạn riêng ở cuối.
pub fn detail_plan_by_package(mut plan: EventPlanSuggestion, quoted: &[(Uuid, String)], package: &EventPackage, start: Option<DateTime<Utc>>, end: Option<DateTime<Utc>>, now: DateTime<Utc>) -> EventPlanSuggestion {
    if !package.has_item_tasks() {
        return plan;
    }
    let anchor = start.unwrap_or(now + Duration::days(30));
    let event_end = end.filter(|e| *e >= anchor).unwrap_or(anchor + Duration::hours(package.duration_hours.max(1) as i64));
    // Âm = trước ngày tổ chức (hạn tính hết giờ làm của ngày đó), 0 = trong giờ tổ chức, dương = sau khi kết thúc
    let window = |from: i32, to: i32| {
        let start_at = match from {
            0 => anchor,
            o if o < 0 => (anchor + Duration::days(o as i64)).max(now).min(anchor),
            o => event_end + Duration::days(o as i64 - 1),
        };
        let due = match to {
            0 => event_end,
            o if o < 0 => {
                let due = (anchor + Duration::days(o as i64) + Duration::hours(8)).min(anchor);
                // Sự kiện gấp, hạn theo gói đã qua: dồn vào một ngày tới
                if due > start_at { due } else { (start_at + Duration::days(1)).min(anchor) }
            }
            o => event_end + Duration::days(o as i64),
        };
        (start_at, due.max(start_at))
    };
    let dated = |t: &PackageTask, phase_index: usize, item: Option<Uuid>| {
        let (planned_start_at, due_date) = window(t.start_offset_days, t.due_offset_days);
        SuggestedTask {
            title: t.title.clone(),
            description: t.description.clone(),
            phase_index,
            planned_start_at,
            due_date,
            priority: t.priority.clone(),
            planned_resources: t.planned_resources.clone(),
            deliverable: t.deliverable.clone(),
            source: "package".into(),
            quotation_item_id: item,
            estimated_hours: t.estimated_hours,
        }
    };
    let same = |a: &str, b: &str| a.trim().to_lowercase() == b.trim().to_lowercase();
    let suggested = std::mem::take(&mut plan.tasks);
    // Nguồn lực đã báo giá của hạng mục (bước do nhân sự công ty làm không mang nguồn lực này)
    let supplied = |item: Option<Uuid>| suggested.iter().filter(|t| t.quotation_item_id == item).map(|t| &t.planned_resources).find(|r| **r != [staff_resource()]).cloned().unwrap_or_else(|| vec![staff_resource()]);
    let mut replaced: Vec<Option<Uuid>> = Vec::new();
    let mut tasks = Vec::new();
    for task in &suggested {
        if replaced.contains(&task.quotation_item_id) {
            continue;
        }
        let name = quoted.iter().find(|(id, _)| Some(*id) == task.quotation_item_id).map(|(_, name)| name.as_str()).unwrap_or_default();
        let line = package.items.iter().find(|i| same(&i.item_name, name)).map(|i| i.line_no);
        let own: Vec<&PackageTask> = package.tasks.iter().filter(|t| t.item_line_no.is_some() && t.item_line_no == line).collect();
        if own.is_empty() {
            tasks.push(task.clone());
        } else {
            replaced.push(task.quotation_item_id);
            tasks.extend(own.into_iter().map(|t| SuggestedTask { planned_resources: if t.planned_resources.is_empty() { supplied(task.quotation_item_id) } else { t.planned_resources.clone() }, ..dated(t, task.phase_index, task.quotation_item_id) }));
        }
    }
    for t in package.tasks.iter().filter(|t| t.item_line_no.is_none()) {
        let index = plan.phases.iter().position(|p| same(&p.name, &t.phase_name)).unwrap_or_else(|| {
            plan.phases.push(SuggestedPhase { name: t.phase_name.clone(), planned_start_at: anchor, planned_end_at: event_end, objective: Some("Việc chung của sự kiện, ngoài báo giá".into()) });
            plan.phases.len() - 1
        });
        tasks.push(dated(t, index, None));
    }
    // Giai đoạn bao trọn các việc của nó
    for (index, phase) in plan.phases.iter_mut().enumerate() {
        let own = || tasks.iter().filter(move |t| t.phase_index == index);
        if let (Some(from), Some(to)) = (own().map(|t| t.planned_start_at).min(), own().map(|t| t.due_date).max()) {
            (phase.planned_start_at, phase.planned_end_at) = (from, to);
        }
    }
    plan.tasks = tasks;
    plan.template_code = Some(package.code.clone());
    plan.template_name = Some(format!("Theo chi tiết báo giá, việc chi tiết theo gói {}", package.name));
    plan
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::ResourceType;

    fn item(qty: i32, days: i32, price: i64) -> CreateQuotationItem {
        CreateQuotationItem { item_name: "Hạng mục".into(), description: None, quantity: qty, unit_price: price, note: None, unit: Some("Gói".into()), category: Some("Kỹ thuật".into()), days, unit_cost: price / 2, details: vec![] }
    }

    fn task(phase: &str, title: &str, start: i32, due: i32) -> PackageTask {
        PackageTask {
            id: None, line_no: 0, item_line_no: None, phase_name: phase.into(), title: title.into(), description: None, start_offset_days: start, due_offset_days: due,
            priority: "medium".into(), estimated_hours: Some(4), deliverable: None,
            planned_resources: vec![PlannedResource { kind: ResourceType::Personnel, name: "Điều phối".into(), quantity: 1, unit: "người".into(), note: None }],
        }
    }

    fn package(guests: i32, price: i64) -> EventPackage {
        let now = Utc::now();
        EventPackage {
            id: Uuid::new_v4(), code: "HN50".into(), name: "Hội nghị 50 khách".into(), event_type: "Hội nghị - Hội thảo".into(), description: None,
            guest_count: guests, duration_hours: 2, vat_rate: 8, service_groups: vec!["MC".into()], is_active: true, sort_order: 1, price_total: price,
            items: vec![], tasks: vec![task("Chuẩn bị", "Chốt địa điểm", -14, -7), task("Chuẩn bị", "Thiết kế ấn phẩm", -10, -3), task("Tổ chức", "Điều phối", 0, 0), task("Nghiệm thu", "Quyết toán", 1, 3)],
            created_at: now, updated_at: now,
        }
    }

    #[test]
    fn accepted_package_becomes_draft_quotation_with_package_price() {
        let mut pkg = package(50, 0);
        pkg.items = vec![
            PackageItem { id: Uuid::new_v4(), line_no: 1, category: Some("Âm thanh".into()), item_name: "Loa full".into(), description: None, unit: Some("bộ".into()), quantity: 2, days: 1, unit_price: 10_000_000, unit_cost: Some(6_000_000), details: vec![], note: None },
            PackageItem { id: Uuid::new_v4(), line_no: 2, category: None, item_name: "MC".into(), description: Some("2 giờ".into()), unit: None, quantity: 1, days: 2, unit_price: 15_000_000, unit_cost: None, details: vec![], note: Some("ghi chú".into()) },
        ];
        pkg.price_total = package_price(&[item(2, 1, 10_000_000), item(1, 2, 15_000_000)], 8).unwrap();
        let today = chrono::NaiveDate::from_ymd_opt(2026, 12, 6).unwrap();
        let q = package_quotation(&pkg, today);
        assert_eq!(q.items.len(), 2);
        assert_eq!((q.items[0].item_name.as_str(), q.items[0].quantity, q.items[0].unit_cost, q.items[0].category.as_deref()), ("Loa full", 2, 6_000_000, Some("Âm thanh")));
        assert_eq!((q.items[1].days, q.items[1].unit_cost, q.items[1].description.as_deref()), (2, 0, Some("2 giờ")));
        assert_eq!(q.vat_rate, Some(8));
        assert_eq!(q.valid_until, Some(chrono::NaiveDate::from_ymd_opt(2026, 12, 20).unwrap()));
        assert!(q.note.as_deref().unwrap_or_default().contains("HN50"));
        let total = crate::domain::quotation_grand_total(crate::domain::calculate_quotation_total(&q.items).unwrap(), q.discount_amount.unwrap_or(0), q.vat_rate.unwrap_or(0)).unwrap();
        assert_eq!(total, pkg.price_total, "tổng báo giá = giá gói");
    }

    #[test]
    fn price_is_items_total_plus_vat() {
        assert_eq!(package_price(&[item(2, 1, 10_000_000), item(1, 2, 15_000_000)], 8).unwrap(), 54_000_000, "(20tr + 30tr) × 1,08");
        assert_eq!(package_price(&[item(1, 1, 1_000)], 0).unwrap(), 1_000);
        assert!(package_price(&[], 8).is_err(), "gói phải có hạng mục");
        assert!(package_price(&[item(1, 1, 1_000)], 25).is_err(), "VAT tối đa 20%");
    }

    #[test]
    fn matching_uses_type_guest_band_and_budget_within_50_million() {
        let p = package(50, 100_000_000);
        assert!(package_matches(&p, Some(" hội nghị - hội thảo "), Some(60), Some(90_000_000)), "60 khách (lệch 17%), giá lệch 10tr");
        assert!(package_matches(&p, Some("Hội nghị - Hội thảo"), None, None), "khách chưa nêu số khách / ngân sách");
        assert!(!package_matches(&p, Some("Gala dinner"), Some(50), None), "khác loại");
        assert!(!package_matches(&p, Some("Hội nghị - Hội thảo"), Some(100), None), "100 khách: gói 50 lệch 50%");
        assert!(package_matches(&p, Some("Hội nghị - Hội thảo"), Some(50), Some(50_000_000)), "giá gói cao hơn ngân sách đúng 50tr vẫn gợi ý");
        assert!(!package_matches(&p, Some("Hội nghị - Hội thảo"), Some(50), Some(49_999_999)), "giá gói cao hơn ngân sách > 50tr");
        assert!(package_matches(&p, Some("Hội nghị - Hội thảo"), Some(50), Some(150_000_000)), "ngân sách cao hơn giá gói 50tr");
        assert!(!package_matches(&p, Some("Hội nghị - Hội thảo"), Some(50), Some(160_000_000)), "ngân sách cao hơn giá gói > 50tr – gói quá nhỏ so với khách");
        assert!(!package_matches(&package(50, 100_000_000), None, Some(50), None), "chưa có loại sự kiện thì không gợi ý");
    }

    #[test]
    fn validation_rejects_bad_packages() {
        let good = || PackageInput {
            code: "hn-50".into(), name: " Hội nghị 50 khách ".into(), event_type: "Hội nghị - Hội thảo".into(), description: None, guest_count: 50, duration_hours: 2,
            vat_rate: 8, service_groups: vec![], is_active: true, sort_order: 0, items: vec![item(1, 1, 1_000)], tasks: vec![task("Chuẩn bị", "Việc", -5, -1)],
        };
        let mut ok = good();
        assert!(validate_package(&mut ok).is_ok());
        assert_eq!((ok.code.as_str(), ok.name.as_str()), ("HN-50", "Hội nghị 50 khách"), "mã viết hoa, tên bỏ khoảng trắng");
        let cases: Vec<(&str, Box<dyn Fn(&mut PackageInput)>)> = vec![
            ("thiếu tên", Box::new(|p| p.name = "  ".into())),
            ("mã có ký tự lạ", Box::new(|p| p.code = "HN 50!".into())),
            ("0 khách", Box::new(|p| p.guest_count = 0)),
            ("thời lượng 0", Box::new(|p| p.duration_hours = 0)),
            ("không hạng mục", Box::new(|p| p.items.clear())),
            ("hạn trước ngày bắt đầu", Box::new(|p| p.tasks[0].due_offset_days = -10)),
            ("ưu tiên lạ", Box::new(|p| p.tasks[0].priority = "urgent".into())),
            ("việc thiếu giai đoạn", Box::new(|p| p.tasks[0].phase_name = " ".into())),
        ];
        for (name, mutate) in cases {
            let mut bad = good();
            mutate(&mut bad);
            assert!(validate_package(&mut bad).is_err(), "{name}");
        }
    }

    #[test]
    fn package_tasks_follow_quotation_items() {
        let mut input = PackageInput {
            code: "HN-50".into(), name: "Hội nghị".into(), event_type: "Hội nghị".into(), description: None, guest_count: 50, duration_hours: 2, vat_rate: 8,
            service_groups: vec![], is_active: true, sort_order: 0, items: vec![item(1, 1, 1_000)], tasks: vec![PackageTask { item_line_no: Some(1), ..task("", "Thử loa", -1, -1) }],
        };
        assert!(validate_package(&mut input).is_ok());
        assert_eq!(input.tasks[0].phase_name, "Kỹ thuật", "giai đoạn lấy theo mục của hạng mục");
        input.tasks[0].item_line_no = Some(2);
        assert!(validate_package(&mut input).is_err(), "hạng mục không có trong gói");

        let now = Utc::now();
        let start = now + Duration::days(30);
        let end = start + Duration::hours(2);
        let quoted = vec![(Uuid::new_v4(), "Âm thanh".to_owned()), (Uuid::new_v4(), "Hoa tươi".to_owned())];
        let base = |now: DateTime<Utc>, start: DateTime<Utc>, end: DateTime<Utc>| {
            let single = |index: usize| SuggestedTask {
                title: quoted[index].1.clone(), description: None, phase_index: index, planned_start_at: now, due_date: start, priority: "medium".into(), planned_resources: vec![],
                deliverable: None, source: "quotation".into(), quotation_item_id: Some(quoted[index].0), estimated_hours: None,
            };
            let phase = |name: &str| SuggestedPhase { name: name.into(), planned_start_at: now, planned_end_at: end, objective: None };
            EventPlanSuggestion { template_code: None, template_name: None, phases: vec![phase("Kỹ thuật"), phase("Trang trí")], tasks: vec![single(0), single(0), single(1)], milestones: vec![] }
        };
        let mut pkg = package(50, 1);
        // Gói cũ chưa gắn hạng mục: giữ nguyên kế hoạch theo báo giá
        assert_eq!(detail_plan_by_package(base(now, start, end), &quoted, &pkg, Some(start), Some(end), now).tasks.len(), 3);
        pkg.items = vec![PackageItem { id: Uuid::new_v4(), line_no: 1, category: Some("Kỹ thuật".into()), item_name: " âm thanh ".into(), description: None, unit: None, quantity: 1, days: 1, unit_price: 1, unit_cost: None, details: vec![], note: None }];
        let of_item = |title: &str, s: i32, d: i32| PackageTask { item_line_no: Some(1), ..task("Kỹ thuật", title, s, d) };
        pkg.tasks = vec![of_item("Đặt loa", -8, -5), of_item("Lắp, thử loa", -1, -1), of_item("Trực âm thanh", 0, 0), task("Điều phối chung", "Nghiệm thu", 1, 3)];
        let plan = detail_plan_by_package(base(now, start, end), &quoted, &pkg, Some(start), Some(end), now);
        assert_eq!(plan.tasks.iter().map(|t| (t.phase_index, t.title.as_str())).collect::<Vec<_>>(), [(0, "Đặt loa"), (0, "Lắp, thử loa"), (0, "Trực âm thanh"), (1, "Hoa tươi"), (2, "Nghiệm thu")]);
        assert!(plan.tasks[..3].iter().all(|t| t.quotation_item_id == Some(quoted[0].0)), "việc chi tiết vẫn gắn hạng mục báo giá");
        assert_eq!(plan.tasks[3].quotation_item_id, Some(quoted[1].0), "hạng mục gói không có thì giữ một công việc");
        assert_eq!(plan.tasks[4].quotation_item_id, None);
        assert_eq!((plan.tasks[2].planned_start_at, plan.tasks[2].due_date), (start, end));
        assert_eq!((plan.phases[0].planned_start_at, plan.phases[0].planned_end_at), (start - Duration::days(8), end));
        assert_eq!(plan.phases[2].name, "Điều phối chung");
        // Sự kiện còn 2 ngày: không việc nào bắt đầu trong quá khứ hoặc có thời lượng bằng 0
        let soon = now + Duration::days(2);
        let rush = detail_plan_by_package(base(now, soon, soon + Duration::hours(2)), &quoted, &pkg, Some(soon), Some(soon + Duration::hours(2)), now);
        assert!(rush.tasks.iter().all(|t| t.planned_start_at >= now && t.due_date > t.planned_start_at));
    }

    #[test]
    fn package_tasks_become_dated_plan_suggestion() {
        let now = Utc::now();
        let start = now + Duration::days(30);
        let end = start + Duration::hours(2);
        let s = package_plan(&package(50, 1), Some(start), Some(end), now);
        assert_eq!(s.phases.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Chuẩn bị", "Tổ chức", "Nghiệm thu"], "giai đoạn theo thứ tự xuất hiện, không trùng");
        assert_eq!(s.tasks.len(), 4);
        assert!(s.tasks.iter().all(|t| t.source == "package"));
        let first = &s.tasks[0];
        assert_eq!((first.planned_start_at, first.due_date), (start - Duration::days(14), start - Duration::days(7)));
        assert_eq!(first.phase_index, 0);
        let event_day = &s.tasks[2];
        assert_eq!((event_day.planned_start_at, event_day.due_date, event_day.phase_index), (start, end, 1), "offset 0 = trong giờ tổ chức");
        assert_eq!(s.phases[0].planned_start_at, start - Duration::days(14), "giai đoạn bao các việc của nó");
        assert_eq!(s.phases[0].planned_end_at, start - Duration::days(3));
        assert_eq!(s.tasks[3].due_date, end + Duration::days(3));
        // Sự kiện còn 5 ngày: việc chuẩn bị -14 không bắt đầu trong quá khứ
        let soon = package_plan(&package(50, 1), Some(now + Duration::days(5)), None, now);
        assert!(soon.tasks.iter().all(|t| t.planned_start_at >= now && t.due_date >= t.planned_start_at));
        assert_eq!(soon.template_name.as_deref(), Some("Hội nghị 50 khách"));
    }
}
