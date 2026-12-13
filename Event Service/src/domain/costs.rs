//! T-401 / UC-13: dự toán theo hạng mục (ERD A.35) + khoản chi thực tế (đủ thông tin, minh chứng, duyệt).
//! PM chốt 21/11/2026: Q-T401-1 minh chứng từ báo cáo của chính công việc; Q-T401-2 actual / extra bắt buộc công việc;
//! Q-T401-3 nhân viên ghi ⇒ chờ duyệt, chỉ khoản đã duyệt tính vào thực chi; Q-T401-4 hạng mục phát sinh từ yêu cầu thay đổi.
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{EventError, FinanceCheck};

pub const PAYMENT_METHODS: [&str; 5] = ["cash", "bank_transfer", "card", "e_wallet", "other"];
pub const MSG_NEED_EVIDENCE: &str = "Vui lòng bổ sung minh chứng cho khoản chi.";
pub const MSG_NO_REPORT: &str = "Chưa có minh chứng cho khoản chi: công việc chưa có báo cáo nào – cần tải minh chứng (hóa đơn, chứng từ) vào Báo cáo công việc trước";

/// Thông tin khoản chi UC-13 bước 8–11 (dùng chung cho `POST /tasks/{id}/costs`, `POST /events/{id}/costs`, `PUT /costs/{id}`)
#[derive(Clone, Debug, Default, Deserialize)]
pub struct CostDetail {
    #[serde(default)]
    pub paid_at: Option<NaiveDate>,
    #[serde(default)]
    pub payment_method: Option<String>,
    #[serde(default)]
    pub payee: Option<String>,
    /// Báo cáo công việc (task_progress_updates) chứa tệp minh chứng
    #[serde(default)]
    pub evidence_report_id: Option<Uuid>,
    #[serde(default)]
    pub evidence_file_id: Option<Uuid>,
    #[serde(default)]
    pub cost_estimate_item_id: Option<Uuid>,
    /// 17a3: client gửi lại cùng khóa ⇒ trả bản ghi cũ, không tạo trùng
    #[serde(default)]
    pub idempotency_key: Option<Uuid>,
}

/// Khoản chi đã kiểm, sẵn sàng ghi
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CleanCost {
    pub task_id: Uuid,
    pub cost_name: String,
    pub cost_type: String,
    pub amount: i64,
    pub note: Option<String>,
    pub paid_at: NaiveDate,
    pub payment_method: String,
    pub payee: Option<String>,
    pub evidence_report_id: Uuid,
    pub evidence_file_id: Uuid,
    pub cost_estimate_item_id: Option<Uuid>,
    pub idempotency_key: Option<Uuid>,
}

fn trimmed(value: Option<&str>, max: usize) -> Option<String> {
    value.map(|v| v.trim().chars().take(max).collect::<String>()).filter(|v| !v.is_empty())
}

/// 8a / 8b / 11a: kiểm đủ trường bắt buộc (liệt kê trường thiếu), số tiền > 0, ngày chi không ở tương lai, có minh chứng.
/// `today`: ngày hiện tại theo giờ Việt Nam.
#[allow(clippy::too_many_arguments)]
pub fn validate_cost(
    task_id: Uuid,
    cost_name: &str,
    cost_type: Option<&str>,
    amount: i64,
    note: Option<&str>,
    d: &CostDetail,
    today: NaiveDate,
) -> Result<CleanCost, EventError> {
    let cost_name = trimmed(Some(cost_name), 200);
    let method = trimmed(d.payment_method.as_deref(), 20);
    let mut missing = Vec::new();
    if cost_name.is_none() {
        missing.push("Nội dung khoản chi");
    }
    if d.paid_at.is_none() {
        missing.push("Ngày chi");
    }
    if method.is_none() {
        missing.push("Phương thức thanh toán");
    }
    if !missing.is_empty() {
        return Err(EventError::Validation(format!("Thiếu thông tin bắt buộc: {}", missing.join(", "))));
    }
    if amount <= 0 {
        return Err(EventError::Validation("Số tiền thực tế phải lớn hơn 0".into()));
    }
    if amount > super::CHANGE_COST_LIMIT {
        return Err(EventError::Validation("Số tiền thực tế vượt giới hạn cho phép".into()));
    }
    let method = method.unwrap_or_default();
    if !PAYMENT_METHODS.contains(&method.as_str()) {
        return Err(EventError::Validation("Phương thức thanh toán không hợp lệ".into()));
    }
    let cost_type = cost_type.map(str::trim).filter(|t| !t.is_empty()).unwrap_or("actual");
    if !matches!(cost_type, "actual" | "extra") {
        return Err(EventError::Validation("Loại khoản chi phải là thực tế hoặc phát sinh".into()));
    }
    let paid_at = d.paid_at.unwrap_or(today);
    if paid_at > today {
        return Err(EventError::Validation("Ngày chi không được ở tương lai".into()));
    }
    let (Some(evidence_report_id), Some(evidence_file_id)) = (d.evidence_report_id, d.evidence_file_id) else {
        return Err(EventError::Validation(MSG_NEED_EVIDENCE.into()));
    };
    Ok(CleanCost {
        task_id,
        cost_name: cost_name.unwrap_or_default(),
        cost_type: cost_type.to_owned(),
        amount,
        note: trimmed(note, 1000),
        paid_at,
        payment_method: method,
        payee: trimmed(d.payee.as_deref(), 200),
        evidence_report_id,
        evidence_file_id,
        cost_estimate_item_id: d.cost_estimate_item_id,
        idempotency_key: d.idempotency_key,
    })
}

