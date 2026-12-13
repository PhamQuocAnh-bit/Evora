import { Gauge, Sparkles } from 'lucide-react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card, CardHeader } from '../../components/ui/Card'
import { templateCodeFor, type ApiTemplate } from '../../data/api/operations'
import { assessRequest, type Assessment } from '../../lib/assessment'
import { cn, money } from '../../utils/format'

const TONE = { ok: 'green', tight: 'amber', urgent: 'orange', critical: 'red', short: 'red', unknown: 'gray' } as const

/** GĐ6: đánh giá nhanh cho Quản lý – quy mô, thời gian chuẩn bị, nhân sự, ngân sách, rủi ro (tính từ hồ sơ + mẫu báo giá) */
export function AssessmentCard({ request, templates, onApply }: {
  request: { event_type: string; guest_count: number | null; expected_budget: number | null; expected_start_time: string | null; service_groups?: string[]; special_requirements?: string | null; organization_format?: string | null; constraints_note?: string | null }
  templates: ApiTemplate[]
  onApply?: (assessment: Assessment, template?: ApiTemplate) => void
}) {
  const template = templates.find((t) => t.code === templateCodeFor(request.event_type))
  const a = assessRequest({
    guests: request.guest_count ?? 0, budget: request.expected_budget ?? 0, start: request.expected_start_time, template, services: request.service_groups,
    text: [request.special_requirements, request.organization_format, request.constraints_note].filter(Boolean).join(' '),
  })
  const box = 'rounded-lg p-3 ring-1 ring-slate-200'
  return (
    <Card>
      <CardHeader
        title={<span className="flex items-center gap-2"><Gauge className="size-4 text-brand-600" />Đánh giá nhanh cho Quản lý</span>}
        description={template ? `So với mẫu “${template.name}”` : 'Chưa có mẫu báo giá cho loại sự kiện này – dùng định mức chung'}
        action={onApply && <Button size="sm" variant="secondary" icon={<Sparkles className="size-4" />} onClick={() => onApply(a, template)}>Điền gợi ý vào phiếu</Button>}
      />
      <div className="grid gap-3 p-5 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <div className={box}>
          <p className="text-xs text-slate-500">Quy mô</p>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-lg font-semibold text-slate-900">{a.scale.label}</span>
            <span className="flex gap-0.5">{[1, 2, 3, 4].map((n) => <span key={n} className={cn('h-3 w-2 rounded-sm', n <= a.scale.level ? 'bg-brand-600' : 'bg-slate-200')} />)}</span>
          </div>
          <p className="mt-1 text-xs text-slate-500">{a.scale.detail}</p>
        </div>
        <div className={box}>
          <p className="text-xs text-slate-500">Thời gian chuẩn bị</p>
          <p className="mt-1 text-lg font-semibold text-slate-900">{a.prep.availableDays ?? '—'} <span className="text-sm font-normal text-slate-500">/ cần {a.prep.needDays} ngày</span></p>
          <Badge tone={TONE[a.prep.level]} dot={false} className="mt-1">{a.prep.label}</Badge>
        </div>
        <div className={box}>
          <p className="text-xs text-slate-500">Nhân sự cần (ước tính)</p>
          <p className="mt-1 text-lg font-semibold text-slate-900">{a.staff.total} người</p>
          <ul className="mt-1 space-y-0.5 text-xs text-slate-600">{a.staff.breakdown.map((b) => <li key={b.role}>{b.role}: <b>{b.count}</b></li>)}</ul>
        </div>
        <div className={box}>
          <p className="text-xs text-slate-500">Ngân sách so với mẫu</p>
          <p className="mt-1 text-lg font-semibold text-slate-900">{a.budget.ratio ? `${Math.round(a.budget.ratio * 100)}%` : '—'}</p>
          {a.budget.estimate && <p className="text-xs text-slate-500">Ước tính {money(a.budget.estimate)} trước VAT</p>}
          <Badge tone={TONE[a.budget.level]} dot={false} className="mt-1">{a.budget.label}</Badge>
        </div>
        <div className="sm:col-span-2 xl:col-span-4">
          <p className="text-xs text-slate-500">Rủi ro cần lưu ý · Gợi ý ưu tiên: <b className="text-slate-800">{{ high: 'Cao', medium: 'Trung bình', low: 'Thấp' }[a.priority]}</b></p>
          {a.risks.length ? <ul className="mt-1 flex flex-wrap gap-2">{a.risks.map((r) => <li key={r} className="rounded-full bg-amber-50 px-2.5 py-1 text-xs text-amber-800 ring-1 ring-amber-200">{r}</li>)}</ul>
            : <p className="mt-1 text-xs text-emerald-700">Chưa thấy rủi ro đáng kể.</p>}
        </div>
      </div>
    </Card>
  )
}
