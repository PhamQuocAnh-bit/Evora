import type {
  CostType, EventStatus, Feasibility, IssueSeverity, PaymentStatus, Priority,
  QuotationStatus, RequestSource, RequestStatus, TaskPhase, TaskStatus, UserStatus,
} from '../types/models'

export type Tone = 'gray' | 'blue' | 'indigo' | 'violet' | 'amber' | 'orange' | 'green' | 'red' | 'teal'
export interface StatusMeta { label: string; tone: Tone }

export const REQUEST_STATUS: Record<RequestStatus, StatusMeta> = {
  NEW: { label: 'Chờ tiếp nhận', tone: 'blue' },
  // Đã tiếp nhận nhưng chưa chắc liên hệ được khách hàng
  RECEIVED: { label: 'Đang liên hệ', tone: 'indigo' },
  // Đã liên hệ được khách hàng, Sales/CSKH đang lập / hoàn thiện hồ sơ
  CONSULTING: { label: 'Đang lập hồ sơ', tone: 'violet' },
  QUALIFIED: { label: 'Chờ đánh giá', tone: 'amber' },
  EVALUATING: { label: 'Đang đánh giá', tone: 'amber' },
  AWAITING_CUSTOMER_UPDATE: { label: 'Chờ KH xác nhận/cập nhật', tone: 'orange' },
  EVALUATED: { label: 'Chờ lập báo giá', tone: 'orange' },
  QUOTED: { label: 'Chờ phản hồi báo giá', tone: 'teal' },
  // 06/12/2026: khách đồng ý (báo giá / gói) ⇒ Quản lý duyệt hồ sơ ⇒ tạo sự kiện
  AWAITING_APPROVAL: { label: 'Chờ duyệt hồ sơ', tone: 'amber' },
  APPROVED: { label: 'Đã duyệt – chờ tạo sự kiện', tone: 'green' },
  EVENT_CREATED: { label: 'Đã tạo sự kiện', tone: 'green' },
  REJECTED: { label: 'Từ chối', tone: 'red' },
  CANCELLED: { label: 'Đã hủy', tone: 'gray' },
}

export const QUOTATION_STATUS: Record<QuotationStatus, StatusMeta> = {
  DRAFT: { label: 'Nháp', tone: 'gray' },
  SENT: { label: 'Chờ phản hồi', tone: 'blue' },
  ACCEPTED: { label: 'Đã đồng ý', tone: 'green' },
  REVISION_REQUESTED: { label: 'Yêu cầu điều chỉnh', tone: 'amber' },
  REJECTED: { label: 'Từ chối', tone: 'red' },
  EXPIRED: { label: 'Hết hiệu lực', tone: 'gray' },
}

export const EVENT_STATUS: Record<EventStatus, StatusMeta> = {
  WAITING_PLAN: { label: 'Chờ lập kế hoạch', tone: 'gray' },
  PLANNING: { label: 'Đang lập kế hoạch', tone: 'violet' },
  PLAN_REVIEW: { label: 'Chờ xác nhận kế hoạch', tone: 'amber' },
  // UC-10: kế hoạch đã xác nhận, đang phân công nhân viên → Hoàn tất phân công
  ASSIGNED: { label: 'Chờ phân công', tone: 'violet' },
  STAFFED: { label: 'Đã phân công', tone: 'indigo' },
  IN_PROGRESS: { label: 'Đang thực hiện', tone: 'blue' },
  PAUSED: { label: 'Tạm dừng', tone: 'orange' },
  COMPLETED: { label: 'Hoàn thành', tone: 'green' },
  CANCELLED: { label: 'Đã hủy', tone: 'red' },
}

export const TASK_STATUS: Record<TaskStatus, StatusMeta> = {
  TODO: { label: 'Chưa phân công', tone: 'gray' },
  ASSIGNED: { label: 'Chưa thực hiện', tone: 'indigo' },
  IN_PROGRESS: { label: 'Đang thực hiện', tone: 'blue' },
  REVIEW: { label: 'Chờ xác nhận', tone: 'amber' },
  ISSUE: { label: 'Gặp vấn đề', tone: 'red' },
  DONE: { label: 'Hoàn thành', tone: 'green' },
}

