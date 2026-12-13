import type { EventStatus, RequestStatus, Role, TaskStatus } from './types'

export const roleLabels: Record<Role, string> = {
  admin: 'Quản trị viên', sales: 'Sales', cskh: 'Chăm sóc khách hàng',
  event_manager: 'Quản lý sự kiện', event_staff: 'Nhân viên thực hiện', customer: 'Khách hàng',
}

export const requestLabels: Record<RequestStatus, string> = {
  new: 'Mới gửi', received: 'Đã tiếp nhận', consulting: 'Đang tư vấn', qualified: 'Đã xác nhận nhu cầu',
  assigned_to_manager: 'Đã chuyển quản lý', quoted: 'Đã lập báo giá', awaiting_customer: 'Chờ khách phản hồi',
  accepted: 'Đã chấp nhận', event_created: 'Đã tạo sự kiện', revision_requested: 'Cần chỉnh sửa',
  rejected: 'Đã từ chối', closed: 'Đã đóng',
}

export const eventLabels: Record<EventStatus, string> = {
  new: 'Mới tạo', planning: 'Đang lập kế hoạch', assigned: 'Đã phân công',
  in_progress: 'Đang triển khai', completed: 'Hoàn thành', cancelled: 'Đã hủy',
}

export const taskLabels: Record<TaskStatus, string> = {
  todo: 'Cần làm', assigned: 'Đã giao', in_progress: 'Đang thực hiện', issue: 'Có vấn đề', done: 'Hoàn thành',
}

export const quoteLabels = {
  draft: 'Bản nháp', sent: 'Đã gửi', accepted: 'Đã chấp nhận',
  revision_requested: 'Cần chỉnh sửa', rejected: 'Đã từ chối', expired: 'Hết hạn',
}

export const formatMoney = (amount?: number | null) => amount == null ? 'Chưa cập nhật' : `${new Intl.NumberFormat('vi-VN').format(amount)} đ`
export const formatDate = (value?: string | null) => value ? new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(value)) : 'Chưa xác định'
export const formatShortDate = (value?: string | null) => value ? new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: 'short' }).format(new Date(value)) : 'Chưa rõ'
export const initials = (name: string) => name.split(' ').filter(Boolean).slice(-2).map((part) => part[0]).join('').toUpperCase()

export function statusTone(status: string) {
  if (['completed', 'done', 'accepted', 'event_created', 'qualified'].includes(status)) return 'success'
  if (['new', 'draft', 'todo'].includes(status)) return 'neutral'
  if (['rejected', 'cancelled', 'expired', 'issue'].includes(status)) return 'danger'
  if (['revision_requested', 'awaiting_customer'].includes(status)) return 'warning'
  return 'info'
}
