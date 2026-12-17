import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { ChevronDown, ChevronsLeft, ChevronsRight, LifeBuoy, X } from 'lucide-react'
import { navFor, type NavItem } from '../../app/navigation'
import { stageFrom } from '../../app/lifecycle'
import { can, PERM } from '../../app/permissions'
import { roleLabel } from '../../constants/roles'
import { useCurrentUser } from '../../data/store'
import { cn } from '../../utils/format'
import { Avatar } from '../ui/Card'
import { EventStageNav } from './EventStageNav'
import { Logo } from './Logo'

const STAGES_KEY = 'evora.sidebar.stages-closed'

interface SidebarProps {
  collapsed: boolean
  onToggleCollapse: () => void
  mobileOpen: boolean
  onCloseMobile: () => void
}

export function Sidebar({ collapsed, onToggleCollapse, mobileOpen, onCloseMobile }: SidebarProps) {
  const user = useCurrentUser()
  const groups = navFor(user)
  const { pathname, search } = useLocation()
  // Danh sách giai đoạn dưới mục Sự kiện: thu lên / mở xuống, nhớ lựa chọn cho lần sau
  const [stagesOpen, setStagesOpen] = useState(() => { try { return localStorage.getItem(STAGES_KEY) !== '1' } catch { return true } })
  const toggleStages = () => {
    setStagesOpen(!stagesOpen)
    try { localStorage.setItem(STAGES_KEY, stagesOpen ? '1' : '0') } catch { /* bỏ qua */ }
  }
  // Sáng cả ở trang chi tiết bên trong (vd. hồ sơ yêu cầu thuộc mục Sự kiện)
  const isCurrent = (item: NavItem) => [item.to, ...(item.covers ?? [])]
    .some((to) => pathname === to || (to !== '/app' && pathname.startsWith(`${to}/`)))

  const content = (compact: boolean) => (
    <div className="flex h-full flex-col">
      <div className={cn('flex h-16 shrink-0 items-center border-b border-white/5', compact ? 'justify-center px-3' : 'justify-between px-5')}>
        <Logo to="/app" dark collapsed={compact} />
        <button onClick={onCloseMobile} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white lg:hidden" aria-label="Đóng menu">
          <X className="size-5" />
        </button>
      </div>

      <nav className="scrollbar-thin flex-1 space-y-6 overflow-y-auto px-3 py-5" aria-label="Điều hướng chính">
        {groups.map((group) => (
          <div key={group.title}>
            {!compact && <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">{group.title}</p>}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const inSection = isCurrent(item)
                const hasStages = item.to === '/app/events' && !compact && can(user, PERM.REQUEST_VIEW_ALL)
                // Đang xem một giai đoạn thì chỉ tô đậm giai đoạn đó, mục cha chỉ sáng chữ
                const isActive = inSection && (compact || (hasStages && !stagesOpen) || item.to !== '/app/events' || pathname !== item.to || stageFrom(new URLSearchParams(search)) === 'all')
                return (
                <li key={item.to}>
                  <div className="relative">
                  <Link
                    to={item.to}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={onCloseMobile}
                    title={compact ? item.label : undefined}
                    className={cn(
                      'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors [&>svg]:size-[18px] [&>svg]:shrink-0',
                      compact && 'justify-center px-0',
                      hasStages && 'pr-11',
                      isActive ? 'bg-white/10 text-white' : inSection ? 'text-white hover:bg-white/5' : 'text-slate-400 hover:bg-white/5 hover:text-slate-100',
                    )}
                  >
                    {isActive && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-brand-400" />}
                    {item.icon}
                    {!compact && <span className="truncate">{item.label}</span>}
                  </Link>
                  {hasStages && (
                    <button
                      type="button"
                      onClick={toggleStages}
                      aria-expanded={stagesOpen}
                      aria-label={stagesOpen ? 'Thu gọn các giai đoạn' : 'Mở các giai đoạn'}
                      title={stagesOpen ? 'Thu gọn' : 'Mở rộng'}
                      className="absolute inset-y-1 right-1 grid w-8 place-items-center rounded-md text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <ChevronDown className={cn('size-4 transition-transform duration-200 motion-reduce:transition-none', !stagesOpen && '-rotate-90')} />
                    </button>
                  )}
                  </div>
                  {hasStages && (
                    <div className={cn('grid transition-[grid-template-rows,opacity] duration-200 motion-reduce:transition-none', stagesOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0')} inert={!stagesOpen}>
                      <div className="overflow-hidden"><EventStageNav onNavigate={onCloseMobile} /></div>
                    </div>
                  )}
                </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="shrink-0 space-y-2 border-t border-white/5 p-3">
        {!compact && (
          <a href="mailto:support@evora.vn" className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-400 hover:bg-white/5 hover:text-slate-100">
            <LifeBuoy className="size-[18px]" /> Hỗ trợ
          </a>
        )}
        <div className={cn('flex items-center gap-3 rounded-lg bg-white/5 p-2.5', compact && 'justify-center p-1.5')}>
          <Avatar name={user.full_name} size="sm" className="ring-ink-800" />
          {!compact && (
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-white">{user.full_name}</p>
              <p className="truncate text-xs text-slate-400">{roleLabel(user)}</p>
            </div>
          )}
        </div>
        <button
          onClick={onToggleCollapse}
          className="hidden w-full items-center justify-center gap-2 rounded-lg py-1.5 text-xs text-slate-400 hover:bg-white/5 hover:text-slate-200 lg:flex"
          aria-label={compact ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
        >
          {compact ? <ChevronsRight className="size-4" /> : <><ChevronsLeft className="size-4" /> Thu gọn</>}
        </button>
      </div>
    </div>
  )

  return (
    <>
      <aside className={cn('fixed inset-y-0 left-0 z-30 hidden bg-ink-900 transition-[width] duration-200 lg:block', collapsed ? 'w-[72px]' : 'w-64')}>
        {content(collapsed)}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-ink-900/60" onClick={onCloseMobile} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-ink-900 shadow-pop">{content(false)}</aside>
        </div>
      )}
    </>
  )
}