/// Tệp minh chứng hợp lệ: đang hoạt động và được gắn với đúng báo cáo của công việc
pub fn evidence_matches(file_status: &str, links: &[(String, Uuid)], report_id: Uuid) -> bool {
    file_status == "active" && links.iter().any(|(kind, id)| kind == "task_progress" && *id == report_id)
}

#[derive(Clone, Debug, Deserialize)]
pub struct CostReview {
    /// approve · reject
    pub decision: String,
    #[serde(default)]
    pub reason: Option<String>,
}

/// QLSK gán / bỏ gán hạng mục dự toán cho khoản chi (khoản chi của nhân viên thường chưa có hạng mục)
#[derive(Clone, Debug, Deserialize)]
pub struct CostItemAssign {
    #[serde(default)]
    pub cost_estimate_item_id: Option<Uuid>,
}

/// Nhân viên sửa khoản chi bị từ chối / đang chờ rồi gửi lại
#[derive(Clone, Debug, Deserialize)]
pub struct CostResubmit {
    pub cost_name: String,
    pub amount: i64,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub cost_type: Option<String>,
    #[serde(flatten)]
    pub detail: CostDetail,
}

// ------------------------------------------------------------------ dự toán theo hạng mục

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct CostEstimateItem {
    pub id: Uuid,
    pub event_id: Uuid,
    pub quotation_item_id: Option<Uuid>,
    pub parent_id: Option<Uuid>,
    pub name: String,
    pub category: Option<String>,
    pub estimated_amount: i64,
    pub is_extra: bool,
    pub change_request_id: Option<Uuid>,
    pub sort_order: i32,
    pub created_by: Uuid,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// Một dòng báo cáo: hạng mục + thực chi đã duyệt + chờ duyệt (của riêng dòng)
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct EstimateLine {
    #[serde(flatten)]
    pub item: CostEstimateItem,
    pub actual: i64,
    pub pending: i64,
    pub cost_count: i64,
    /// Hạng mục cha: gộp cả hạng mục con (7a4)
    pub rollup_estimate: i64,
    pub rollup_actual: i64,
    /// Chênh lệch = dự toán − thực tế (âm ⇒ vượt dự toán), theo số đã gộp
    pub variance: i64,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct PhaseCost {
    pub phase_id: Option<Uuid>,
    pub name: String,
    pub actual: i64,
    pub pending: i64,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct CostEstimateView {
    pub event_id: Uuid,
    pub contract_net: i64,
    pub estimate_total: i64,
    pub actual_total: i64,
    pub pending_total: i64,
    pub pending_count: i64,
    pub variance: i64,
    /// Thực chi đã duyệt chưa gắn hạng mục dự toán
    pub unassigned_actual: i64,
    pub planned: FinanceCheck,
    pub actual: FinanceCheck,
    pub items: Vec<EstimateLine>,
    pub phases: Vec<PhaseCost>,
}

/// Thực chi theo hạng mục (đọc từ CSDL): (item_id, actual đã duyệt, chờ duyệt, số khoản)
pub type ItemSpend = (Uuid, i64, i64, i64);

/// Gộp số liệu theo hạng mục; hạng mục cha cộng thêm hạng mục con trực tiếp
pub fn estimate_lines(items: Vec<CostEstimateItem>, spend: &[ItemSpend]) -> Vec<EstimateLine> {
    let own = |id: Uuid| spend.iter().find(|s| s.0 == id).map(|s| (s.1, s.2, s.3)).unwrap_or((0, 0, 0));
    let mut lines: Vec<EstimateLine> = items
        .iter()
        .map(|item| {
            let (actual, pending, cost_count) = own(item.id);
            EstimateLine { item: item.clone(), actual, pending, cost_count, rollup_estimate: item.estimated_amount, rollup_actual: actual, variance: 0 }
        })
        .collect();
    for i in 0..lines.len() {
        let id = lines[i].item.id;
        let (estimate, actual) = lines
            .iter()
            .filter(|l| l.item.parent_id == Some(id))
            .fold((0, 0), |(e, a), l| (e + l.item.estimated_amount, a + l.actual));
        lines[i].rollup_estimate += estimate;
        lines[i].rollup_actual += actual;
    }
    for line in &mut lines {
        line.variance = line.rollup_estimate - line.rollup_actual;
    }
    lines
}

#[derive(Clone, Debug, Deserialize)]
pub struct NewEstimateItem {
    pub name: String,
    #[serde(default)]
    pub estimated_amount: i64,
    /// 7a4: thêm vào hạng mục đã có (con) hoặc độc lập (bỏ trống)
    #[serde(default)]
    pub parent_id: Option<Uuid>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct EstimateItemUpdate {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub estimated_amount: Option<i64>,
}

pub fn clean_estimate_amount(amount: i64) -> Result<i64, EventError> {
    if !(0..=super::CHANGE_COST_LIMIT).contains(&amount) {
        return Err(EventError::Validation("Số tiền dự toán phải từ 0 đến giới hạn cho phép".into()));
    }
    Ok(amount)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn detail() -> CostDetail {
        CostDetail {
            paid_at: NaiveDate::from_ymd_opt(2026, 11, 20),
            payment_method: Some("bank_transfer".into()),
            evidence_report_id: Some(Uuid::from_u128(1)),
            evidence_file_id: Some(Uuid::from_u128(2)),
            ..CostDetail::default()
        }
    }
    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 11, 21).unwrap()
    }

    #[test]
    fn cost_requires_fields_amount_date_and_evidence() {
        let t = Uuid::nil();
        let ok = validate_cost(t, " Thuê loa ", None, 5_000_000, Some(" "), &detail(), today()).unwrap();
        assert_eq!((ok.cost_name.as_str(), ok.cost_type.as_str(), ok.note), ("Thuê loa", "actual", None));

        let empty = CostDetail::default();
        let Err(EventError::Validation(m)) = validate_cost(t, "", None, 1, None, &empty, today()) else { panic!() };
        assert!(m.contains("Nội dung") && m.contains("Ngày chi") && m.contains("Phương thức"), "{m}");
        assert!(matches!(validate_cost(t, "x", None, 0, None, &detail(), today()), Err(EventError::Validation(m)) if m.contains("lớn hơn 0")));
        let future = CostDetail { paid_at: NaiveDate::from_ymd_opt(2026, 11, 22), ..detail() };
        assert!(validate_cost(t, "x", None, 1, None, &future, today()).is_err());
        let bad = CostDetail { payment_method: Some("crypto".into()), ..detail() };
        assert!(validate_cost(t, "x", None, 1, None, &bad, today()).is_err());
        assert!(validate_cost(t, "x", Some("estimated"), 1, None, &detail(), today()).is_err());
        let no_file = CostDetail { evidence_file_id: None, ..detail() };
        assert!(matches!(validate_cost(t, "x", None, 1, None, &no_file, today()), Err(EventError::Validation(m)) if m == MSG_NEED_EVIDENCE));
    }

    #[test]
    fn evidence_must_be_active_and_attached_to_that_report() {
        let report = Uuid::from_u128(7);
        let links = vec![("task_progress".to_owned(), report)];
        assert!(evidence_matches("active", &links, report));
        assert!(!evidence_matches("deleted", &links, report));
        assert!(!evidence_matches("active", &links, Uuid::from_u128(8)));
        assert!(!evidence_matches("active", &[("event_document".to_owned(), report)], report));
    }

    #[test]
    fn parent_rolls_up_children() {
        let item = |id: u128, parent: Option<u128>, amount: i64| CostEstimateItem {
            id: Uuid::from_u128(id),
            event_id: Uuid::nil(),
            quotation_item_id: None,
            parent_id: parent.map(Uuid::from_u128),
            name: format!("i{id}"),
            category: None,
            estimated_amount: amount,
            is_extra: parent.is_some(),
            change_request_id: None,
            sort_order: 0,
            created_by: Uuid::nil(),
            created_at: Utc::now(),
            updated_at: Utc::now(),
        };
        let lines = estimate_lines(vec![item(1, None, 100), item(2, Some(1), 20), item(3, None, 50)], &[(Uuid::from_u128(1), 90, 5, 2), (Uuid::from_u128(2), 40, 0, 1)]);
        assert_eq!((lines[0].rollup_estimate, lines[0].rollup_actual, lines[0].variance), (120, 130, -10));
        assert_eq!((lines[1].variance, lines[2].variance, lines[2].actual), (-20, 50, 0));
    }
}
