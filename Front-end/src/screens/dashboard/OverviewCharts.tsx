// Biểu đồ của bảng tổng quan (SVG thuần, co giãn theo chiều rộng, có chữ kèm màu – không chỉ dùng màu)
import { useIsPhone } from '../../utils/useIsPhone'
import { useState } from 'react'
import type { ApiMonthPoint } from '../../data/api/contracts'
import { cn, compactMoney } from '../../utils/format'

export const monthLabel = (month: string) => `T${Number(month.slice(5, 7))}/${month.slice(2, 4)}`

/** Đường xu hướng nhỏ trong thẻ KPI */
export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  if (values.length < 2) return null
  const max = Math.max(1, ...values)
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - (v / max) * 24}`).join(' ')
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={cn('h-8 w-full', className)} aria-hidden>
      <polyline points={`0,30 ${points} 100,30`} fill="currentColor" opacity={0.12} stroke="none" />
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

const SERIES = [
  { key: 'requests', label: 'Hồ sơ', color: '#7C3AED' },
  { key: 'quotations', label: 'Báo giá gửi', color: '#C026D3' },
  { key: 'events', label: 'Sự kiện', color: '#FB923C' },
] as const

/** Cột nhóm số lượng theo tháng + đường doanh thu (trục phải) */
export function TrendChart({ data }: { data: ApiMonthPoint[] }) {
  const [hover, setHover] = useState<number | null>(null)
  // Điện thoại: khung vẽ hẹp lại để chữ không bị thu nhỏ theo
  const phone = useIsPhone()
  const width = phone ? 340 : 640, height = 240, padL = 32, padR = 48, padB = 26, top = 12
  const chartH = height - padB - top
  const maxCount = Math.max(4, ...data.flatMap((m) => [m.requests, m.quotations, m.events]))
  const maxRevenue = Math.max(1, ...data.map((m) => m.revenue))
  const slot = (width - padL - padR) / Math.max(1, data.length)
  const bar = Math.min(16, (slot * 0.62) / SERIES.length)
  const y = (v: number) => top + chartH - (v / maxCount) * chartH
  const yRev = (v: number) => top + chartH - (v / maxRevenue) * chartH
  const line = data.map((m, i) => `${padL + slot * i + slot / 2},${yRev(m.revenue)}`).join(' ')

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Biểu đồ xu hướng theo tháng">
        {[0, 0.5, 1].map((r) => (
          <g key={r}>
            <line x1={padL} x2={width - padR} y1={top + chartH * (1 - r)} y2={top + chartH * (1 - r)} stroke="#E2E8F0" strokeDasharray={r ? '4 4' : undefined} />
            <text x={padL - 6} y={top + chartH * (1 - r) + 4} textAnchor="end" className="fill-slate-500 text-[11px]">{Math.round(maxCount * r)}</text>
            <text x={width - padR + 6} y={top + chartH * (1 - r) + 4} className="fill-slate-500 text-[11px]">{compactMoney(maxRevenue * r)}</text>
          </g>
        ))}
        {data.map((m, i) => {
          const x0 = padL + slot * i + slot / 2 - (bar * SERIES.length) / 2
          return (
            <g key={m.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={padL + slot * i} y={top} width={slot} height={chartH} fill={hover === i ? '#F5F3FF' : 'transparent'} />
              {SERIES.map((s, j) => <rect key={s.key} x={x0 + j * bar} y={y(m[s.key])} width={bar - 2} height={top + chartH - y(m[s.key])} rx={3} fill={s.color} opacity={hover === null || hover === i ? 1 : 0.45} />)}
              <text x={padL + slot * i + slot / 2} y={height - 8} textAnchor="middle" className="fill-slate-500 text-[11px]">{slot >= 34 || (data.length - 1 - i) % 2 === 0 ? monthLabel(m.month) : ''}</text>
            </g>
          )
        })}
        <polyline points={line} fill="none" stroke="#0F172A" strokeWidth={2} strokeDasharray="5 4" />
        {data.map((m, i) => <circle key={m.month} cx={padL + slot * i + slot / 2} cy={yRev(m.revenue)} r={hover === i ? 5 : 3.5} fill="#fff" stroke="#0F172A" strokeWidth={2} />)}
      </svg>
      {hover !== null && data[hover] && (
        <div className="pointer-events-none absolute top-2 right-2 rounded-lg bg-ink-950/95 px-3 py-2 text-xs text-white shadow-pop">
          <p className="font-semibold">Tháng {monthLabel(data[hover].month)}</p>
          {SERIES.map((s) => <p key={s.key}><span className="mr-1.5 inline-block size-2 rounded-full" style={{ background: s.color }} />{s.label}: <b>{data[hover][s.key]}</b></p>)}
          <p>Doanh thu: <b>{compactMoney(data[hover].revenue)}</b></p>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
        {SERIES.map((s) => <span key={s.key} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: s.color }} />{s.label}</span>)}
        <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 border-t-2 border-dashed border-slate-900" />Doanh thu (trục phải)</span>
      </div>
    </div>
  )
}

/** Phễu chuyển đổi: mỗi bậc hiện số lượng + tỷ lệ so với bậc trước */
export function Funnel({ steps }: { steps: { label: string; value: number; hint: string }[] }) {
  const max = Math.max(1, steps[0]?.value ?? 1)
  return (
    <ol className="space-y-3">
      {steps.map((step, i) => {
        const prev = i ? steps[i - 1].value : 0
        const rate = i && prev ? Math.round((step.value / prev) * 100) : null
        return (
          <li key={step.label}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium text-slate-800">{step.label}</span>
              <span className="tabular-nums text-slate-900"><b>{step.value}</b>{rate !== null && <span className="ml-2 text-xs text-slate-500">{rate}% bậc trước</span>}</span>
            </div>
            <div className="h-7 overflow-hidden rounded-md bg-slate-100">
              <div className="flex h-full items-center rounded-md bg-brand-gradient px-2 text-[11px] font-medium text-white transition-all" style={{ width: `${Math.max(step.value ? 8 : 0, (step.value / max) * 100)}%`, opacity: 1 - i * 0.12 }}>{step.value ? step.hint : ''}</div>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
