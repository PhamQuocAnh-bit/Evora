import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import { createBrowserRouter, Navigate } from 'react-router'
import { AppLayout } from '../components/layout/AppLayout'
import { PortalLayout } from '../components/layout/PortalLayout'
import { PublicLayout } from '../components/layout/PublicLayout'
import { GuestOnly, NotFound, RequireCustomer, RequirePermission, RequireStaff, RouteError } from './guards'
import { PERM, type Permission } from './permissions'

// Tải theo màn hình để giảm dung lượng lần đầu
function page<T extends Record<string, ComponentType>>(loader: () => Promise<T>, name: keyof T): LazyExoticComponent<ComponentType> {
  return lazy(() => loader().then((module) => ({ default: module[name] })))
}

const HomePage = page(() => import('../screens/public/HomePage'), 'HomePage')
const LoginPage = page(() => import('../screens/auth/LoginPage'), 'LoginPage')
const StaffLoginPage = page(() => import('../screens/auth/StaffLoginPage'), 'StaffLoginPage')
const RegisterPage = page(() => import('../screens/auth/RegisterPage'), 'RegisterPage')
const ForgotPasswordPage = page(() => import('../screens/auth/ForgotPasswordPage'), 'ForgotPasswordPage')

const PortalHomePage = page(() => import('../screens/portal/PortalHomePage'), 'PortalHomePage')
const PortalEventsPage = page(() => import('../screens/portal/PortalEventsPage'), 'PortalEventsPage')
const PortalEventPage = page(() => import('../screens/portal/PortalEventPage'), 'PortalEventPage')
const PortalRequestsPage = page(() => import('../screens/portal/PortalListsPages'), 'PortalRequestsPage')
const PortalNewRequestPage = page(() => import('../screens/portal/PortalListsPages'), 'PortalNewRequestPage')
const PortalQuotesPage = page(() => import('../screens/portal/PortalListsPages'), 'PortalQuotesPage')
const PortalQuotePage = page(() => import('../screens/portal/PortalQuotePage'), 'PortalQuotePage')

const DashboardPage = page(() => import('../screens/dashboard/DashboardPage'), 'DashboardPage')
const RequestListPage = page(() => import('../screens/requests/RequestListPage'), 'RequestListPage')
const RequestCreatePage = page(() => import('../screens/requests/RequestCreatePage'), 'RequestCreatePage')
const RequestDetailPage = page(() => import('../screens/requests/RequestDetailPage'), 'RequestDetailPage')
const CustomerListPage = page(() => import('../screens/customers/CustomerListPage'), 'CustomerListPage')
const QuotationListPage = page(() => import('../screens/quotations/QuotationListPage'), 'QuotationListPage')
const QuotationEditorPage = page(() => import('../screens/quotations/QuotationEditorPage'), 'QuotationEditorPage')
const QuotationDetailPage = page(() => import('../screens/quotations/QuotationDetailPage'), 'QuotationDetailPage')
const EventListPage = page(() => import('../screens/events/EventListPage'), 'EventListPage')
const EventDetailPage = page(() => import('../screens/events/EventDetailPage'), 'EventDetailPage')
const MyTasksPage = page(() => import('../screens/tasks/MyTasksPage'), 'MyTasksPage')
const AllTasksPage = page(() => import('../screens/tasks/AllTasksPage'), 'AllTasksPage')
const SchedulePage = page(() => import('../screens/schedule/SchedulePage'), 'SchedulePage')
const ReportsPage = page(() => import('../screens/reports/ReportsPage'), 'ReportsPage')
const PaymentQueuePage = page(() => import('../screens/payments/PaymentQueuePage'), 'PaymentQueuePage')
const UsersPage = page(() => import('../screens/admin/UsersPage'), 'UsersPage')
const RolesPage = page(() => import('../screens/admin/RolesPage'), 'RolesPage')
const CatalogsPage = page(() => import('../screens/admin/CatalogsPage'), 'CatalogsPage')
const AuditPage = page(() => import('../screens/admin/AuditPage'), 'AuditPage')
const HistoryPage = page(() => import('../screens/history/HistoryPage'), 'HistoryPage')
const PackagesPage = page(() => import('../screens/packages/PackagesPage'), 'PackagesPage')
const PackageEditorPage = page(() => import('../screens/packages/PackageEditorPage'), 'PackageEditorPage')
const ProfilePage = page(() => import('../screens/account/ProfilePage'), 'ProfilePage')

function guard(perms: Permission[], Component: ComponentType) {
  return function Guarded() {
    return <RequirePermission perms={perms}><Component /></RequirePermission>
  }
}

function guest(Component: ComponentType) {
  return function Guest() {
    return <GuestOnly><Component /></GuestOnly>
  }
}

function StaffArea() {
  return <RequireStaff><AppLayout /></RequireStaff>
}

function CustomerArea() {
  return <RequireCustomer><PortalLayout /></RequireCustomer>
}

