import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { ChevronDown, ChevronsLeft, ChevronsRight, LifeBuoy, X } from 'lucide-react'
import { navFor, type NavItem } from '../../app/navigation'
import { BUCKET_PARAM } from '../../app/requestBuckets'
import { roleLabel } from '../../constants/roles'
import { useCurrentUser } from '../../data/store'
import { cn } from '../../utils/format'
import { Avatar } from '../ui/Card'
import { Logo } from './Logo'

interface SidebarProps {
  collapsed: boolean
  onToggleCollapse: () => void
  mobileOpen: boolean
  onCloseMobile: () => void
}

export function Sidebar({ collapsed, onToggleCollapse, mobileOpen, onCloseMobile }: SidebarProps) {
  const user = useCurrentUser()
  const groups = navFor(user)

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
              {group.items.map((item) => (
                <li key={item.to}>
                  {item.children && !compact ? <ExpandableItem item={item} onNavigate={onCloseMobile} /> : (
                  <NavLink
                    to={item.to}
                    end={item.to === '/app'}
                    onClick={onCloseMobile}
                    title={compact ? item.label : undefined}
                    className={({ isActive }) => cn(
                      'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors [&>svg]:size-[18px] [&>svg]:shrink-0',
                      compact && 'justify-center px-0',
                      isActive ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-slate-100',
                    )}
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-brand-400" />}
                        {item.icon}
                        {!compact && <span className="truncate">{item.label}</span>}
                      </>
                    )}
                  </NavLink>
                  )}
                </li>
              ))}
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

/** Mục menu có mục con xổ xuống: bấm để mở/đóng (và đi tới trang "Tất cả"); đang ở trang đó thì luôn mở */
function ExpandableItem({ item, onNavigate }: { item: NavItem; onNavigate: () => void }) {
  const location = useLocation()
  const navigate = useNavigate()
  const here = location.pathname === item.to
  const inside = location.pathname.startsWith(item.to)
  const [open, setOpen] = useState(inside)
  // Đi vào trang yêu cầu (từ chỗ khác) thì tự mở danh sách nhóm
  useEffect(() => { if (inside) setOpen(true) }, [inside])
  const current = new URLSearchParams(location.search).get(BUCKET_PARAM) ?? 'all'
  const expanded = open
  return (
    <>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => { if (here) setOpen(!open); else { navigate(item.to); setOpen(true) } }}
        className={cn(
          'group relative flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors [&>svg]:size-[18px] [&>svg]:shrink-0',
          inside ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-slate-100',
        )}
      >
        {inside && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-brand-400" />}
        {item.icon}
        <span className="flex-1 truncate text-left">{item.label}</span>
        <ChevronDown className={cn('!size-4 transition-transform', expanded && 'rotate-180')} />
      </button>
      {expanded && (
        <ul className="mt-0.5 ml-5 space-y-0.5 border-l border-white/10 pl-3">
          {item.children!.map((child) => {
            const active = here && current === child.key
            return (
              <li key={child.key}>
                <Link to={child.to} onClick={onNavigate}
                  className={cn('block truncate rounded-md px-2.5 py-1.5 text-[13px] transition-colors', active ? 'bg-brand-500/20 font-medium text-white' : 'text-slate-400 hover:bg-white/5 hover:text-slate-100')}>
                  {child.label}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
