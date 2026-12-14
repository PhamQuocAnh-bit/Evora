//! FR-30 / T-701: báo cáo tổng quan – số liệu tổng hợp ở database.

use chrono::{DateTime, Datelike, Duration, NaiveDate, TimeZone, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::EventError;

#[derive(Clone, Debug, Deserialize)]
pub struct OverviewQuery {
    /// Ngày bắt đầu (gồm), mặc định ngày 1 của tháng cách đây 5 tháng (6 tháng gần nhất)
    pub from: Option<NaiveDate>,
    /// Ngày kết thúc (gồm), mặc định hôm nay
    pub to: Option<NaiveDate>,
}

/// Khoảng thời gian đã chuẩn hóa: [start, end) theo giờ Việt Nam
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ReportRange {
    pub from: NaiveDate,
    pub to: NaiveDate,
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
    /// Chỉ sự kiện do người này phụ trách (QLSK); None = toàn bộ (Quản lý / Admin)
    pub owner: Option<Uuid>,
}

fn vn_midnight(day: NaiveDate) -> DateTime<Utc> {
    Utc.from_utc_datetime(&day.and_hms_opt(0, 0, 0).expect("midnight")) - Duration::hours(7)
}

impl OverviewQuery {
    pub fn range(&self, today: NaiveDate, owner: Option<Uuid>) -> Result<ReportRange, EventError> {
        let to = self.to.unwrap_or(today);
        let default_from = {
            let (mut year, mut month) = (to.year(), to.month() as i32 - 5);
            if month <= 0 {
                month += 12;
                year -= 1;
            }
            NaiveDate::from_ymd_opt(year, month as u32, 1).expect("valid month")
        };
        let from = self.from.unwrap_or(default_from);
        if from > to {
            return Err(EventError::Validation("Ngày bắt đầu phải trước ngày kết thúc".into()));
        }
        if (to - from).num_days() > 366 * 3 {
            return Err(EventError::Validation("Khoảng thời gian tối đa 3 năm".into()));
        }
        Ok(ReportRange { from, to, start: vn_midnight(from), end: vn_midnight(to + Duration::days(1)), owner })
    }
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct StatusCount {
    pub status: String,
    pub count: i64,
}

#[derive(Clone, Debug, Serialize, Default, PartialEq)]
pub struct MonthPoint {
    /// YYYY-MM
    pub month: String,
    pub requests: i64,
    pub quotations: i64,
    pub events: i64,
    pub revenue: i64,
}

#[derive(Clone, Debug, Serialize, Default)]
pub struct ReportOverview {
    pub from: Option<NaiveDate>,
    pub to: Option<NaiveDate>,
    /// "all" (Quản lý / Admin) hoặc "own" (QLSK – chỉ sự kiện mình phụ trách)
    pub scope: String,
    /// Hiện tại (không phụ thuộc khoảng thời gian): việc đang chờ
    pub new_requests: i64,
    pub quotations_awaiting: i64,
    pub events_active: i64,
    pub plans_awaiting: i64,
    /// Trong khoảng thời gian
    pub requests_by_status: Vec<StatusCount>,
    pub quotations_by_status: Vec<StatusCount>,
    pub events_by_status: Vec<StatusCount>,
    /// Phễu: hồ sơ → đã gửi báo giá → khách đồng ý → đã tạo sự kiện
    pub funnel_requests: i64,
    pub funnel_quoted: i64,
    pub funnel_accepted: i64,
    pub funnel_events: i64,
    /// Tỷ lệ chốt = báo giá được đồng ý / (đồng ý + từ chối + hết hạn), 0..1
    pub win_rate: f64,
    pub revenue: i64,
    pub actual_cost: i64,
    pub profit: i64,
    pub monthly: Vec<MonthPoint>,
}

/// T-703: "Hoạt động gần đây" `GET /reports/activity?limit=&offset=` (mặc định 20, tối đa 100).
/// Trang "Lịch sử sự kiện": lọc thêm `entity_type`, `q` (tìm trong tên đối tượng / ghi chú), `from`/`to` (ngày, giờ Việt Nam).
#[derive(Clone, Debug, Default, Deserialize)]
pub struct ActivityQuery {
    pub limit: Option<i64>,
    pub offset: Option<i64>,
    /// Chỉ lịch sử của một hồ sơ: yêu cầu, báo giá, sự kiện, kế hoạch, công việc, thanh toán, vấn đề
    #[serde(default)]
    pub request_id: Option<Uuid>,
    #[serde(default)]
    pub entity_type: Option<String>,
    #[serde(default)]
    pub q: Option<String>,
    #[serde(default)]
    pub from: Option<chrono::NaiveDate>,
    #[serde(default)]
    pub to: Option<chrono::NaiveDate>,
}

/// Bộ lọc lịch sử đã kiểm tra; mốc thời gian quy về UTC theo giờ Việt Nam (to = hết ngày)
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ActivityFilter {
    pub request_id: Option<Uuid>,
    pub entity_type: Option<String>,
    pub q: Option<String>,
    pub from: Option<chrono::DateTime<chrono::Utc>>,
    pub to: Option<chrono::DateTime<chrono::Utc>>,
}

pub const ACTIVITY_ENTITY_TYPES: [&str; 7] = ["event_request", "quotation", "event", "event_plan", "task", "payment_installment", "issue"];

impl ActivityQuery {
    pub const DEFAULT_LIMIT: i64 = 20;
    pub const MAX_LIMIT: i64 = 100;
    /// (limit, offset) đã kiểm tra
    pub fn page(&self) -> Result<(i64, i64), EventError> {
        let limit = self.limit.unwrap_or(Self::DEFAULT_LIMIT);
        let offset = self.offset.unwrap_or(0);
        if !(1..=Self::MAX_LIMIT).contains(&limit) {
            return Err(EventError::Validation(format!("limit phải từ 1 đến {}", Self::MAX_LIMIT)));
        }
        if offset < 0 {
            return Err(EventError::Validation("offset không được âm".into()));
        }
        Ok((limit, offset))
    }

    pub fn filter(&self) -> Result<ActivityFilter, EventError> {
        let entity_type = self.entity_type.as_deref().map(str::trim).filter(|t| !t.is_empty()).map(str::to_owned);
        if entity_type.as_deref().is_some_and(|t| !ACTIVITY_ENTITY_TYPES.contains(&t)) {
            return Err(EventError::Validation("Loại đối tượng không hợp lệ".into()));
        }
        let q = self.q.as_deref().map(str::trim).filter(|t| !t.is_empty()).map(str::to_owned);
        if q.as_ref().is_some_and(|t| t.chars().count() > 100) {
            return Err(EventError::Validation("Từ khóa tối đa 100 ký tự".into()));
        }
        if self.from.zip(self.to).is_some_and(|(from, to)| from > to) {
            return Err(EventError::Validation("Ngày bắt đầu phải trước ngày kết thúc".into()));
        }
        let vn = chrono::FixedOffset::east_opt(7 * 3600).expect("UTC+7");
        let at = |d: chrono::NaiveDate| d.and_hms_opt(0, 0, 0).and_then(|t| t.and_local_timezone(vn).single()).map(|t| t.with_timezone(&chrono::Utc));
        Ok(ActivityFilter { request_id: self.request_id, entity_type, q, from: self.from.and_then(at), to: self.to.and_then(|d| d.succ_opt()).and_then(at) })
    }
}

/// Một dòng lịch sử trạng thái (`status_histories`) kèm nhãn đối tượng để hiển thị
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct ActivityItem {
    pub id: Uuid,
    /// event_request | quotation | event | event_plan | task
    pub entity_type: String,
    pub entity_id: Uuid,
    /// Tên / mã dễ đọc: loại sự kiện – người yêu cầu, mã báo giá, tên sự kiện, tên công việc
    pub entity_label: Option<String>,
    /// Hồ sơ gốc (hồ sơ, báo giá) – để dựng mã hồ sơ và đường dẫn
    pub request_id: Option<Uuid>,
    /// Sự kiện liên quan (sự kiện, kế hoạch, công việc)
    pub event_id: Option<Uuid>,
    pub old_status: Option<String>,
    pub new_status: String,
    pub note: Option<String>,
    /// NULL = hệ thống (vd. job hết hạn báo giá)
    pub actor_id: Option<Uuid>,
    pub created_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Serialize)]
pub struct ActivityPage {
    pub items: Vec<ActivityItem>,
    pub total: i64,
    pub limit: i64,
    pub offset: i64,
    /// "all" (Quản lý / Admin) hoặc "own" (QLSK)
    pub scope: String,
}

/// Tỷ lệ chốt báo giá trên các báo giá đã có kết quả
pub fn win_rate(by_status: &[StatusCount]) -> f64 {
    let count = |status: &str| by_status.iter().find(|s| s.status == status).map_or(0, |s| s.count);
    let decided = count("accepted") + count("rejected") + count("expired");
    if decided == 0 { 0.0 } else { count("accepted") as f64 / decided as f64 }
}
