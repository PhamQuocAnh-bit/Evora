import type { ReactNode } from 'react'
import {
  BarChart3, CalendarDays, Package, CalendarRange, ClipboardList, History, KanbanSquare, LayoutDashboard, ShieldCheck, Tags, Users, UsersRound, Wallet,
} from 'lucide-react'
import type { User } from '../types/models'
import { can, PERM, type Permission } from './permissions'

export interface NavItem {
  to: string
  label: string
  icon: ReactNode
  /** Hiện khi người dùng có ít nhất một quyền trong danh sách (rỗng = mọi nhân viên) */
  perms: Permission[]
  /** Khu vực khác cũng thuộc mục này (mục vẫn sáng khi đang ở đó) */
  covers?: string[]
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
      { to: '/app/events', label: 'Sự kiện', icon: <CalendarRange />, perms: [PERM.REQUEST_VIEW_ALL, PERM.EVENT_SUPERVISE, PERM.EVENT_MANAGE, PERM.TASK_UPDATE], covers: ['/app/requests', '/app/quotations'] },
      { to: '/app/customers', label: 'Khách hàng', icon: <UsersRound />, perms: [PERM.CUSTOMER_VIEW] },
      { to: '/app/packages', label: 'Gói sự kiện', icon: <Package />, perms: [PERM.QUOTATION_MANAGE, PERM.REQUEST_PROCESS, PERM.EVENT_SUPERVISE] },
      { to: '/app/schedule', label: 'Lịch & Gantt', icon: <CalendarDays />, perms: [PERM.EVENT_SUPERVISE, PERM.EVENT_MANAGE] },
      { to: '/app/my-tasks', label: 'Công việc của tôi', icon: <KanbanSquare />, perms: [PERM.TASK_UPDATE] },
      { to: '/app/tasks', label: 'Công việc', icon: <ClipboardList />, perms: [PERM.EVENT_MANAGE, PERM.EVENT_SUPERVISE] },
      // Chỉ Kế toán (xem navFor): người khác xem thanh toán trong tab Tiến độ của từng sự kiện
      { to: '/app/payments', label: 'Thanh toán', icon: <Wallet />, perms: [PERM.PAYMENT_CONFIRM] },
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
      items: group.items.filter((item) => can(user, item.perms) && !(item.to === '/app' && paymentsOnly) && !(item.to === '/app/payments' && !paymentsOnly)),
    }))
    .filter((group) => group.items.length)
}
