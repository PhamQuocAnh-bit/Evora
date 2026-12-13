import type { ReactNode } from 'react'
import type { StatusMeta, Tone } from '../../constants/status'
import { cn } from '../../utils/format'

export const toneClasses: Record<Tone, { badge: string; dot: string; soft: string; text: string; bar: string }> = {
  gray: { badge: 'bg-slate-100 text-slate-700 ring-slate-500/15', dot: 'bg-slate-400', soft: 'bg-slate-100', text: 'text-slate-600', bar: 'bg-slate-400' },
  blue: { badge: 'bg-sky-50 text-sky-700 ring-sky-600/20', dot: 'bg-sky-500', soft: 'bg-sky-50', text: 'text-sky-600', bar: 'bg-sky-500' },
  indigo: { badge: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20', dot: 'bg-indigo-500', soft: 'bg-indigo-50', text: 'text-indigo-600', bar: 'bg-indigo-500' },
  violet: { badge: 'bg-violet-50 text-violet-700 ring-violet-600/20', dot: 'bg-violet-500', soft: 'bg-violet-50', text: 'text-violet-600', bar: 'bg-violet-500' },
  amber: { badge: 'bg-amber-50 text-amber-800 ring-amber-600/25', dot: 'bg-amber-500', soft: 'bg-amber-50', text: 'text-amber-600', bar: 'bg-amber-500' },
  orange: { badge: 'bg-orange-50 text-orange-700 ring-orange-600/20', dot: 'bg-orange-500', soft: 'bg-orange-50', text: 'text-orange-600', bar: 'bg-orange-500' },
  green: { badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', dot: 'bg-emerald-500', soft: 'bg-emerald-50', text: 'text-emerald-600', bar: 'bg-emerald-500' },
  red: { badge: 'bg-red-50 text-red-700 ring-red-600/20', dot: 'bg-red-500', soft: 'bg-red-50', text: 'text-red-600', bar: 'bg-red-500' },
  teal: { badge: 'bg-teal-50 text-teal-700 ring-teal-600/20', dot: 'bg-teal-500', soft: 'bg-teal-50', text: 'text-teal-600', bar: 'bg-teal-500' },
}

export function Badge({ tone = 'gray', dot = true, children, className }: { tone?: Tone; dot?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset', toneClasses[tone].badge, className)}>
      {dot && <span className={cn('size-1.5 rounded-full', toneClasses[tone].dot)} />}
      {children}
    </span>
  )
}

/** Hiển thị trạng thái theo bảng tra cứu nhãn/màu */
export function StatusBadge<K extends string>({ map, value }: { map: Record<K, StatusMeta>; value: K }) {
  const meta = map[value]
  if (!meta) return <Badge>{value}</Badge>
  return <Badge tone={meta.tone}>{meta.label}</Badge>
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{children}</span>
}
