import type { ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight, Inbox } from 'lucide-react'
import type { Tone } from '../../constants/status'
import { cn, initials } from '../../utils/format'
import { toneClasses } from './Badge'

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn('rounded-xl border border-slate-200 bg-white shadow-card', className)}>{children}</section>
}

export function CardHeader({ title, description, action, className }: { title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4', className)}>
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
      </div>
      {action}
    </div>
  )
}

export function StatCard({ label, value, icon, tone = 'indigo', delta, hint }: {
  label: string
  value: ReactNode
  icon: ReactNode
  tone?: Tone
  delta?: number
  hint?: string
}) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2 sm:gap-3">
        <div className="min-w-0">
          <p className="text-xs text-slate-500 sm:text-sm">{label}</p>
          <p className="mt-1.5 text-xl sm:mt-2 sm:text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
        </div>
        <span className={cn('flex size-8 shrink-0 items-center [&>svg]:size-4 sm:size-10 sm:[&>svg]:size-5 justify-center rounded-lg', toneClasses[tone].soft, toneClasses[tone].text)}>{icon}</span>
      </div>
      {(delta != null || hint) && (
        <div className="mt-2 flex items-center gap-1.5 text-xs sm:mt-3">
          {delta != null && (
            <span className={cn('inline-flex items-center font-medium', delta >= 0 ? 'text-emerald-600' : 'text-red-600')}>
              {delta >= 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
              {Math.abs(delta)}%
            </span>
          )}
          {hint && <span className="text-slate-500">{hint}</span>}
        </div>
      )}
    </Card>
  )
}

export function EmptyState({ title, description, action, icon }: { title: string; description?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">{icon ?? <Inbox className="size-6" />}</span>
      <p className="mt-4 text-sm font-semibold text-slate-900">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Progress({ value, tone = 'indigo', size = 'md', showLabel }: { value: number; tone?: Tone; size?: 'sm' | 'md'; showLabel?: boolean }) {
  const clamped = Math.max(0, Math.min(100, value))
  return (
    <div className="flex items-center gap-2">
      <div className={cn('w-full overflow-hidden rounded-full bg-slate-100', size === 'sm' ? 'h-1.5' : 'h-2')}>
        <div className={cn('h-full rounded-full transition-all', toneClasses[tone].bar)} style={{ width: `${clamped}%` }} />
      </div>
      {showLabel && <span className="w-9 shrink-0 text-right text-xs font-medium text-slate-600 tabular-nums">{clamped}%</span>}
    </div>
  )
}

const avatarColors = ['bg-indigo-100 text-indigo-700', 'bg-emerald-100 text-emerald-700', 'bg-amber-100 text-amber-800', 'bg-rose-100 text-rose-700', 'bg-sky-100 text-sky-700', 'bg-violet-100 text-violet-700']

export function Avatar({ name, size = 'md', className }: { name: string; size?: 'xs' | 'sm' | 'md' | 'lg'; className?: string }) {
  const color = avatarColors[[...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % avatarColors.length]
  const sizing = { xs: 'size-6 text-[11px]', sm: 'size-7 text-[11px]', md: 'size-9 text-xs', lg: 'size-12 text-sm' }[size]
  return <span title={name} className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-semibold ring-2 ring-white', color, sizing, className)}>{initials(name)}</span>
}

export function AvatarGroup({ names, max = 3 }: { names: string[]; max?: number }) {
  if (!names.length) return <span className="text-xs text-slate-500">Chưa phân công</span>
  return (
    <div className="flex -space-x-2">
      {names.slice(0, max).map((name) => <Avatar key={name} name={name} size="sm" />)}
      {names.length > max && (
        <span className="inline-flex size-7 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600 ring-2 ring-white">+{names.length - max}</span>
      )}
    </div>
  )
}

export function DescriptionList({ items, columns = 2 }: { items: { label: string; value: ReactNode }[]; columns?: 1 | 2 | 3 }) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-4', columns === 2 && 'sm:grid-cols-2', columns === 3 && 'sm:grid-cols-2 lg:grid-cols-3')}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">{item.label}</dt>
          <dd className="mt-1 text-sm break-words text-slate-900">{item.value || '—'}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Alert({ tone = 'blue', title, children, icon }: { tone?: Tone; title?: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className={cn('flex gap-3 rounded-lg p-3.5 text-sm ring-1 ring-inset', toneClasses[tone].badge)}>
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn(title && 'mt-0.5', 'opacity-90')}>{children}</div>}
      </div>
    </div>
  )
}
