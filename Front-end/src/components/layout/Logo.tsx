import { useId } from 'react'
import { Link } from 'react-router'
import { BRAND } from '../../constants/brand'
import { cn } from '../../utils/format'

/**
 * Biểu tượng Evora: chữ "E" hình học như sân khấu ba tầng,
 * cạnh nhánh giữa là một đốm đèn spotlight – khoảnh khắc được chiếu sáng.
 */
export function LogoMark({ className }: { className?: string }) {
  const id = useId()
  return (
    <svg viewBox="0 0 40 40" className={cn('size-9 shrink-0', className)} aria-hidden>
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2e1065" />
          <stop offset="0.55" stopColor="#6d28d9" />
          <stop offset="1" stopColor="#a21caf" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="0.72" cy="0.5" r="0.45">
          <stop offset="0" stopColor="#fdba74" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fdba74" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-dot`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fde68a" />
          <stop offset="1" stopColor="#fb923c" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${id}-bg)`} />
      <rect width="40" height="40" rx="11" fill={`url(#${id}-glow)`} />
      <rect x="0.5" y="0.5" width="39" height="39" rx="10.5" fill="none" stroke="#fff" strokeOpacity="0.14" />
      <g fill="#fff">
        <rect x="11" y="10" width="4.8" height="20" rx="2.4" />
        <rect x="11" y="10" width="18" height="4.8" rx="2.4" />
        <rect x="11" y="17.6" width="11" height="4.8" rx="2.4" />
        <rect x="11" y="25.2" width="18" height="4.8" rx="2.4" />
      </g>
      <circle cx="27.4" cy="20" r="2.7" fill={`url(#${id}-dot)`} />
    </svg>
  )
}

export function Wordmark({ dark, className, tag = true }: { dark?: boolean; className?: string; tag?: boolean }) {
  return (
    <span className={cn('flex flex-col leading-none', className)}>
      <span className={cn('font-display text-[22px] font-semibold tracking-[-0.02em]', dark ? 'text-white' : 'text-ink-900')}>{BRAND.name}</span>
      {tag && <span className={cn('mt-1 text-[8.5px] font-semibold tracking-[0.42em] uppercase', dark ? 'text-white/55' : 'text-slate-500')}>Events</span>}
    </span>
  )
}

export function Logo({ to = '/', dark, collapsed }: { to?: string; dark?: boolean; collapsed?: boolean }) {
  return (
    <Link to={to} className="group flex items-center gap-2.5" aria-label={`${BRAND.name} – trang chủ`}>
      <LogoMark className="transition-transform duration-300 group-hover:-rotate-3 group-hover:scale-105" />
      {!collapsed && <Wordmark dark={dark} />}
    </Link>
  )
}
