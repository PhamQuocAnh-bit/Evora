import type { RoleCode, User } from '../types/models'

export const ROLES: Record<RoleCode, { label: string; short: string; description: string }> = {
  ADMIN: {
    label: 'Quản trị hệ thống',
    short: 'Admin',
    description: 'Quản lý tài khoản, vai trò, danh mục hệ thống và xem báo cáo tổng quan.',
  },
  CSKH: {
    label: 'Sales / CSKH',
    short: 'Sales/CSKH',
    description: 'Tiếp nhận yêu cầu, tạo hồ sơ khách hàng, tư vấn và chuyển yêu cầu cho Quản lý.',
  },
  MANAGER: {
    label: 'Quản lý',
    short: 'Quản lý',
    description: 'Đánh giá yêu cầu, lập báo giá, tạo sự kiện và giao dự án cho Quản lý sự kiện.',
  },
  EVENT_MANAGER: {
    label: 'Quản lý sự kiện',
    short: 'QL sự kiện',
    description: 'Lập kế hoạch, phân công, theo dõi tiến độ, chi phí và tổng kết sự kiện.',
  },
  STAFF: {
    label: 'Nhân viên thực hiện',
    short: 'Nhân viên',
    description: 'Xem công việc được giao, cập nhật tiến độ, minh chứng và báo cáo vấn đề.',
  },
  CUSTOMER: {
    label: 'Khách hàng',
    short: 'Khách hàng',
    description: 'Gửi yêu cầu tổ chức sự kiện, phản hồi báo giá và theo dõi tiến độ sự kiện.',
  },
}

export const ROLE_ORDER: RoleCode[] = ['ADMIN', 'CSKH', 'MANAGER', 'EVENT_MANAGER', 'STAFF', 'CUSTOMER']

// Ma trận quyền hiển thị ở màn Vai trò & phân quyền
export const PERMISSIONS: { group: string; items: { key: string; label: string; roles: RoleCode[] }[] }[] = [
  {
    group: 'Yêu cầu & khách hàng',
    items: [
      { key: 'request.create', label: 'Gửi yêu cầu tổ chức sự kiện', roles: ['CUSTOMER', 'CSKH'] },
      { key: 'request.receive', label: 'Tiếp nhận & tư vấn yêu cầu', roles: ['CSKH'] },
      { key: 'customer.manage', label: 'Quản lý hồ sơ khách hàng', roles: ['CSKH', 'ADMIN'] },
      { key: 'request.evaluate', label: 'Đánh giá yêu cầu', roles: ['MANAGER'] },
    ],
  },
  {
    group: 'Báo giá',
    items: [
      { key: 'quotation.create', label: 'Lập & gửi báo giá', roles: ['MANAGER'] },
      { key: 'quotation.respond', label: 'Phản hồi báo giá', roles: ['CUSTOMER'] },
      { key: 'quotation.view', label: 'Xem lịch sử báo giá', roles: ['MANAGER', 'CSKH', 'ADMIN'] },
    ],
  },
  {
    group: 'Sự kiện & công việc',
    items: [
      { key: 'event.create', label: 'Tạo sự kiện & giao người phụ trách', roles: ['MANAGER'] },
      { key: 'event.plan', label: 'Lập kế hoạch & phân công', roles: ['EVENT_MANAGER'] },
      { key: 'event.approve_plan', label: 'Xác nhận kế hoạch', roles: ['MANAGER'] },
      { key: 'task.update', label: 'Cập nhật tiến độ công việc', roles: ['STAFF'] },
      { key: 'event.cost', label: 'Quản lý chi phí & thanh toán', roles: ['EVENT_MANAGER'] },
      { key: 'event.status', label: 'Quản lý trạng thái sự kiện', roles: ['MANAGER'] },
      { key: 'event.track', label: 'Theo dõi sự kiện (khách hàng)', roles: ['CUSTOMER'] },
    ],
  },
  {
    group: 'Hệ thống',
    items: [
      { key: 'user.manage', label: 'Quản lý tài khoản', roles: ['ADMIN'] },
      { key: 'role.manage', label: 'Quản lý vai trò', roles: ['ADMIN'] },
      { key: 'report.view', label: 'Xem báo cáo tổng quan', roles: ['ADMIN', 'MANAGER'] },
      { key: 'audit.view', label: 'Xem lịch sử thao tác', roles: ['ADMIN'] },
    ],
  },
]

/** Tên chức danh hiển thị. Chức danh ngoài 6 vai trò chuẩn (vd. Kế toán) dùng chung giao diện nhân viên nhưng không phải nhân viên thực hiện. */
export function roleLabel(user: Pick<User, 'role' | 'roles'>): string {
  if (user.role === 'STAFF' && user.roles?.length && !user.roles.includes('event_staff')) return user.roles.includes('accountant') ? 'Kế toán' : 'Nhân viên'
  return ROLES[user.role].label
}

/** Tài khoản nhận được công việc sự kiện – Kế toán cũng thuộc nhóm STAFF trên giao diện nhưng máy chủ không cho giao việc */
export const canBeAssigned = (u: Pick<User, 'role' | 'roles' | 'status'>) => (u.roles ? u.roles.includes('event_staff') : u.role === 'STAFF') && u.status === 'ACTIVE'
