// Mã quyền – trùng với bảng `authorities` của Identity Service. Admin bật/tắt quyền cho từng chức danh;
// API trả về `authorities` của người dùng, giao diện chỉ hiện chức năng người dùng có quyền.
import type { RoleCode, User } from '../types/models'

export const PERM = {
  USER_MANAGE: 'user_manage',
  ROLE_MANAGE: 'role_manage',
  STAFF_MANAGE: 'staff_manage',
  CUSTOMER_VIEW: 'customer.view',
  CUSTOMER_LOCK: 'customer.lock',
  /** Tạo / sửa hồ sơ khách hàng */
  CUSTOMER_MANAGE: 'customer.manage',
  /** Danh mục loại sự kiện, dịch vụ, trạng thái */
  CATALOG_MANAGE: 'catalog.manage',
  REQUEST_VIEW_ALL: 'request.view_all',
  REQUEST_CREATE: 'request.create',
  REQUEST_PROCESS: 'request.process',
  REQUEST_EVALUATE: 'request.evaluate',
  QUOTATION_MANAGE: 'quotation.manage',
  QUOTATION_RESPOND: 'quotation.respond',
  EVENT_CREATE: 'event.create',
  EVENT_MANAGE: 'event.manage',
  EVENT_SUPERVISE: 'event.supervise',
  EVENT_REVIEW: 'event.review',
  TASK_UPDATE: 'task.update',
  /** T-402: Kế toán xác nhận / từ chối thanh toán */
  PAYMENT_CONFIRM: 'payment.confirm',
} as const
export type Permission = (typeof PERM)[keyof typeof PERM]

const ALL = Object.values(PERM)

/** Chế độ demo (không có máy chủ): quyền mặc định theo vai trò, giống migration của Identity Service */
const DEFAULT_PERMISSIONS: Record<RoleCode, Permission[]> = {
  ADMIN: ALL,
  MANAGER: [PERM.CUSTOMER_VIEW, PERM.REQUEST_VIEW_ALL, PERM.REQUEST_EVALUATE, PERM.QUOTATION_MANAGE, PERM.EVENT_CREATE, PERM.EVENT_SUPERVISE],
  CSKH: [PERM.CUSTOMER_VIEW, PERM.CUSTOMER_MANAGE, PERM.REQUEST_VIEW_ALL, PERM.REQUEST_CREATE, PERM.REQUEST_PROCESS],
  EVENT_MANAGER: [PERM.REQUEST_VIEW_ALL, PERM.REQUEST_EVALUATE, PERM.QUOTATION_MANAGE, PERM.EVENT_CREATE, PERM.EVENT_MANAGE],
  STAFF: [PERM.TASK_UPDATE],
  CUSTOMER: [PERM.REQUEST_CREATE, PERM.QUOTATION_RESPOND, PERM.EVENT_REVIEW],
}

export function permissionsOf(user: Pick<User, 'role' | 'permissions'>): readonly string[] {
  return user.permissions ?? DEFAULT_PERMISSIONS[user.role] ?? []
}

/** Có ít nhất một trong các quyền (danh sách rỗng = ai đăng nhập cũng được) */
export function can(user: Pick<User, 'role' | 'permissions'> | null | undefined, perms: Permission | readonly Permission[]): boolean {
  if (!user) return false
  const wanted = typeof perms === 'string' ? [perms] : perms
  if (!wanted.length) return true
  const owned = permissionsOf(user)
  return wanted.some((perm) => owned.includes(perm))
}
