import { useState } from 'react'
import { CheckCircle2, ClipboardCheck } from 'lucide-react'
import { Badge } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { Card, CardHeader } from '../../../components/ui/Card'
import { Segmented } from '../../../components/ui/Form'
import type { ReportFacts, TaskFact } from '../../../data/api/reports'
import { cn, date, money } from '../../../utils/format'

type TaskFilter = 'late' | 'reworked' | 'all'
const isLate = (t: TaskFact) => t.days_late > 0

/** Số liệu báo cáo do hệ thống tổng hợp: thu – chi, đúng hạn / trễ, đúng ý / phải làm lại, chi phí từng hạng mục */
export function ReportFactsView({ facts: f }: { facts: ReportFacts }) {
  const lateCount = f.tasks.filter(isLate).length
  const [filter, setFilter] = useState<TaskFilter>(lateCount ? 'late' : f.reworked ? 'reworked' : 'all')
  const [all, setAll] = useState(false)
  const tasks = f.tasks.filter((t) => filter === 'all' || (filter === 'late' ? isLate(t) : t.returned > 0))
  const shown = all ? tasks : tasks.slice(0, 8)
  const spent = f.estimate_total ? Math.round((f.actual_cost / f.estimate_total) * 100) : null
  return (
    <>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Tiền thu và chi" description="Lợi nhuận = doanh thu trước VAT trừ khoản chi đã duyệt" />
          <dl className="space-y-2.5 p-5 text-sm">
            <Row label="Hợp đồng và phát sinh (gồm VAT)" value={money(f.revenue)} />
            <Row label="Đã thu của khách" value={money(f.paid_total)} tone="text-emerald-700" />
            <Row label="Khách còn nợ" value={money(f.payment_remaining)} tone={f.payment_remaining ? 'text-red-700' : undefined} />
            <div className="border-t border-slate-100 pt-2.5"><Row label="Dự toán chi phí" value={money(f.estimate_total)} /></div>
            <Row label={`Đã chi${spent === null ? '' : ` (${spent}% dự toán)`}`} value={money(f.actual_cost)} tone={spent !== null && spent > 100 ? 'text-red-700' : undefined} />
            {f.pending_cost > 0 && <Row label="Khoản chi chờ duyệt" value={money(f.pending_cost)} tone="text-amber-700" />}
            <div className="flex items-end justify-between gap-4 rounded-lg bg-slate-50 px-3 py-2.5">
              <dt className="font-semibold text-slate-900">Lợi nhuận{f.actual_cost > 0 && f.margin !== null && <span className="ml-1.5 font-normal text-slate-500">{f.margin}%</span>}</dt>
              {/* Chưa ghi khoản chi nào thì lợi nhuận = doanh thu là con số vô nghĩa */}
              <dd className={cn('text-lg font-bold tabular-nums', f.actual_cost === 0 ? 'text-slate-500' : f.profit >= 0 ? 'text-emerald-700' : 'text-red-700')}>{f.actual_cost === 0 ? 'Chưa có khoản chi' : money(f.profit)}</dd>
            </div>
          </dl>
        </Card>
        <Card>
          <CardHeader title="Công việc" description={`${f.tasks_done}/${f.tasks_total} đã hoàn thành`} />
          <div className="space-y-5 p-5 text-sm">
            <Split title="Đúng hạn hay trễ" left={{ label: 'Đúng hạn', value: f.tasks_on_time, color: 'bg-emerald-600' }} right={{ label: f.tasks_overdue ? `Trễ, gồm ${f.tasks_overdue} việc chưa xong` : 'Trễ', value: f.tasks_late + f.tasks_overdue, color: 'bg-red-600' }} />
            <Split title="Đúng ý ngay lần đầu" left={{ label: 'Đạt ngay', value: f.accepted_first_time, color: 'bg-emerald-600' }} right={{ label: 'Phải làm lại', value: f.reworked, color: 'bg-amber-500' }} />
            <dl className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
              <Mini label="Vấn đề phát sinh" value={`${f.issues_total}${f.issues_open ? `, còn ${f.issues_open}` : ''}`} />
              <Mini label="Yêu cầu thay đổi" value={f.changes_total ? `${f.changes_accepted}/${f.changes_total} chấp nhận` : '0'} />
              <Mini label="Góp ý của khách" value={String(f.customer_comments)} />
              <Mini label="Khách đánh giá" value={f.rating ? `${f.rating}/5` : 'Chưa có'} />
            </dl>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Chi phí theo hạng mục" description="Dự toán so với thực chi đã duyệt" />
        {!f.cost_lines.length && !f.unassigned_cost ? <p className="px-5 py-6 text-sm text-slate-500">Chưa có dự toán hay khoản chi nào.</p> : (
          <div className="scrollbar-thin max-h-96 overflow-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500"><tr>
                <th className="px-5 py-2.5 text-left font-medium">Hạng mục</th><th className="px-3 py-2.5 text-right font-medium">Dự toán</th><th className="px-3 py-2.5 text-right font-medium">Đã chi</th><th className="px-5 py-2.5 text-right font-medium">Còn lại</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {f.cost_lines.map((l, i) => (
                  <tr key={i}>
                    <td className="px-5 py-2.5 text-slate-900">{l.name}{l.category && <span className="block text-xs text-slate-500">{l.category}</span>}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{money(l.estimated)}</td><td className="px-3 py-2.5 text-right tabular-nums">{money(l.actual)}</td>
                    <td className={cn('px-5 py-2.5 text-right font-medium tabular-nums', l.estimated < l.actual ? 'text-red-700' : 'text-slate-700')}>{l.estimated < l.actual ? `Vượt ${money(l.actual - l.estimated)}` : money(l.estimated - l.actual)}</td>
                  </tr>
                ))}
                {f.unassigned_cost > 0 && <tr><td className="px-5 py-2.5 text-slate-600">Khoản chi chưa gắn hạng mục</td><td /><td className="px-3 py-2.5 text-right tabular-nums">{money(f.unassigned_cost)}</td><td /></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><ClipboardCheck className="size-4 text-brand-600" />Chi tiết công việc</h3>
          <Segmented value={filter} onChange={(v: TaskFilter) => { setFilter(v); setAll(false) }} options={[
            { value: 'late', label: 'Trễ hạn', count: lateCount }, { value: 'reworked', label: 'Chưa đúng ý', count: f.tasks.filter((t) => t.returned > 0).length }, { value: 'all', label: 'Tất cả', count: f.tasks.length },
          ]} />
        </div>
        {!tasks.length ? (
          <p className="flex items-center gap-2 px-5 py-6 text-sm text-slate-600"><CheckCircle2 className="size-4 text-emerald-600" />{filter === 'late' ? 'Không có việc nào trễ hạn.' : filter === 'reworked' ? 'Không có việc nào phải làm lại.' : 'Chưa có công việc.'}</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {shown.map((t) => (
              <li key={t.id} className="flex flex-col gap-1.5 px-5 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{t.title}</p>
                  <p className="text-xs text-slate-500">{t.phase} · hạn {date(t.due_date)}{t.finished_at && ` · xong ${date(t.finished_at)}`}{t.actual > 0 && ` · đã chi ${money(t.actual)}`}</p>
                  {t.return_reason && <p className="mt-1 text-xs text-amber-800">Trả lại vì: {t.return_reason}</p>}
                </div>
                <span className="flex shrink-0 flex-wrap gap-1.5">
                  {isLate(t) ? <Badge tone="red" dot={false}>Trễ {t.days_late} ngày</Badge> : t.status === 'done' && <Badge tone="green" dot={false}>Đúng hạn</Badge>}
                  {t.returned > 0 && <Badge tone="amber" dot={false}>Làm lại {t.returned} lần</Badge>}
                  {t.status !== 'done' && <Badge tone="gray" dot={false}>Chưa xong</Badge>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {tasks.length > 8 && <div className="border-t border-slate-100 p-3 text-center"><Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? 'Thu gọn' : `Xem tất cả ${tasks.length} việc`}</Button></div>}
      </Card>
    </>
  )
}

function Row({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return <div className="flex justify-between gap-4"><dt className="text-slate-600">{label}</dt><dd className={cn('font-medium tabular-nums', tone ?? 'text-slate-900')}>{value}</dd></div>
}
function Mini({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-xs text-slate-500">{label}</dt><dd className="font-semibold text-slate-900">{value}</dd></div>
}

interface Part { label: string; value: number; color: string }
function Split({ title, left, right }: { title: string; left: Part; right: Part }) {
  const total = left.value + right.value
  return (
    <div>
      <p className="mb-1.5 font-medium text-slate-700">{title}</p>
      <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-slate-100">{[left, right].filter((s) => s.value > 0).map((s) => <div key={s.color} className={s.color} style={{ width: `${(s.value / total) * 100}%` }} />)}</div>
      <p className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-xs text-slate-600">{[left, right].map((s) => <span key={s.color} className="inline-flex items-center gap-1.5"><span className={cn('size-2 rounded-full', s.color)} />{s.label} <b className="text-slate-900">{s.value}</b></span>)}</p>
    </div>
  )
}
