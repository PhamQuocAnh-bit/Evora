import { useNavigate } from 'react-router'
import { Bell, CheckCheck, ChevronDown, Globe, LogOut, Menu, RotateCcw, Search, User as UserIcon } from 'lucide-react'
import { ROLE_ORDER, ROLES } from '../../constants/roles'
import { useNotifications } from '../../data/api/useNotifications'
import { useCurrentUser, useStore } from '../../data/store'
import type { RoleCode } from '../../types/models'
import { cn, relative } from '../../utils/format'
import { Avatar } from '../ui/Card'
import { Dropdown } from '../ui/Dropdown'
import { useToast } from '../ui/Toast'

/** Thanh trên cùng: tiêu đề trang (PageHeader đưa lên qua #topbar-title) + tìm nhanh (Ctrl K) + thông báo + tài khoản. */
export function Topbar({ onOpenMenu, onOpenSearch }: { onOpenMenu: () => void; onOpenSearch: () => void }) {
  const { logout, switchRole, resetDemo, apiMode } = useStore()
  const user = useCurrentUser()
  const navigate = useNavigate()
  const toast = useToast()

  const { items: notifications, unread, markRead, markAllRead } = useNotifications((role) => role === user.role || role === 'ALL')

  const changeRole = (role: RoleCode) => {
    switchRole(role)
    navigate('/app')
    toast.info('Đã chuyển vai trò', `Bạn đang xem hệ thống với vai trò ${ROLES[role].label}.`)
  }

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/85 px-4 backdrop-blur-md sm:px-6">
      <button onClick={onOpenMenu} className="-ml-1 rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" aria-label="Mở menu">
        <Menu className="size-5" />
      </button>

      <div id="topbar-title" className="min-w-0 flex-1" />

      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        <button onClick={onOpenSearch} className="inline-flex items-center gap-2 rounded-lg p-2 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-800 xl:h-9 xl:w-56 xl:border xl:border-slate-200 xl:px-3" aria-label="Tìm nhanh">
          <Search className="size-5 xl:size-4" />
          <span className="hidden flex-1 text-left xl:block">Tìm nhanh</span>
          <kbd className="hidden rounded border border-slate-200 px-1.5 font-sans text-[11px] font-medium text-slate-500 xl:block">Ctrl K</kbd>
        </button>
        <button onClick={() => navigate('/')} className="hidden h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 md:inline-flex" title="Xem trang chủ website">
          <Globe className="size-4" /> Trang chủ
        </button>
        {!apiMode && <Dropdown
          width="w-72"
          trigger={({ toggle }) => (
            <button onClick={toggle} className="hidden h-9 items-center gap-2 rounded-lg border border-dashed border-brand-300 bg-brand-50 px-3 text-xs font-medium text-brand-700 hover:bg-brand-100 md:inline-flex">
              <span className="size-1.5 rounded-full bg-brand-500" />
              Demo: {ROLES[user.role].short}
              <ChevronDown className="size-3.5" />
            </button>
          )}
          header={<p className="border-b border-slate-100 px-4 py-3 text-xs text-slate-500">Xem thử hệ thống dưới góc nhìn từng vai trò</p>}
          items={[
            ...ROLE_ORDER.map((role) => ({ label: ROLES[role].label, onClick: () => changeRole(role), disabled: role === user.role })),
            'divider' as const,
            { label: 'Khôi phục dữ liệu mẫu', icon: <RotateCcw />, onClick: () => { resetDemo(); toast.success('Đã khôi phục dữ liệu mẫu') } },
          ]}
        />}

        <Dropdown
          width="w-80 sm:w-96"
          trigger={({ toggle }) => (
            <button onClick={toggle} className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800" aria-label={`Thông báo (${unread} chưa đọc)`}>
              <Bell className="size-5" />
              {unread > 0 && <span className="absolute top-0.5 left-1/2 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] leading-none font-bold text-white ring-2 ring-white">{unread > 99 ? '99+' : unread}</span>}
            </button>
          )}
          header={
            <div>
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <p className="text-sm font-semibold text-slate-900">Thông báo</p>
                {unread > 0 && (
                  <button onClick={markAllRead} className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700">
                    <CheckCheck className="size-3.5" /> Đánh dấu đã đọc
                  </button>
                )}
              </div>
              <ul className="scrollbar-thin max-h-96 divide-y divide-slate-100 overflow-y-auto">
                {!notifications.length && <li className="px-4 py-10 text-center text-sm text-slate-500">Không có thông báo mới</li>}
                {notifications.map((item) => (
                  <li key={item.id}>
                    <button
                      onClick={() => {
                        void markRead(item.id)
                        navigate(item.link)
                      }}
                      className={cn('flex w-full gap-3 px-4 py-3 text-left hover:bg-slate-50', !item.read && 'bg-brand-50/40')}
                    >
                      <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', item.read ? 'bg-transparent' : 'bg-brand-500')} />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-slate-900">{item.title}</span>
                        <span className="mt-0.5 block text-xs text-slate-500">{item.body}</span>
                        <span className="mt-1 block text-[11px] text-slate-500">{relative(item.created_at)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          }
        />

        <Dropdown
          trigger={({ toggle }) => (
            <button onClick={toggle} className="flex items-center gap-2 rounded-lg p-1 hover:bg-slate-100" aria-label="Tài khoản">
              <Avatar name={user.full_name} size="sm" />
              <ChevronDown className="hidden size-4 text-slate-400 sm:block" />
            </button>
          )}
          header={
            <div className="border-b border-slate-100 px-4 py-3">
              <p className="truncate text-sm font-semibold text-slate-900">{user.full_name}</p>
              <p className="truncate text-xs text-slate-500">{user.email}</p>
            </div>
          }
          items={[
            { label: 'Hồ sơ cá nhân', icon: <UserIcon />, onClick: () => navigate('/app/profile') },
            { label: 'Về trang chủ', icon: <Globe />, onClick: () => navigate('/') },
            'divider',
            { label: 'Đăng xuất', icon: <LogOut />, danger: true, onClick: () => { logout(); navigate('/noi-bo/dang-nhap') } },
          ]}
        />
      </div>
    </header>
  )
}
