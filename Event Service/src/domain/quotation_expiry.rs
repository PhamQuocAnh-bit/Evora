//! UC-06 luồng 7a – báo giá hết hiệu lực (T-004).
//!
//! Luật thuần (không phụ thuộc database) để adapter PostgreSQL và unit test dùng chung:
//! - "Hôm nay" tính theo giờ Việt Nam (UTC+7, không có giờ mùa hè) – không phụ thuộc múi giờ máy chủ.
//! - Báo giá `sent` hết hiệu lực khi `valid_until` < hôm nay (còn hiệu lực hết ngày `valid_until`).
//! - Chỉ báo giá **mới nhất** của hồ sơ, khi hồ sơ đang `awaiting_customer`, mới đưa hồ sơ về `awaiting_quotation`.

use chrono::{DateTime, Duration, NaiveDate, Utc};
use uuid::Uuid;

use super::RequestStatus;

/// Lý do ghi vào `status_histories` (actor NULL = hệ thống)
pub const QUOTATION_EXPIRED_NOTE: &str = "Báo giá hết hiệu lực";

/// Ngày hiện tại theo giờ Việt Nam
pub fn vietnam_today(now: DateTime<Utc>) -> NaiveDate {
    (now + Duration::hours(7)).date_naive()
}

/// Báo giá đã quá thời hạn hiệu lực (còn hiệu lực đến hết ngày `valid_until`)
pub fn is_past_validity(valid_until: Option<NaiveDate>, today: NaiveDate) -> bool {
    valid_until.is_some_and(|date| date < today)
}

/// Khi báo giá hết hạn, hồ sơ chuyển sang trạng thái nào (None = giữ nguyên)
pub fn request_after_expiry(is_latest_version: bool, request_status: &RequestStatus) -> Option<RequestStatus> {
    (is_latest_version && *request_status == RequestStatus::AwaitingCustomer).then_some(RequestStatus::AwaitingQuotation)
}

/// Phạm vi quét báo giá hết hạn
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ExpireScope {
    /// Job nền: tối đa `limit` báo giá mỗi lượt
    All { limit: i64 },
    /// Trước thao tác báo giá của một hồ sơ
    Request(Uuid),
    /// Trước khi khách phản hồi một báo giá
    Quotation(Uuid),
    /// T-309 (4): danh sách hồ sơ đang trả về (GET /requests/related)
    Requests(Vec<Uuid>),
}

/// Kết quả một báo giá vừa được đánh dấu hết hạn – để tầng application gửi thông báo sau khi commit
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExpiredQuotation {
    pub quotation_id: Uuid,
    pub request_id: Uuid,
    pub quotation_code: String,
    pub created_by: Uuid,
    /// Hồ sơ đã được đưa về "Chờ lập báo giá"
    pub request_moved: bool,
    pub assigned_manager_id: Option<Uuid>,
    pub received_by: Option<Uuid>,
}
