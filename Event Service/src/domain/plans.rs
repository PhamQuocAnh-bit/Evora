//! UC-08 Lập kế hoạch tổ chức sự kiện (T-301): mô hình + luật thuần (không phụ thuộc database).

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{EventError, EventTask};

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PlanStatus {
    Draft,
    /// Chờ xác nhận (đã gửi Quản lý)
    PendingApproval,
    Approved,
    /// Quản lý yêu cầu chỉnh sửa (UC-09)
    RevisionRequested,
}
impl PlanStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Draft => "draft",
            Self::PendingApproval => "pending_approval",
            Self::Approved => "approved",
            Self::RevisionRequested => "revision_requested",
        }
    }
    pub fn parse(value: &str) -> Self {
        match value {
            "pending_approval" => Self::PendingApproval,
            "approved" => Self::Approved,
            "revision_requested" => Self::RevisionRequested,
            _ => Self::Draft,
        }
    }
    /// Còn sửa được: chưa gửi, hoặc đã bị trả lại (sửa sẽ tạo phiên bản mới)
    pub fn editable(&self) -> bool {
        matches!(self, Self::Draft | Self::RevisionRequested)
    }
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ResourceType {
    Personnel,
    Equipment,
    Vendor,
    Venue,
    Other,
}

/// Nguồn lực dự kiến của một công việc (UC-08 bước 8)
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct PlannedResource {
    #[serde(rename = "type")]
    pub kind: ResourceType,
    pub name: String,
    pub quantity: i32,
    pub unit: String,
    #[serde(default)]
    pub note: Option<String>,
}

/// Giai đoạn trong yêu cầu lưu kế hoạch. `key` do client đặt để công việc tham chiếu;
/// giai đoạn đã có thì dùng chính `id` của nó làm `key`.
#[derive(Clone, Debug, Deserialize)]
pub struct PlanPhaseInput {
    pub key: String,
    pub name: String,
    pub planned_start_at: Option<DateTime<Utc>>,
    pub planned_end_at: Option<DateTime<Utc>>,
    pub objective: Option<String>,
    pub note: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct PlanTaskInput {
    /// Công việc đã có (giữ tiến độ); không có = tạo mới
    pub id: Option<Uuid>,
    /// Khóa do client đặt để công việc khác tham chiếu làm tiền nhiệm (công việc đã có: dùng chính `id`)
    #[serde(default)]
    pub key: Option<String>,
    pub phase_key: Option<String>,
    pub title: String,
    pub description: Option<String>,
    pub planned_start_at: Option<DateTime<Utc>>,
    pub due_date: Option<DateTime<Utc>>,
    /// Thời lượng ước tính (giờ)
    #[serde(default)]
    pub estimated_hours: Option<i32>,
    pub priority: String,
    #[serde(default)]
    pub is_customer_visible: bool,
    #[serde(default)]
    pub planned_resources: Vec<PlannedResource>,
    /// Công việc tiền nhiệm (khóa của công việc khác trong kế hoạch)
    #[serde(default)]
    pub predecessor_keys: Vec<String>,
    /// Kết quả cần bàn giao, ghi chú
    #[serde(default)]
    pub deliverable: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
    /// Người chịu trách nhiệm chính và người phối hợp – chọn từ Team dự án
    #[serde(default)]
    pub lead_id: Option<Uuid>,
    #[serde(default)]
    pub collaborator_ids: Vec<Uuid>,
    /// Hạng mục báo giá mà công việc này thực hiện (None = việc nội bộ, không nằm trong báo giá)
    #[serde(default)]
    pub quotation_item_id: Option<Uuid>,
    /// Công việc có cần tệp minh chứng khi hoàn thành không (không gửi = cần)
    #[serde(default = "super::evidence_by_default")]
    pub requires_evidence: bool,
}
impl PlanTaskInput {
    /// Khóa tham chiếu: `key` client đặt, ngược lại là `id` của công việc đã có
    pub fn ref_key(&self) -> Option<String> {
        self.key.as_deref().map(str::trim).filter(|k| !k.is_empty()).map(str::to_owned).or_else(|| self.id.map(|id| id.to_string()))
    }
    /// Mọi người được giao (chính trước, phối hợp sau)
    pub fn assignees(&self) -> impl Iterator<Item = Uuid> + '_ {
        self.lead_id.into_iter().chain(self.collaborator_ids.iter().copied())
    }
}

