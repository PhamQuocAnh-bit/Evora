import { useState } from 'react'
import { useIsPhone } from '../../utils/useIsPhone'
import { cn } from '../../utils/format'

export interface BarDatum { label: string; values: number[] }

const SERIES = ['#4f46e5', '#a5b4fc', '#10b981', '#f59e0b']

/** Biểu đồ cột nhóm, SVG thuần, co giãn theo chiều rộng */
export function BarChart({ data, series, format = (value) => String(value), height = 220 }: {
  data: BarDatum[]
  series: string[]
  format?: (value: number) => string
  height?: number
}) {
  const [hover, setHover] = useState<number | null>(null)
  // Làm tròn trục Y lên bội số đẹp để nhãn là số nguyên
  const raw = Math.max(1, ...data.flatMap((item) => item.values))
  const step = Math.pow(10, Math.floor(Math.log10(raw))) / 2
  const max = Math.max(4, Math.ceil(raw / (step * 4)) * step * 4)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => max * ratio)
  // Điện thoại: khung vẽ hẹp lại để chữ không bị thu nhỏ theo
  const phone = useIsPhone()
  const width = phone ? 340 : 600
  const padLeft = phone ? 28 : 44
  const padBottom = 24
  const chartHeight = height - padBottom
  const slot = (width - padLeft) / data.length
  const barWidth = Math.min(22, (slot * 0.6) / series.length)

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Biểu đồ cột">
        {ticks.map((tick) => {
          const y = chartHeight - (tick / max) * (chartHeight - 10)
          return (
            <g key={tick}>
              <line x1={padLeft} x2={width} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray={tick ? '3 3' : undefined} />
              <text x={padLeft - 8} y={y + 4} textAnchor="end" className="fill-slate-500 text-[11px]">{format(tick)}</text>
            </g>
          )
        })}
        {data.map((item, index) => {
          const x0 = padLeft + slot * index + (slot - barWidth * series.length - 4 * (series.length - 1)) / 2
          return (
            <g key={item.label} onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)}>
              <rect x={padLeft + slot * index} y={0} width={slot} height={chartHeight} fill={hover === index ? '#f1f5f9' : 'transparent'} />
              {item.values.map((value, s) => {
                const h = (value / max) * (chartHeight - 10)
                return <rect key={s} x={x0 + s * (barWidth + 4)} y={chartHeight - h} width={barWidth} height={Math.max(h, 1)} rx={4} fill={SERIES[s % SERIES.length]} />
              })}
              <text x={padLeft + slot * index + slot / 2} y={height - 6} textAnchor="middle" className="fill-slate-500 text-[11px]">{item.label}</text>
            </g>
          )
        })}
      </svg>
      {hover != null && (
        <div className="pointer-events-none absolute top-2 right-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-pop">
          <p className="font-semibold text-slate-900">{data[hover].label}</p>
          {series.map((name, s) => (
            <p key={name} className="mt-1 flex items-center gap-2 text-slate-600">
              <span className="size-2 rounded-full" style={{ background: SERIES[s % SERIES.length] }} />
              {name}: <b className="text-slate-900">{format(data[hover].values[s])}</b>
            </p>
          ))}
        </div>
      )}
      <Legend items={series.map((name, s) => ({ label: name, color: SERIES[s % SERIES.length] }))} />
    </div>
  )
}

export interface DonutDatum { label: string; value: number; color: string }

export function DonutChart({ data, centerLabel, centerValue }: { data: DonutDatum[]; centerLabel: string; centerValue: string }) {
  const total = data.reduce((sum, item) => sum + item.value, 0) || 1
  const radius = 60
  const circumference = 2 * Math.PI * radius
  let offset = 0
  return (
    <div className="flex flex-col items-center gap-6">
      <div className="relative size-40 shrink-0">
        <svg viewBox="0 0 160 160" className="size-full -rotate-90">
          <circle cx="80" cy="80" r={radius} fill="none" stroke="#f1f5f9" strokeWidth="18" />
          {data.map((item) => {
            const length = (item.value / total) * circumference
            const circle = (
              <circle key={item.label} cx="80" cy="80" r={radius} fill="none" stroke={item.color} strokeWidth="18"
                strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset} />
            )
            offset += length
            return circle
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold text-slate-900">{centerValue}</span>
          <span className="text-xs text-slate-500">{centerLabel}</span>
        </div>
      </div>
      <ul className="w-full space-y-2.5">
        {data.map((item) => (
          <li key={item.label} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex items-center gap-2 text-slate-600"><span className="size-2.5 rounded-full" style={{ background: item.color }} />{item.label}</span>
            <span className="font-medium text-slate-900 tabular-nums">{item.value} <span className="text-xs font-normal text-slate-500">({Math.round((item.value / total) * 100)}%)</span></span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function Legend({ items, className }: { items: { label: string; color: string }[]; className?: string }) {
  return (
    <div className={cn('mt-3 flex flex-wrap gap-4 text-xs text-slate-600', className)}>
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: item.color }} />{item.label}</span>
      ))}
    </div>
  )
}

/** Thanh ngang so sánh dự toán / thực tế */
export function CompareBar({ label, planned, actual, format }: { label: string; planned: number; actual: number; format: (value: number) => string }) {
  const max = Math.max(planned, actual, 1)
  const over = actual > planned
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-sm">
        <span className="text-slate-700">{label}</span>
        <span className={cn('text-xs tabular-nums', over ? 'font-semibold text-red-600' : 'text-slate-500')}>{format(actual)} / {format(planned)}</span>
      </div>
      <div className="relative h-2 overflow-hidden rounded-full bg-slate-100">
        <div className="absolute inset-y-0 left-0 rounded-full bg-brand-200" style={{ width: `${(planned / max) * 100}%` }} />
        <div className={cn('absolute inset-y-0 left-0 rounded-full', over ? 'bg-red-500' : 'bg-brand-600')} style={{ width: `${(actual / max) * 100}%` }} />
      </div>
    </div>
  )
}
