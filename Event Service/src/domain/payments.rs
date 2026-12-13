//! T-402 / UC-14: theo dõi và ghi nhận thanh toán của khách (PM chốt Q-T402-1..6, 21/11/2026).
//! Đợt thanh toán (ERD A.36) + các lần ghi nhận (`payment_records`): QLSK ghi ⇒ chờ Kế toán xác nhận ⇒ đã thu / cần kiểm tra.
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{EventError, StatusHistory, PAYMENT_METHODS};

pub const PLAN_MAX_INSTALLMENTS: usize = 20;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Installment {
    pub id: Uuid,
    pub event_id: Uuid,
    pub installment_no: i16,
    pub name: String,
    pub amount: i64,
    pub due_date: NaiveDate,
    /// pending · submitted · confirmed · rejected ("Cần kiểm tra") · overdue
    pub status: String,
    pub paid_amount: i64,
    pub paid_at: Option<DateTime<Utc>>,
    pub confirmed_by: Option<Uuid>,
    pub reject_reason: Option<String>,
    pub change_request_id: Option<Uuid>,
    pub customer_proof_at: Option<DateTime<Utc>>,
    pub customer_proof_file_id: Option<Uuid>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct PaymentRecord {
    pub id: Uuid,
    pub installment_id: Uuid,
    pub event_id: Uuid,
    pub amount: i64,
    pub paid_at: NaiveDate,
    pub payment_method: String,
    pub note: Option<String>,
    pub evidence_file_id: Uuid,
    /// submitted · confirmed · rejected
    pub status: String,
    pub received_amount: Option<i64>,
    pub reject_reason: Option<String>,
    pub recorded_by: Uuid,
    pub confirmed_by: Option<Uuid>,
    pub confirmed_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Serialize)]