/// Thành viên Team dự án và vai trò / bộ phận tham gia
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct TeamMemberInput {
    pub user_id: Uuid,
    #[serde(default)]
    pub project_role: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TeamMember {
    pub user_id: Uuid,
    pub project_role: Option<String>,
    pub joined_at: DateTime<Utc>,
}

/// Lưu nháp: thay toàn bộ Team dự án (nếu gửi), giai đoạn, công việc và phân công của kế hoạch đang soạn
#[derive(Clone, Debug, Deserialize)]
pub struct SavePlanInput {
    pub summary: Option<String>,
    /// None = giữ nguyên Team dự án hiện có
    #[serde(default)]
    pub team: Option<Vec<TeamMemberInput>>,
    /// Thành viên có mặt khi client tải kế hoạch: chỉ gỡ người nằm trong danh sách này, người được thêm sau đó giữ nguyên.
    /// None (client cũ) = thay toàn bộ như trước.
    #[serde(default)]
    pub team_base: Option<Vec<Uuid>>,
    #[serde(default)]
    pub phases: Vec<PlanPhaseInput>,
    #[serde(default)]
    pub tasks: Vec<PlanTaskInput>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PlanPhase {
    pub id: Uuid,
    pub event_id: Uuid,
    pub name: String,
    pub sort_order: i32,
    pub planned_start_at: Option<DateTime<Utc>>,
    pub planned_end_at: Option<DateTime<Utc>>,
    pub objective: Option<String>,
    pub note: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct EventPlan {
    pub id: Uuid,
    pub event_id: Uuid,
    pub version: i32,
    pub status: PlanStatus,
    pub summary: Option<String>,
    /// Tổng hợp nguồn lực của mọi công việc (UC-08 bước 9)
    pub resources: serde_json::Value,
    pub submitted_by: Option<Uuid>,
    pub submitted_at: Option<DateTime<Utc>>,
    pub reviewed_by: Option<Uuid>,
    pub reviewed_at: Option<DateTime<Utc>>,
    pub review_note: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// Báo giá làm căn cứ lập kế hoạch (không kèm giá vốn)
#[derive(Clone, Debug, Serialize)]
pub struct PlanQuotation {
    pub id: Uuid,
    pub version: i32,
    pub items: Vec<super::QuotationItem>,
}
impl From<super::Quotation> for PlanQuotation {
    fn from(q: super::Quotation) -> Self {
        let items = q.items.into_iter().map(|item| super::QuotationItem { unit_cost: None, ..item }).collect();
        Self { id: q.id, version: q.version, items }
    }
}

/// Màn hình lập kế hoạch: bản mới nhất + giai đoạn + công việc đang soạn
#[derive(Clone, Debug, Serialize)]
pub struct PlanView {
    pub plan: Option<EventPlan>,
    /// Team dự án (thành viên + vai trò / bộ phận)
    pub team: Vec<TeamMember>,
    pub phases: Vec<PlanPhase>,
    pub tasks: Vec<EventTask>,
    /// Báo giá đã chốt của sự kiện – căn cứ lập kế hoạch
    pub quotation: PlanQuotation,
    /// Người xem có thể lưu nháp / gửi kế hoạch lúc này không
    pub editable: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct PlanSubmitted {
    pub plan: EventPlan,
    pub event: super::Event,
}

/// UC-09: Quản lý xác nhận kế hoạch hoặc yêu cầu chỉnh sửa
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PlanDecision {
    Approve,
    RequestRevision,
}
#[derive(Clone, Debug, Deserialize)]
pub struct PlanReviewInput {
    pub decision: PlanDecision,
    /// Bắt buộc khi yêu cầu chỉnh sửa (UC-09 7a4)
    pub note: Option<String>,
}
impl PlanDecision {
    /// Trạng thái kế hoạch và sự kiện sau khi Quản lý quyết định
    pub fn outcome(&self) -> (PlanStatus, super::EventStatus) {
        match self {
            Self::Approve => (PlanStatus::Approved, super::EventStatus::Assigned),
            Self::RequestRevision => (PlanStatus::RevisionRequested, super::EventStatus::New),
        }
    }
}
/// Ghi chú duyệt đã chuẩn hóa; yêu cầu chỉnh sửa mà không có nội dung → lỗi
pub fn review_note(decision: PlanDecision, note: Option<&str>) -> Result<Option<String>, EventError> {
    let note = note.map(str::trim).filter(|n| !n.is_empty()).map(str::to_owned);
    if note.as_ref().is_some_and(|n| n.chars().count() > 5000) {
        return Err(EventError::Validation("Nội dung tối đa 5000 ký tự".into()));
    }
    if decision == PlanDecision::RequestRevision && note.is_none() {
        return Err(EventError::Validation("Vui lòng nhập nội dung cần chỉnh sửa kế hoạch".into()));
    }
    Ok(note)
}

/// Kết quả duyệt; `plan` = None với sự kiện gửi duyệt trước khi có bảng kế hoạch (dữ liệu cũ)
#[derive(Clone, Debug, Serialize)]
pub struct PlanReviewed {
    pub plan: Option<EventPlan>,
    pub event: super::Event,
    /// Khi xác nhận: người được giao (user, số công việc) để báo phân công – không trả về client
    #[serde(skip)]
    pub assignees: Vec<(Uuid, i64)>,
}

fn text(value: &Option<String>, field: &str, max: usize) -> Result<(), EventError> {
    match value {
        Some(v) if v.chars().count() > max => Err(EventError::Validation(format!("{field} tối đa {max} ký tự"))),
        _ => Ok(()),
    }
}

fn required(value: &str, field: &str, max: usize) -> Result<(), EventError> {
    let count = value.trim().chars().count();
    if count == 0 || count > max {
        return Err(EventError::Validation(format!("{field} bắt buộc, tối đa {max} ký tự")));
    }
    Ok(())
}

pub fn validate_resources(resources: &[PlannedResource]) -> Result<(), EventError> {
    if resources.len() > 50 {
        return Err(EventError::Validation("Mỗi công việc tối đa 50 nguồn lực".into()));
    }
    for resource in resources {
        required(&resource.name, "Tên nguồn lực", 150)?;
        required(&resource.unit, "Đơn vị nguồn lực", 30)?;
        if !(1..=1_000_000).contains(&resource.quantity) {
            return Err(EventError::Validation(format!("Số lượng nguồn lực \"{}\" phải lớn hơn 0", resource.name.trim())));
        }
        text(&resource.note, "Ghi chú nguồn lực", 500)?;
    }
    Ok(())
}

/// Lưu nháp: kiểm tra định dạng (cho phép còn thiếu thông tin – UC-08 10a)
pub fn validate_plan_draft(input: &SavePlanInput) -> Result<(), EventError> {
    text(&input.summary, "Tóm tắt kế hoạch", 5000)?;
    if input.phases.len() > 30 || input.tasks.len() > 300 {
        return Err(EventError::Validation("Kế hoạch tối đa 30 giai đoạn và 300 công việc".into()));
    }
    let mut keys = std::collections::HashSet::new();
    for phase in &input.phases {
        if phase.key.trim().is_empty() || !keys.insert(phase.key.as_str()) {
            return Err(EventError::Validation("Mã giai đoạn (key) bị trống hoặc trùng".into()));
        }
        required(&phase.name, "Tên giai đoạn", 150)?;
        text(&phase.objective, "Mục tiêu giai đoạn", 2000)?;
        text(&phase.note, "Ghi chú giai đoạn", 2000)?;
        if phase.planned_start_at.zip(phase.planned_end_at).is_some_and(|(start, end)| end < start) {
            return Err(EventError::Validation(format!("Giai đoạn \"{}\": kết thúc phải sau bắt đầu", phase.name.trim())));
        }
    }
    if let Some(team) = &input.team {
        if team.len() > 50 {
            return Err(EventError::Validation("Team dự án tối đa 50 thành viên".into()));
        }
        let mut members = std::collections::HashSet::new();
        for member in team {
            if !members.insert(member.user_id) {
                return Err(EventError::Validation("Một nhân viên xuất hiện hai lần trong Team dự án".into()));
            }
            text(&member.project_role, "Vai trò / bộ phận", 150)?;
        }
        for task in &input.tasks {
            if task.assignees().any(|user| !members.contains(&user)) {
                return Err(EventError::Validation(format!("Công việc \"{}\": người được giao phải thuộc Team dự án", task.title.trim())));
            }
        }
    }
    let mut task_keys = std::collections::HashSet::new();
    for task in &input.tasks {
        if let Some(key) = task.ref_key() {
            if !task_keys.insert(key) {
                return Err(EventError::Validation("Khóa công việc (key) bị trùng".into()));
            }
        }
    }
    let mut ids = std::collections::HashSet::new();
    for task in &input.tasks {
        required(&task.title, "Tên công việc", 200)?;
        text(&task.deliverable, "Kết quả cần bàn giao", 2000)?;
        text(&task.note, "Ghi chú công việc", 2000)?;
        if task.estimated_hours.is_some_and(|h| !(1..=10_000).contains(&h)) {
            return Err(EventError::Validation(format!("Công việc \"{}\": thời lượng ước tính từ 1 đến 10.000 giờ", task.title.trim())));
        }
        let own = task.ref_key();
        if task.predecessor_keys.len() > 20 {
            return Err(EventError::Validation(format!("Công việc \"{}\": tối đa 20 công việc tiền nhiệm", task.title.trim())));
        }
        for key in &task.predecessor_keys {
            if own.as_deref() == Some(key.as_str()) || !task_keys.contains(key) {
                return Err(EventError::Validation(format!("Công việc \"{}\": công việc tiền nhiệm không hợp lệ", task.title.trim())));
            }
        }
        let mut people = std::collections::HashSet::new();
        if task.collaborator_ids.len() > 10 || task.assignees().any(|user| !people.insert(user)) {
            return Err(EventError::Validation(format!("Công việc \"{}\": người phối hợp bị trùng hoặc trùng người phụ trách chính (tối đa 10)", task.title.trim())));
        }
        if task.lead_id.is_none() && !task.collaborator_ids.is_empty() {
            return Err(EventError::Validation(format!("Công việc \"{}\": chọn người phụ trách chính trước khi thêm người phối hợp", task.title.trim())));
        }
        text(&task.description, "Mô tả công việc", 5000)?;
        if task.id.is_some_and(|id| !ids.insert(id)) {
            return Err(EventError::Validation("Một công việc xuất hiện hai lần trong kế hoạch".into()));
        }
        if !matches!(task.priority.as_str(), "low" | "medium" | "high") {
            return Err(EventError::Validation("Mức độ ưu tiên phải là low, medium hoặc high".into()));
        }
        if task.phase_key.as_deref().is_some_and(|key| !keys.contains(key)) {
            return Err(EventError::Validation(format!("Công việc \"{}\" gắn với giai đoạn không có trong kế hoạch", task.title.trim())));
        }
        if task.planned_start_at.zip(task.due_date).is_some_and(|(start, due)| due < start) {
            return Err(EventError::Validation(format!("Công việc \"{}\": thời hạn phải sau thời gian bắt đầu", task.title.trim())));
        }
        validate_resources(&task.planned_resources)?;
    }
    let edges: Vec<(String, Vec<String>)> = input.tasks.iter().filter_map(|t| t.ref_key().map(|k| (k, t.predecessor_keys.clone()))).collect();
    if let Some(cycle) = dependency_cycle(&edges) {
        let title = input.tasks.iter().find(|t| t.ref_key().as_deref() == Some(cycle.as_str())).map(|t| t.title.trim().to_owned()).unwrap_or(cycle);
        return Err(EventError::Validation(format!("Phụ thuộc vòng giữa các công việc (tại \"{title}\") – một công việc không thể vừa trước vừa sau công việc khác")));
    }
    Ok(())
}

/// Tìm phụ thuộc vòng: trả về khóa một công việc nằm trên vòng (None = không có vòng)
pub fn dependency_cycle(edges: &[(String, Vec<String>)]) -> Option<String> {
    use std::collections::HashMap;
    fn visit<'a>(node: &'a str, graph: &HashMap<&'a str, &'a Vec<String>>, state: &mut HashMap<&'a str, u8>) -> Option<String> {
        // 1 = đang trên đường đi, 2 = đã xong
        match state.get(node) {
            Some(1) => return Some(node.to_owned()),
            Some(2) => return None,
            _ => {}
        }
        state.insert(node, 1);
        if let Some(preds) = graph.get(node) {
            for pred in preds.iter() {
                if let Some(found) = visit(pred.as_str(), graph, state) {
                    return Some(found);
                }
            }
        }
        state.insert(node, 2);
        None
    }
    let graph: HashMap<&str, &Vec<String>> = edges.iter().map(|(k, p)| (k.as_str(), p)).collect();
    let mut state: HashMap<&str, u8> = HashMap::new();
    edges.iter().find_map(|(key, _)| visit(key.as_str(), &graph, &mut state))
}

/// Gửi kế hoạch (bước 14): giai đoạn, công việc, người chịu trách nhiệm, thời gian hợp lệ, phụ thuộc không mâu thuẫn
pub fn plan_missing_items(team_size: usize, phases: &[PlanPhase], tasks: &[EventTask]) -> Vec<String> {
    let mut missing = Vec::new();
    if team_size == 0 {
        missing.push("Chưa thiết lập Team dự án".to_owned());
    }
    if phases.is_empty() {
        missing.push("Kế hoạch chưa có giai đoạn".to_owned());
    }
    if tasks.is_empty() {
        missing.push("Kế hoạch chưa có công việc".to_owned());
    }
    for phase in phases {
        if phase.planned_start_at.is_none() || phase.planned_end_at.is_none() {
            missing.push(format!("Giai đoạn \"{}\": thiếu thời gian dự kiến", phase.name));
        }
    }
    for task in tasks {
        let mut gaps = Vec::new();
        if task.phase_id.is_none_or(|id| !phases.iter().any(|phase| phase.id == id)) {
            gaps.push("giai đoạn");
        }
        if task.planned_start_at.is_none() {
            gaps.push("thời gian bắt đầu");
        }
        if task.due_date.is_none() {
            gaps.push("thời hạn hoàn thành");
        }
        if task.planned_resources.is_empty() {
            gaps.push("nguồn lực dự kiến");
        }
        if task.lead_id.is_none() {
            gaps.push("người chịu trách nhiệm chính");
        }
        if !gaps.is_empty() {
            missing.push(format!("Công việc \"{}\": thiếu {}", task.title, gaps.join(", ")));
        }
        for pred in &task.predecessor_ids {
            match tasks.iter().find(|t| t.id == *pred) {
                None => missing.push(format!("Công việc \"{}\": công việc tiền nhiệm không còn trong kế hoạch", task.title)),
                Some(before) if before.due_date.zip(task.planned_start_at).is_some_and(|(due, start)| due > start) => {
                    missing.push(format!("Công việc \"{}\": bắt đầu trước khi công việc tiền nhiệm \"{}\" hoàn thành", task.title, before.title))
                }
                Some(_) => {}
            }
        }
    }
    let edges: Vec<(String, Vec<String>)> = tasks.iter().map(|t| (t.id.to_string(), t.predecessor_ids.iter().map(Uuid::to_string).collect())).collect();
    if dependency_cycle(&edges).is_some() {
        missing.push("Các công việc phụ thuộc vòng lẫn nhau".to_owned());
    }
    missing
}

/// Kế hoạch phải tổ chức đủ những gì đã báo giá: mỗi hạng mục (id, tên) cần ít nhất một công việc.
/// Kế hoạch chưa có công việc nào thì `plan_missing_items` đã báo, không liệt kê lại từng hạng mục.
pub fn uncovered_quotation_items(items: &[(Uuid, String)], tasks: &[EventTask]) -> Vec<String> {
    if tasks.is_empty() {
        return Vec::new();
    }
    items
        .iter()
        .filter(|(id, _)| !tasks.iter().any(|task| task.quotation_item_id == Some(*id)))
        .map(|(_, name)| format!("Hạng mục báo giá \"{name}\": chưa có công việc trong kế hoạch"))
        .collect()
}

/// Cột `event_tasks.phase` (3 pha cũ, vẫn dùng ở màn hình hiện tại) suy từ thời hạn so với thời gian sự kiện
pub fn legacy_phase(due: Option<DateTime<Utc>>, event_start: Option<DateTime<Utc>>, event_end: Option<DateTime<Utc>>) -> &'static str {
    match (due, event_start) {
        (Some(due), Some(start)) if due > event_end.unwrap_or(start) => "after_event",
        (Some(due), Some(start)) if due > start => "during_event",
        _ => "before_event",
    }
}

/// T-309 (5): công việc chỉ thêm lẻ (`POST /events/{id}/tasks`) khi kế hoạch còn là bản nháp – sự kiện "Mới" và kế hoạch
/// chưa có / nháp / bị trả lại. Đã gửi chờ duyệt hoặc đã xác nhận thì không thêm việc ngoài kế hoạch (sửa qua tab Kế hoạch).
pub fn task_creation_allowed(status: &super::EventStatus, plan: Option<&PlanStatus>) -> bool {
    *status == super::EventStatus::New && plan.is_none_or(PlanStatus::editable)
}

/// UC-10: phân công được khi kế hoạch đã xác nhận (Chờ phân công) hoặc khi sự kiện đang triển khai / tạm dừng (giao lại)
pub fn assignment_allowed(status: &super::EventStatus) -> bool {
    use super::EventStatus::*;
    matches!(status, Assigned | InProgress | Paused)
}

/// UC-10 6a: người được giao phải là Nhân viên thực hiện (`event_staff`) đang hoạt động.
/// FAIL-CLOSED: không tra được danh bạ Identity (`None` – chưa cấu hình IDENTITY_INTERNAL_URL) thì từ chối, không bỏ qua kiểm.
pub fn ensure_event_staff(roles: Option<&[String]>) -> Result<(), EventError> {
    ensure_staff_role(roles, "event_staff", "Người được chọn không phải Nhân viên thực hiện đang hoạt động – vui lòng chọn người khác")
}

/// Team dự án: thành viên phải là Nhân viên thực hiện (`event_staff`) đang hoạt động – FAIL-CLOSED
pub fn ensure_staff_role_for_team(roles: Option<&[String]>) -> Result<(), EventError> {
    ensure_staff_role(roles, "event_staff", "Thành viên Team dự án phải là Nhân viên thực hiện đang hoạt động – vui lòng chọn người khác")
}

/// Tạo sự kiện: người phụ trách phải là Quản lý sự kiện (`event_manager`) đang hoạt động – cũng FAIL-CLOSED
pub fn ensure_event_manager(roles: Option<&[String]>) -> Result<(), EventError> {
    ensure_staff_role(roles, "event_manager", "Người được chọn không có chức danh Quản lý sự kiện")
}

/// Kiểm chức danh từ danh bạ Identity; `None` (không tra cứu được) → từ chối thay vì bỏ qua
fn ensure_staff_role(roles: Option<&[String]>, role: &str, wrong_role: &str) -> Result<(), EventError> {
    match roles {
        None => Err(EventError::Validation("Không tra cứu được danh bạ nhân viên nên chưa thể thực hiện – vui lòng thử lại sau hoặc liên hệ quản trị hệ thống".into())),
        Some(roles) if roles.iter().any(|r| r == role) => Ok(()),
        Some(_) => Err(EventError::Validation(wrong_role.into())),
    }
}

/// Kết quả "Hoàn tất phân công" (UC-10 bước 9-10)
#[derive(Clone, Debug)]
pub struct StaffingResult {
    pub event: super::Event,
    /// Nhân viên được giao → số công việc (để thông báo)
    pub assignees: Vec<(Uuid, i64)>,
}

// ---- T-309 (phản biện GĐ3, MINOR M-1..M-3) ----

/// UC-08 11a: thông điệp liệt kê mục còn thiếu (tối đa 20 mục) – dùng chung cho kiểm trước và kiểm lại TRONG giao dịch gửi
pub fn plan_missing_message(missing: &[String]) -> String {
    let shown: Vec<_> = missing.iter().take(20).cloned().collect();
    let more = if missing.len() > shown.len() { format!(" (và {} mục khác)", missing.len() - shown.len()) } else { String::new() };
    format!("Kế hoạch còn thiếu: {}{more}", shown.join("; "))
}

/// M-2: Quản lý chỉ xác nhận / trả lại khi sự kiện CÓ kế hoạch mới nhất đang "Chờ xác nhận"; không có kế hoạch ⇒ 422 rõ ràng
pub fn plan_review_target(latest_status: Option<&str>) -> Result<(), EventError> {
    match latest_status {
        None => Err(EventError::Validation("Sự kiện chưa có kế hoạch để xác nhận – Quản lý sự kiện cần lập và gửi kế hoạch".into())),
        Some(status) if status == PlanStatus::PendingApproval.as_str() => Ok(()),
        Some(_) => Err(EventError::Conflict),
    }
}

/// Công việc sắp bị bỏ khỏi kế hoạch khi lưu nháp
#[derive(Clone, Debug)]
pub struct RemovedTask {
    pub title: String,
    pub status: String,
    pub progress: i16,
}

/// M-3: không bỏ (xóa) công việc đã có tiến độ / đã bắt đầu. Lúc lập kế hoạch, phân công chỉ là bản nháp
/// (chưa ai được thông báo) nên công việc đã giao người nhưng chưa bắt đầu vẫn bỏ được.
pub fn blocked_task_removals(tasks: &[RemovedTask]) -> Vec<String> {
    tasks.iter().filter(|t| t.progress > 0 || !matches!(t.status.as_str(), "todo" | "assigned")).map(|t| t.title.clone()).collect()
}

#[cfg(test)]
mod t309_tests {
    use super::*;

    #[test]
    fn missing_message_caps_at_twenty_items() {
        let missing: Vec<String> = (1..=23).map(|i| format!("Mục {i}")).collect();
        let message = plan_missing_message(&missing);
        assert!(message.starts_with("Kế hoạch còn thiếu: Mục 1; Mục 2"));
        assert!(message.ends_with("Mục 20 (và 3 mục khác)"));
        assert_eq!(plan_missing_message(&["Thiếu giai đoạn".into()]), "Kế hoạch còn thiếu: Thiếu giai đoạn");
    }

    #[test]
    fn review_requires_a_pending_plan() {
        assert!(matches!(plan_review_target(None), Err(EventError::Validation(_))), "plan = None không còn được duyệt ngầm");
        assert_eq!(plan_review_target(Some("pending_approval")), Ok(()));
        assert_eq!(plan_review_target(Some("draft")), Err(EventError::Conflict));
        assert_eq!(plan_review_target(Some("approved")), Err(EventError::Conflict));
    }

    #[test]
    fn assigned_or_started_tasks_are_not_removed_by_draft_save() {
        let task = |title: &str, status: &str, progress: i16, _assigned: bool| RemovedTask { title: title.into(), status: status.into(), progress };
        let blocked = blocked_task_removals(&[
            task("Chưa giao", "todo", 0, false),
            task("Đã giao", "assigned", 0, true),
            task("Có tiến độ", "todo", 10, false),
            task("Đang làm", "in_progress", 0, false),
        ]);
        assert_eq!(blocked, vec!["Có tiến độ", "Đang làm"], "giao người khi lập kế hoạch là nháp – vẫn bỏ được");
        assert!(blocked_task_removals(&[task("x", "todo", 0, false)]).is_empty());
    }
}
