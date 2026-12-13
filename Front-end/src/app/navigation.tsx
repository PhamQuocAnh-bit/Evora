import type { ReactNode } from 'react'
import {
  BarChart3, CalendarDays, Package, CalendarRange, ClipboardList, FileText, History, Inbox, KanbanSquare, LayoutDashboard, ShieldCheck, Tags, Users, UsersRound, Wallet,
} from 'lucide-react'
import type { RoleCode, User } from '../types/models'
import { can, PERM, type Permission } from './permissions'
import { bucketLink, REQUEST_BUCKET_KEYS, REQUEST_BUCKETS } from './requestBuckets'

export interface NavItem {
  to: string
  label: string
  icon: ReactNode
  /** Hiện khi người dùng có ít nhất một quyền trong danh sách (rỗng = mọi nhân viên) */
  perms: Permission[]
  /** Nhãn riêng cho một số vai trò (vd. quản lý sự kiện thấy "Sự kiện phụ trách") */
  labelFor?: Partial<Record<RoleCode, string>>
  /** Mục con xổ xuống (vd. nhóm trạng thái của Yêu cầu sự kiện); `key` so với ?nhom= để tô mục đang chọn */
  children?: { key: string; label: string; to: string }[]
}

export interface NavGroup { title: string; items: NavItem[] }

export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Tổng quan',
    items: [{ to: '/app', label: 'Dashboard', icon: <LayoutDashboard />, perms: [] }],
  },
  {
    title: 'Nghiệp vụ',
    items: [
      { to: '/app/requests', label: 'Yêu cầu sự kiện', icon: <Inbox />, perms: [PERM.REQUEST_VIEW_ALL], labelFor: { CUSTOMER: 'Yêu cầu của tôi' },
        children: REQUEST_BUCKET_KEYS.map((key) => ({ key, label: REQUEST_BUCKETS[key].label, to: bucketLink(key) })) },
      { to: '/app/customers', label: 'Khách hàng', icon: <UsersRound />, perms: [PERM.CUSTOMER_VIEW] },
      { to: '/app/packages', label: 'Gói sự kiện', icon: <Package />, perms: [PERM.QUOTATION_MANAGE, PERM.REQUEST_PROCESS, PERM.EVENT_SUPERVISE] },
      { to: '/app/quotations', label: 'Báo giá', icon: <FileText />, perms: [PERM.REQUEST_VIEW_ALL, PERM.QUOTATION_MANAGE], labelFor: { CUSTOMER: 'Báo giá của tôi' } },
      { to: '/app/events', label: 'Sự kiện', icon: <CalendarRange />, perms: [PERM.EVENT_SUPERVISE, PERM.EVENT_MANAGE, PERM.TASK_UPDATE], labelFor: { CUSTOMER: 'Sự kiện của tôi', EVENT_MANAGER: 'Sự kiện phụ trách' } },
      { to: '/app/schedule', label: 'Lịch & Gantt', icon: <CalendarDays />, perms: [PERM.EVENT_SUPERVISE, PERM.EVENT_MANAGE] },
      { to: '/app/my-tasks', label: 'Công việc của tôi', icon: <KanbanSquare />, perms: [PERM.TASK_UPDATE] },
      { to: '/app/tasks', label: 'Công việc', icon: <ClipboardList />, perms: [PERM.EVENT_MANAGE, PERM.EVENT_SUPERVISE] },
      { to: '/app/payments', label: 'Thanh toán', icon: <Wallet />, perms: [PERM.PAYMENT_CONFIRM, PERM.EVENT_SUPERVISE] },
      { to: '/app/history', label: 'Lịch sử sự kiện', icon: <History />, perms: [PERM.EVENT_SUPERVISE, PERM.EVENT_MANAGE] },
    ],
  },
  {
    title: 'Quản trị',
    items: [
      { to: '/app/reports', label: 'Báo cáo', icon: <BarChart3 />, perms: [PERM.EVENT_SUPERVISE] },
      { to: '/app/admin/users', label: 'Tài khoản', icon: <Users />, perms: [PERM.USER_MANAGE] },
      { to: '/app/admin/roles', label: 'Chức danh & phân quyền', icon: <ShieldCheck />, perms: [PERM.ROLE_MANAGE] },
      { to: '/app/admin/catalogs', label: 'Danh mục', icon: <Tags />, perms: [PERM.CATALOG_MANAGE] },
      { to: '/app/admin/audit', label: 'Lịch sử thao tác', icon: <History />, perms: [PERM.USER_MANAGE] },
    ],
  },
]

/** Menu chỉ gồm chức năng người dùng có quyền */
export function navFor(user: User): NavGroup[] {
  // Kế toán: Dashboard chuyển thẳng sang màn thanh toán nên không hiện trong menu
  const paymentsOnly = user.role === 'STAFF' && can(user, PERM.PAYMENT_CONFIRM) && !can(user, PERM.TASK_UPDATE)
  return NAV_GROUPS
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => can(user, item.perms) && !(item.to === '/app' && paymentsOnly)).map((item) => ({ ...item, label: item.labelFor?.[user.role] ?? item.label })),
    }))
    .filter((group) => group.items.length)
}
