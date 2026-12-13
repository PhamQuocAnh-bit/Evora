import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from '../../utils/format'

export interface TabItem<T extends string> {
  value: T
  label: string
  icon?: ReactNode
  count?: number
}

export function Tabs<T extends string>({ value, onChange, items, className }: {
  value: T
  onChange: (value: T) => void
  items: TabItem<T>[]
  className?: string
}) {
  const list = useRef<HTMLDivElement>(null)
  // Thanh tab cuộn ngang trên màn hẹp: đưa tab đang chọn vào khung nhìn
  useEffect(() => {
    const bar = list.current
    const tab = bar?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (bar && tab) bar.scrollTo({ left: tab.offsetLeft - bar.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2 })
  }, [value])
  return (
    <div ref={list} className={cn('scrollbar-none -mb-px flex gap-5 sm:gap-6 overflow-x-auto border-b border-slate-200', className)} role="tablist">
      {items.map((item) => {
        const active = item.value === value
        return (
          <button
            key={item.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cn(
              'inline-flex items-center gap-2 border-b-2 pt-1 pb-3 text-sm font-medium whitespace-nowrap transition-colors',
              active ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800',
            )}
          >
            {item.icon}
            {item.label}
            {item.count != null && (
              <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', active ? 'bg-brand-100 text-brand-700' : 'bg-slate-100 text-slate-600')}>
                {item.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