export const TASK_PHASE: Record<TaskPhase, string> = {
  BEFORE_EVENT: 'Trước sự kiện',
  DURING_EVENT: 'Trong sự kiện',
  AFTER_EVENT: 'Sau sự kiện',
}

export const PRIORITY: Record<Priority, StatusMeta> = {
  LOW: { label: 'Thấp', tone: 'gray' },
  MEDIUM: { label: 'Trung bình', tone: 'amber' },
  HIGH: { label: 'Cao', tone: 'red' },
}

export const FEASIBILITY: Record<Feasibility, StatusMeta> = {
  FEASIBLE: { label: 'Khả thi', tone: 'green' },
  NEED_MORE_INFO: { label: 'Cần bổ sung thông tin', tone: 'amber' },
  NOT_FEASIBLE: { label: 'Không khả thi', tone: 'red' },
}

export const COST_TYPE: Record<CostType, StatusMeta> = {
  ESTIMATED: { label: 'Dự toán', tone: 'indigo' },
  ACTUAL: { label: 'Thực tế', tone: 'blue' },
  EXTRA: { label: 'Phát sinh', tone: 'orange' },
}

export const PAYMENT_STATUS: Record<PaymentStatus, StatusMeta> = {
  PENDING: { label: 'Chờ thanh toán', tone: 'amber' },
  PAID: { label: 'Đã thanh toán', tone: 'green' },
  OVERDUE: { label: 'Quá hạn', tone: 'red' },
}

export const SEVERITY: Record<IssueSeverity, StatusMeta> = {
  LOW: { label: 'Thấp', tone: 'gray' },
  MEDIUM: { label: 'Trung bình', tone: 'amber' },
  HIGH: { label: 'Cao', tone: 'orange' },
  CRITICAL: { label: 'Nghiêm trọng', tone: 'red' },
}

export const ISSUE_STATUS: Record<'OPEN' | 'IN_PROGRESS' | 'RESOLVED', StatusMeta> = {
  OPEN: { label: 'Mới ghi nhận', tone: 'red' },
  IN_PROGRESS: { label: 'Đang xử lý', tone: 'amber' },
  RESOLVED: { label: 'Đã xử lý', tone: 'green' },
}

export const USER_STATUS: Record<UserStatus, StatusMeta> = {
  ACTIVE: { label: 'Hoạt động', tone: 'green' },
  INACTIVE: { label: 'Chưa kích hoạt', tone: 'gray' },
  LOCKED: { label: 'Đã khóa', tone: 'red' },
}

export const REQUEST_SOURCE: Record<RequestSource, string> = {
  WEBSITE: 'Website',
  PHONE: 'Điện thoại',
  EMAIL: 'Email',
  FANPAGE: 'Fanpage',
  DIRECT: 'Trực tiếp',
}

// GĐ6: khớp với mẫu báo giá theo loại sự kiện (event_templates) – chọn "Khác…" để nhập loại khác
export const EVENT_TYPES = [
  'Hội nghị - Hội thảo',
  'Tiệc tất niên / Year End Party',
  'Gala dinner / Tiệc tri ân',
  'Lễ khai trương / Khánh thành',
  'Ra mắt sản phẩm',
  'Triển lãm - Hội chợ',
  'Team building',
  'Lễ kỷ niệm thành lập',
  'Tiệc cưới',
  'Sự kiện âm nhạc',
]

/** Nhóm dịch vụ của gói sự kiện – Admin sửa ở Quản trị > Danh mục */
export const SERVICE_GROUPS = ['Địa điểm', 'Trang trí', 'Âm thanh ánh sáng', 'Sân khấu', 'MC', 'Nghệ sĩ biểu diễn', 'Ẩm thực', 'Truyền thông', 'Quà tặng', 'Hậu cần']

export const COST_CATEGORIES = [
  'Địa điểm', 'Âm thanh - Ánh sáng', 'Sân khấu - Trang trí', 'Ẩm thực',
  'Nhân sự', 'MC - Nghệ sĩ', 'In ấn - Quà tặng', 'Vận chuyển', 'Khác',
]
