import { Suspense, useEffect } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { Bell, CalendarHeart, FileText, Globe, Home, Inbox, LogOut, Package, Plus, User as UserIcon } from 'lucide-react'
import { BRAND } from '../../constants/brand'
import { useCurrentUser, useStore } from '../../data/store'
import { useNotifications } from '../../data/api/useNotifications'
import { cn, relative } from '../../utils/format'
import { ButtonLink } from '../ui/Button'
import { Avatar } from '../ui/Card'
import { Dropdown } from '../ui/Dropdown'
import { Logo } from './Logo'
import { PageSkeleton } from './PageSkeleton'

const NAV = [
  { to: '/khach-hang', label: 'Tổng quan', icon: <Home />, end: true },
  { to: '/khach-hang/goi', label: 'Gói có sẵn', icon: <Package /> },
  { to: '/khach-hang/su-kien', label: 'Sự kiện', icon: <CalendarHeart /> },
  { to: '/khach-hang/yeu-cau', label: 'Yêu cầu', icon: <Inbox /> },
  { to: '/khach-hang/bao-gia', label: 'Báo giá', icon: <FileText /> },
]

/** Khung giao diện cổng khách hàng – tách biệt với hệ thống nội bộ */
export function PortalLayout() {
  const { logout } = useStore()
  const user = useCurrentUser()
  const navigate = useNavigate()
  const location = useLocation()
  const { items: notifications, unread, markRead } = useNotifications((role) => role === 'CUSTOMER')

  useEffect(() => { window.scrollTo({ top: 0 }) }, [location.pathname])

  return (
    <div className="min-h-screen bg-[#faf9fd] pb-20 lg:pb-0">
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6 lg:px-8">
          {/* Logo về trang chủ website: đã đăng nhập vẫn xem được trang chủ */}
          <Logo to="/" />
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Cổng khách hàng">
            <NavLink to="/" end className="rounded-full px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900">Trang chủ</NavLink>
            {NAV.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => cn('rounded-full px-4 py-2 text-sm font-medium transition', isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900')}>
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ButtonLink to="/khach-hang/yeu-cau/moi" size="sm" icon={<Plus className="hidden! sm:inline-flex! size-4" />} className="rounded-full! bg-brand-gradient! px-4 shadow-md shadow-fuchsia-500/20">Yêu cầu mới</ButtonLink>
            <Dropdown
              width="w-80"
              trigger={({ toggle }) => (
                <button onClick={toggle} className="relative rounded-full p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800" aria-label={`Thông báo (${unread} chưa đọc)`}>
                  <Bell className="size-5" />
                  {unread > 0 && <span className="absolute top-0.5 left-1/2 flex h-4 min-w-4 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500 to-orange-400 px-1 text-[11px] leading-none font-bold text-white ring-2 ring-white">{unread > 99 ? '99+' : unread}</span>}
                </button>
              )}
              header={
                <div>
                  <p className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Thông báo</p>
                  <ul className="scrollbar-thin max-h-80 divide-y divide-slate-100 overflow-y-auto">
                    {!notifications.length && <li className="px-4 py-8 text-center text-sm text-slate-500">Chưa có thông báo</li>}
                    {notifications.map((item) => (
                      <li key={item.id}>
                        <button
                          onClick={() => { void markRead(item.id); navigate(item.link) }}
                          className={cn('flex w-full gap-3 px-4 py-3 text-left hover:bg-slate-50', !item.read && 'bg-brand-50/40')}
                        >
                          <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', item.read ? 'bg-transparent' : 'bg-fuchsia-500')} />
                          <span className="min-w-0"><span className="block text-sm font-medium text-slate-900">{item.title}</span><span className="mt-0.5 block text-xs text-slate-500">{item.body}</span><span className="mt-1 block text-[11px] text-slate-500">{relative(item.created_at)}</span></span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              }
            />
            <Dropdown
              trigger={({ toggle }) => <button onClick={toggle} className="rounded-full ring-2 ring-transparent transition hover:ring-brand-200" aria-label="Tài khoản"><Avatar name={user.full_name} size="sm" /></button>}
              header={<div className="border-b border-slate-100 px-4 py-3"><p className="truncate text-sm font-semibold text-slate-900">{user.full_name}</p><p className="truncate text-xs text-slate-500">{user.email}</p></div>}
              items={[
                { label: 'Hồ sơ của tôi', icon: <UserIcon />, onClick: () => navigate('/khach-hang/ho-so') },
                { label: 'Về trang chủ', icon: <Globe />, onClick: () => navigate('/') },
                'divider',
                { label: 'Đăng xuất', icon: <LogOut />, danger: true, onClick: () => { logout(); navigate('/dang-nhap') } },
              ]}
            />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-10">
        <Suspense fallback={<PageSkeleton />}>
          <div key={location.pathname} className="animate-fade-in"><Outlet /></div>
        </Suspense>
      </main>

      <footer className="hidden border-t border-slate-200/70 py-8 text-center text-xs text-slate-500 lg:block">
        {BRAND.legalName} · Hotline {BRAND.hotline} · {BRAND.email}
      </footer>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-slate-200 bg-white/95 px-2 pt-1.5 pb-[max(env(safe-area-inset-bottom),0.5rem)] backdrop-blur-xl lg:hidden" aria-label="Điều hướng nhanh">
        {NAV.slice(0, 3).map((item) => <TabLink key={item.to} {...item} />)}
        <Link to="/khach-hang/yeu-cau/moi" className="flex flex-col items-center" aria-label="Gửi yêu cầu mới">
          <span className="-mt-6 flex size-12 items-center justify-center rounded-2xl bg-brand-gradient text-white shadow-lg shadow-fuchsia-500/30"><Plus className="size-6" /></span>
        </Link>
        {NAV.slice(3).map((item) => <TabLink key={item.to} {...item} />)}
      </nav>
    </div>
  )
}

function TabLink({ to, label, icon, end }: { to: string; label: string; icon: React.ReactNode; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium [&>svg]:size-5', isActive ? 'text-brand-600' : 'text-slate-500')}>
      {icon}{label}
    </NavLink>
  )
}