// Trang sự kiện: người giám sát, người quản lý sự kiện hoặc nhân viên được giao việc
const EVENT_PERMS: Permission[] = [PERM.EVENT_SUPERVISE, PERM.EVENT_MANAGE, PERM.TASK_UPDATE]

export const router = createBrowserRouter([{ ErrorBoundary: RouteError, children: [
  {
    Component: PublicLayout,
    children: [
      { index: true, Component: HomePage },
      // UC-01 2a: chưa đăng nhập ⇒ cổng khách hàng yêu cầu đăng nhập rồi đưa trở lại biểu mẫu
      { path: 'gui-yeu-cau', element: <Navigate to="/khach-hang/yeu-cau/moi" replace /> },
    ],
  },
  // Đăng nhập khách hàng và đăng nhập nội bộ là hai cổng riêng
  { path: 'dang-nhap', Component: guest(LoginPage) },
  { path: 'noi-bo/dang-nhap', Component: guest(StaffLoginPage) },
  { path: 'dang-ky', Component: guest(RegisterPage) },
  { path: 'quen-mat-khau', Component: guest(ForgotPasswordPage) },
  {
    path: 'khach-hang',
    Component: CustomerArea,
    children: [
      { index: true, Component: PortalHomePage },
      { path: 'su-kien', Component: PortalEventsPage },
      { path: 'su-kien/:id', Component: PortalEventPage },
      { path: 'yeu-cau', Component: PortalRequestsPage },
      { path: 'yeu-cau/moi', Component: PortalNewRequestPage },
      { path: 'bao-gia', Component: PortalQuotesPage },
      { path: 'bao-gia/:id', Component: PortalQuotePage },
      { path: 'ho-so', Component: ProfilePage },
      { path: '*', Component: NotFound },
    ],
  },
  {
    path: 'app',
    Component: StaffArea,
    children: [
      { index: true, Component: DashboardPage },
      { path: 'requests', Component: guard([PERM.REQUEST_VIEW_ALL], RequestListPage) },
      { path: 'requests/new', Component: guard([PERM.REQUEST_PROCESS], RequestCreatePage) },
      { path: 'requests/:id', Component: guard([PERM.REQUEST_VIEW_ALL], RequestDetailPage) },
      { path: 'customers', Component: guard([PERM.CUSTOMER_VIEW], CustomerListPage) },
      { path: 'quotations', Component: guard([PERM.REQUEST_VIEW_ALL, PERM.QUOTATION_MANAGE], QuotationListPage) },
      { path: 'quotations/new', Component: guard([PERM.QUOTATION_MANAGE], QuotationEditorPage) },
      { path: 'quotations/:id/edit', Component: guard([PERM.QUOTATION_MANAGE], QuotationEditorPage) },
      { path: 'quotations/:id', Component: guard([PERM.REQUEST_VIEW_ALL, PERM.QUOTATION_MANAGE], QuotationDetailPage) },
      { path: 'events', Component: guard(EVENT_PERMS, EventListPage) },
      { path: 'events/:id', Component: guard(EVENT_PERMS, EventDetailPage) },
      { path: 'my-tasks', Component: guard([PERM.TASK_UPDATE], MyTasksPage) },
      { path: 'tasks', Component: guard([PERM.EVENT_MANAGE, PERM.EVENT_SUPERVISE], AllTasksPage) },
      // GĐ6: lịch + Gantt cho Quản lý tổng quát (QLSK: sự kiện mình phụ trách)
      { path: 'schedule', Component: guard([PERM.EVENT_SUPERVISE, PERM.EVENT_MANAGE], SchedulePage) },
      { path: 'reports', Component: guard([PERM.EVENT_SUPERVISE], ReportsPage) },
      { path: 'history', Component: guard([PERM.EVENT_SUPERVISE, PERM.EVENT_MANAGE], HistoryPage) },
      { path: 'packages', Component: guard([PERM.QUOTATION_MANAGE, PERM.REQUEST_PROCESS, PERM.EVENT_SUPERVISE], PackagesPage) },
      { path: 'packages/new', Component: guard([PERM.QUOTATION_MANAGE], PackageEditorPage) },
      { path: 'packages/:id', Component: guard([PERM.QUOTATION_MANAGE, PERM.REQUEST_PROCESS, PERM.EVENT_SUPERVISE], PackageEditorPage) },
      { path: 'payments', Component: guard([PERM.PAYMENT_CONFIRM, PERM.EVENT_SUPERVISE], PaymentQueuePage) },
      { path: 'admin/users', Component: guard([PERM.USER_MANAGE], UsersPage) },
      { path: 'admin/roles', Component: guard([PERM.ROLE_MANAGE], RolesPage) },
      { path: 'admin/catalogs', Component: guard([PERM.CATALOG_MANAGE], CatalogsPage) },
      { path: 'admin/audit', Component: guard([PERM.USER_MANAGE], AuditPage) },
      { path: 'profile', Component: ProfilePage },
      { path: '*', Component: NotFound },
    ],
  },
  { path: '*', Component: NotFound },
] }])
