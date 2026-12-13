// Nhóm trạng thái của danh sách Yêu cầu sự kiện – dùng chung cho menu bên trái (mục con xổ xuống) và trang danh sách.
// Nhóm đang xem nằm trên đường dẫn: /app/requests?nhom=<key> (không có = "Tất cả").

export const REQUEST_BUCKETS = {
  all: { label: 'Tất cả', status: '' },
  new: { label: 'Chờ tiếp nhận', status: 'new' },
  consulting: { label: 'Đang liên hệ / lập hồ sơ', status: 'received,consulting,awaiting_customer_update' },
  manager: { label: 'Báo giá & duyệt', status: 'qualified,assigned_to_manager,evaluating,awaiting_quotation,quoted,revision_requested,awaiting_customer,accepted' },
  // "Làm rõ lập báo giá" bước 2: hồ sơ Chờ lập báo giá (gồm Chờ điều chỉnh báo giá – lập phiên bản mới)
  quote: { label: 'Chờ lập báo giá', status: 'awaiting_quotation,revision_requested' },
  // Khách đã đồng ý (báo giá / gói) – Quản lý duyệt hồ sơ
  approve: { label: 'Chờ duyệt hồ sơ', status: 'accepted' },
  closed: { label: 'Đã duyệt / đóng', status: 'approved,event_created,rejected,closed' },
} as const

export type RequestBucket = keyof typeof REQUEST_BUCKETS
export const REQUEST_BUCKET_KEYS = Object.keys(REQUEST_BUCKETS) as RequestBucket[]
export const BUCKET_PARAM = 'nhom'

/** Đọc nhóm từ query string; giá trị lạ → "Tất cả" */
export function bucketFrom(search: URLSearchParams): RequestBucket {
  const value = search.get(BUCKET_PARAM)
  return value && value in REQUEST_BUCKETS ? (value as RequestBucket) : 'all'
}

export const bucketLink = (key: RequestBucket) => (key === 'all' ? '/app/requests' : `/app/requests?${BUCKET_PARAM}=${key}`)