pub struct InstallmentView {
    #[serde(flatten)]
    pub installment: Installment,
    /// Đang chờ Kế toán xác nhận
    pub submitted_amount: i64,
    pub remaining: i64,
    pub records: Vec<PaymentRecord>,
    /// 3a5: kết quả trao đổi với khách (nội bộ)
    pub notes: Vec<StatusHistory>,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct PlanSuggestion {
    pub name: String,
    pub percent: i64,
    pub amount: i64,
}

#[derive(Clone, Debug, Serialize)]
pub struct PaymentView {
    pub event_id: Uuid,
    pub event_name: String,
    /// Tổng thanh toán của báo giá đã chấp nhận (gồm VAT)
    pub quotation_total: i64,
    /// Tổng chi phí phát sinh của các yêu cầu thay đổi đã chấp nhận
    pub change_total: i64,
    pub required_total: i64,
    pub scheduled_total: i64,
    pub paid_total: i64,
    pub submitted_total: i64,
    pub remaining: i64,
    pub overdue_count: i64,
    /// Điều kiện thanh toán ghi trên báo giá (chữ) + gợi ý chia đợt theo các "NN%"
    pub payment_schedule: Option<String>,
    pub suggestion: Vec<PlanSuggestion>,
    pub installments: Vec<InstallmentView>,
}

impl PaymentView {
    /// Khách: không thấy ghi chú nội bộ, lý do từ chối / số thực nhận của Kế toán, người ghi
    pub fn for_customer(mut self) -> Self {
        for i in &mut self.installments {
            i.notes.clear();
            i.installment.reject_reason = None;
            i.installment.confirmed_by = None;
            for r in &mut i.records {
                r.reject_reason = None;
                r.received_amount = None;
                r.confirmed_by = None;
                r.recorded_by = Uuid::nil();
                r.note = None;
            }
        }
        self
    }
}

#[derive(Clone, Debug, Deserialize)]
pub struct PlanLine {
    #[serde(default)]
    pub id: Option<Uuid>,
    pub name: String,
    pub amount: i64,
    pub due_date: NaiveDate,
    /// Đợt phát sinh gắn yêu cầu thay đổi đã chấp nhận
    #[serde(default)]
    pub change_request_id: Option<Uuid>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct SetPaymentPlan {
    pub installments: Vec<PlanLine>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct NewPayment {
    #[serde(default)]
    pub amount: i64,
    #[serde(default)]
    pub paid_at: Option<NaiveDate>,
    #[serde(default)]
    pub payment_method: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub evidence_file_id: Option<Uuid>,
    #[serde(default)]
    pub idempotency_key: Option<Uuid>,
}

/// Bản ghi đã kiểm, sẵn sàng lưu
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CleanPayment {
    pub amount: i64,
    pub paid_at: NaiveDate,
    pub payment_method: String,
    pub note: Option<String>,
    pub evidence_file_id: Uuid,
    pub idempotency_key: Option<Uuid>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct RejectPayment {
    #[serde(default)]
    pub reason: Option<String>,
    /// 12b: số tiền thực nhận (khi không khớp)
    #[serde(default)]
    pub received_amount: Option<i64>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct CustomerProof {
    pub file_id: Uuid,
}

#[derive(Clone, Debug, Deserialize)]
pub struct InstallmentNote {
    pub note: String,
}

/// Hàng đợi Kế toán: khoản chờ xác nhận + sự kiện / đợt
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct PendingPayment {
    #[serde(flatten)]
    pub record: PaymentRecord,
    pub event_name: String,
    pub event_code: String,
    pub installment_no: i16,
    pub installment_name: String,
    pub installment_amount: i64,
}

/// Đợt quá hạn chưa báo (job)
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OverdueInstallment {
    pub id: Uuid,
    pub event_id: Uuid,
    pub event_name: String,
    pub event_manager_id: Uuid,
    pub customer_user_id: Option<Uuid>,
    pub name: String,
    pub amount: i64,
    pub paid_amount: i64,
    pub due_date: NaiveDate,
}

/// Trạng thái đợt suy ra từ số liệu (gọi lại sau mỗi thay đổi)
pub fn installment_status(amount: i64, confirmed: i64, has_submitted: bool, last_rejected: bool, due: NaiveDate, today: NaiveDate) -> &'static str {
    if confirmed >= amount {
        "confirmed"
    } else if has_submitted {
        "submitted"
    } else if last_rejected {
        "rejected"
    } else if due < today {
        "overdue"
    } else {
        "pending"
    }
}

fn trimmed(value: Option<&str>, max: usize) -> Option<String> {
    value.map(|v| v.trim().chars().take(max).collect::<String>()).filter(|v| !v.is_empty())
}

/// Kế hoạch: mỗi đợt có tên, số tiền > 0, hạn; tổng = phải thu (Q-T402-1), sai lệch ⇒ chi tiết chênh lệch
pub fn validate_plan(lines: &[PlanLine], required: i64) -> Result<Vec<PlanLine>, EventError> {
    if lines.is_empty() || lines.len() > PLAN_MAX_INSTALLMENTS {
        return Err(EventError::Validation(format!("Kế hoạch phải có từ 1 đến {PLAN_MAX_INSTALLMENTS} đợt thanh toán")));
    }
    let mut out = Vec::with_capacity(lines.len());
    for (i, line) in lines.iter().enumerate() {
        let name = trimmed(Some(&line.name), 150).ok_or_else(|| EventError::Validation(format!("Đợt {}: thiếu tên đợt", i + 1)))?;
        if line.amount <= 0 || line.amount > super::CHANGE_COST_LIMIT {
            return Err(EventError::Validation(format!("Đợt {}: số tiền phải lớn hơn 0", i + 1)));
        }
        out.push(PlanLine { name, ..line.clone() });
    }
    let total: i64 = out.iter().map(|l| l.amount).sum();
    if total != required {
        return Err(EventError::Validation(format!(
            "Tổng các đợt {} khác số phải thu {} (báo giá gồm VAT + phát sinh đã chấp nhận) – chênh lệch {}",
            super::vnd(total),
            super::vnd(required),
            super::vnd(total - required)
        )));
    }
    Ok(out)
}

/// 7a: liệt kê trường thiếu; số tiền > 0; ngày thanh toán không ở tương lai; phương thức hợp lệ; chứng từ bắt buộc (bước 7–8)
pub fn validate_payment(input: &NewPayment, today: NaiveDate) -> Result<CleanPayment, EventError> {
    let method = trimmed(input.payment_method.as_deref(), 20);
    let mut missing = Vec::new();
    if input.amount == 0 {
        missing.push("Số tiền");
    }
    if input.paid_at.is_none() {
        missing.push("Ngày thanh toán");
    }
    if method.is_none() {
        missing.push("Phương thức thanh toán");
    }
    if input.evidence_file_id.is_none() {
        missing.push("Chứng từ thanh toán");
    }
    if !missing.is_empty() {
        return Err(EventError::Validation(format!("Thiếu thông tin bắt buộc: {}", missing.join(", "))));
    }
    if input.amount <= 0 || input.amount > super::CHANGE_COST_LIMIT {
        return Err(EventError::Validation("Số tiền thanh toán phải lớn hơn 0".into()));
    }
    let method = method.unwrap_or_default();
    if !PAYMENT_METHODS.contains(&method.as_str()) {
        return Err(EventError::Validation("Phương thức thanh toán không hợp lệ".into()));
    }
    let paid_at = input.paid_at.unwrap_or(today);
    if paid_at > today {
        return Err(EventError::Validation("Ngày thanh toán không được ở tương lai".into()));
    }
    Ok(CleanPayment {
        amount: input.amount,
        paid_at,
        payment_method: method,
        note: trimmed(input.note.as_deref(), 1000),
        evidence_file_id: input.evidence_file_id.unwrap_or_default(),
        idempotency_key: input.idempotency_key,
    })
}

/// Gợi ý chia đợt từ điều kiện thanh toán dạng chữ ("Cọc 40% khi ký, 60% sau sự kiện"): mỗi "NN%" một đợt,
/// đợt cuối nhận phần làm tròn; tổng % ≠ 100 ⇒ không gợi ý
pub fn suggest_plan(schedule: Option<&str>, total: i64) -> Vec<PlanSuggestion> {
    let Some(text) = schedule else { return Vec::new() };
    let mut out = Vec::new();
    for part in text.split([',', ';', '\n', '+']) {
        let chars: Vec<char> = part.chars().collect();
        let Some(pos) = chars.iter().position(|c| *c == '%') else { continue };
        let digits: String = chars[..pos].iter().rev().take_while(|c| c.is_ascii_digit()).collect::<Vec<_>>().into_iter().rev().collect();
        let Ok(percent) = digits.parse::<i64>() else { continue };
        let name: String = part.trim().chars().take(150).collect();
        out.push(PlanSuggestion { name, percent, amount: 0 });
    }
    if out.is_empty() || out.iter().map(|s| s.percent).sum::<i64>() != 100 {
        return Vec::new();
    }
    let mut allotted = 0;
    let last = out.len() - 1;
    for (i, s) in out.iter_mut().enumerate() {
        s.amount = if i == last { total - allotted } else { ((total as i128 * s.percent as i128) / 100) as i64 };
        allotted += s.amount;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 11, day).unwrap()
    }

    #[test]
    fn status_follows_money_and_due_date() {
        assert_eq!(installment_status(100, 100, false, false, d(1), d(21)), "confirmed");
        assert_eq!(installment_status(100, 40, true, true, d(1), d(21)), "submitted");
        assert_eq!(installment_status(100, 40, false, true, d(30), d(21)), "rejected");
        assert_eq!(installment_status(100, 40, false, false, d(20), d(21)), "overdue");
        assert_eq!(installment_status(100, 0, false, false, d(21), d(21)), "pending");
    }

    #[test]
    fn plan_total_must_match_required() {
        let line = |amount| PlanLine { id: None, name: " Đặt cọc ".into(), amount, due_date: d(25), change_request_id: None };
        assert_eq!(validate_plan(&[line(40), line(60)], 100).unwrap()[0].name, "Đặt cọc");
        let Err(EventError::Validation(m)) = validate_plan(&[line(40), line(50)], 100) else { panic!() };
        assert!(m.contains("chênh lệch -10 ₫"), "{m}");
        assert!(validate_plan(&[line(0), line(100)], 100).is_err());
        assert!(validate_plan(&[], 0).is_err());
    }

    #[test]
    fn payment_requires_fields_and_evidence() {
        let ok = NewPayment { amount: 5, paid_at: Some(d(20)), payment_method: Some("cash".into()), note: None, evidence_file_id: Some(Uuid::nil()), idempotency_key: None };
        assert_eq!(validate_payment(&ok, d(21)).unwrap().amount, 5);
        let empty = NewPayment { amount: 0, paid_at: None, payment_method: None, note: None, evidence_file_id: None, idempotency_key: None };
        let Err(EventError::Validation(m)) = validate_payment(&empty, d(21)) else { panic!() };
        assert!(m.contains("Số tiền") && m.contains("Chứng từ"), "{m}");
        assert!(validate_payment(&NewPayment { paid_at: Some(d(22)), ..ok.clone() }, d(21)).is_err());
        assert!(validate_payment(&NewPayment { amount: -1, ..ok.clone() }, d(21)).is_err());
    }

    #[test]
    fn suggestion_splits_by_percent() {
        let s = suggest_plan(Some("Cọc 40% khi ký, 60% sau sự kiện"), 108_000_001);
        assert_eq!(s.iter().map(|x| (x.percent, x.amount)).collect::<Vec<_>>(), vec![(40, 43_200_000), (60, 64_800_001)]);
        assert!(suggest_plan(Some("Thanh toán một lần"), 10).is_empty());
        assert!(suggest_plan(Some("Cọc 30%, 30%"), 10).is_empty());
    }
}
