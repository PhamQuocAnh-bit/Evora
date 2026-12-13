import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { ShieldAlert } from 'lucide-react'
import { FullPageLoader } from '../components/layout/PageSkeleton'
import { Button, ButtonLink } from '../components/ui/Button'
import { useStore } from '../data/store'
import type { RoleCode, User } from '../types/models'
import { can, type Permission } from './permissions'

/** Trang chủ sau đăng nhập: khách hàng vào cổng khách hàng, nhân viên vào hệ thống nội bộ */
export function homePath(user: Pick<User, 'role'>) {
  return user.role === 'CUSTOMER' ? '/khach-hang' : '/app'
}

/** Hệ thống nội bộ: chỉ nhân viên; khách hàng được chuyển sang cổng khách hàng */
export function RequireStaff({ children }: { children: ReactNode }) {
  const { user, ready } = useStore()
  const location = useLocation()
  // Chế độ API: chờ khôi phục phiên từ refresh token trước khi quyết định chuyển hướng
  if (!ready) return <FullPageLoader />
  if (!user) return <Navigate to="/noi-bo/dang-nhap" replace state={{ from: location.pathname + location.search }} />
  if (user.role === 'CUSTOMER') return <Navigate to="/khach-hang" replace />
  return <>{children}</>
}

/** Cổng khách hàng: chỉ tài khoản khách hàng */
export function RequireCustomer({ children }: { children: ReactNode }) {
  const { user, ready } = useStore()
  const location = useLocation()
  // Chế độ API: chờ khôi phục phiên từ refresh token trước khi quyết định chuyển hướng
  if (!ready) return <FullPageLoader />
  if (!user) return <Navigate to="/dang-nhap" replace state={{ from: location.pathname + location.search }} />
  if (user.role !== 'CUSTOMER') return <Navigate to="/app" replace />
  return <>{children}</>
}

export function RequireRole({ roles, children }: { roles: RoleCode[]; children: ReactNode }) {
  const { user } = useStore()
  if (!user || !roles.includes(user.role)) return <Forbidden />
  return <>{children}</>
}

/** Chỉ mở trang khi người dùng có ít nhất một quyền trong danh sách (quyền do admin gán cho chức danh) */
export function RequirePermission({ perms, children }: { perms: Permission[]; children: ReactNode }) {
  const { user } = useStore()
  if (!can(user, perms)) return <Forbidden />
  return <>{children}</>
}

export function GuestOnly({ children }: { children: ReactNode }) {
  const { user, ready } = useStore()
  // Chế độ API: chờ khôi phục phiên từ refresh token trước khi quyết định chuyển hướng
  if (!ready) return <FullPageLoader />
  if (user) return <Navigate to={homePath(user)} replace />
  return <>{children}</>
}

export function Forbidden() {
  return (
    <div className="flex flex-col items-center justify-center py-24 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-amber-100 text-amber-600"><ShieldAlert className="size-7" /></span>
      <h1 className="mt-5 text-lg font-semibold text-slate-900">Bạn không có quyền truy cập</h1>
      <p className="mt-1 max-w-md text-sm text-slate-500">Chức danh của bạn chưa được cấp quyền dùng chức năng này. Liên hệ quản trị viên nếu bạn cần được cấp quyền.</p>
      <ButtonLink to="/app" variant="secondary" className="mt-6">Về Dashboard</ButtonLink>
    </div>
  )
}

/** Hiển thị khi một màn hình không tải được (mất mạng, phiên bản mới vừa triển khai...) */
export function RouteError() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-red-100 text-red-600"><ShieldAlert className="size-7" /></span>
      <h1 className="mt-5 text-xl font-semibold text-slate-900">Không tải được trang</h1>
      <p className="mt-2 max-w-md text-sm text-slate-500">Kết nối có thể bị gián đoạn hoặc hệ thống vừa được cập nhật. Vui lòng tải lại trang.</p>
      <div className="mt-6 flex gap-2">
        <Button onClick={() => window.location.reload()}>Tải lại trang</Button>
        <ButtonLink to="/" variant="secondary">Về trang chủ</ButtonLink>
      </div>
    </div>
  )
}

export function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <p className="text-brand-gradient text-6xl font-bold">404</p>
      <h1 className="mt-3 text-2xl font-semibold text-slate-900">Không tìm thấy trang</h1>
      <p className="mt-2 text-sm text-slate-500">Đường dẫn không tồn tại hoặc dữ liệu đã bị xóa.</p>
      <ButtonLink to="/"  className="mt-6">Về trang chủ</ButtonLink>
    </div>
  )
}
