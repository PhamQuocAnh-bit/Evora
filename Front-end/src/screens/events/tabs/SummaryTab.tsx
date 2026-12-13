import { useState } from 'react'
import { Award, CheckCircle2, Star } from 'lucide-react'
import { Button } from '../../../components/ui/Button'
import { Alert, Card, CardHeader } from '../../../components/ui/Card'
import { Field, Textarea } from '../../../components/ui/Form'
import { ConfirmDialog } from '../../../components/ui/Overlay'
import { useToast } from '../../../components/ui/Toast'
import { eventApi } from '../../../data/api/endpoints'
import { useApi } from '../../../data/api/useApi'
import { costSummary, paymentSummary } from '../../../data/selectors'
import { useStore } from '../../../data/store'
import type { EventRecord } from '../../../types/models'
import { cn, date, money, uid } from '../../../utils/format'

/** UC-18 / FR-29: tổng kết kết quả, chi phí, doanh thu, lợi nhuận và hoàn tất sự kiện */
export function SummaryTab({ event, canManage, showFinance }: { event: EventRecord; canManage: boolean; showFinance: boolean }) {
  const { data, commit } = useStore()
  const toast = useToast()
  const tasks = data.tasks.filter((task) => task.event_id === event.id)
  const costs = costSummary(data, event.id)
  const payments = paymentSummary(data, event.id)
  const profit = event.contract_value - costs.spent
  const margin = Math.round((profit / Math.max(1, event.contract_value)) * 100)
  const unfinished = tasks.filter((task) => task.status !== 'DONE').length
  const openIssues = data.issues.filter((issue) => issue.event_id === event.id && issue.status !== 'RESOLVED').length

  const [result, setResult] = useState(event.summary?.result ?? '')
  const [lessons, setLessons] = useState(event.summary?.lessons ?? '')
  const [rating, setRating] = useState(event.summary?.rating ?? 0)
  const [confirm, setConfirm] = useState(false)
  const api = useApi()
  const completed = event.status === 'COMPLETED'

  const complete = () => {
    if (api.apiMode) {
      api.run(() => eventApi.transition(event.id, 'completed', [result, lessons].filter(Boolean).join(' | ')), 'Sự kiện đã được hoàn tất', 'Báo cáo tổng kết đã được lưu.')
      return
    }
    const now = new Date().toISOString()
    commit((draft) => {
      const target = draft.events.find((item) => item.id === event.id)
      if (target) { target.status = 'COMPLETED'; target.summary = { result, lessons, rating, completed_at: now } }
      draft.notifications.unshift({ id: uid('n'), user_role: 'CUSTOMER', title: 'Sự kiện đã hoàn tất', body: event.name, link: `/khach-hang/su-kien/${event.id}`, read: false, created_at: now })
    }, { entity_type: 'EVENT', entity_id: event.id, action: 'Hoàn tất sự kiện', from_status: event.status, to_status: 'COMPLETED' })
    toast.success('Sự kiện đã được hoàn tất', 'Báo cáo tổng kết đã được lưu.')
  }

  const metrics = [
    { label: 'Công việc hoàn thành', value: `${tasks.length - unfinished}/${tasks.length}` },
    ...(showFinance ? [
      { label: 'Doanh thu (giá trị HĐ)', value: money(event.contract_value) },
      { label: 'Tổng chi phí', value: money(costs.spent) },
      { label: 'Lợi nhuận gộp', value: <span className={profit >= 0 ? 'text-emerald-600' : 'text-red-600'}>{money(profit)} ({margin}%)</span> },
      { label: 'Đã thu từ khách hàng', value: money(payments.paid) },
      { label: 'Chênh lệch so với ngân sách', value: <span className={costs.spent > event.budget ? 'text-red-600' : 'text-emerald-600'}>{money(event.budget - costs.spent)}</span> },
    ] : []),
  ]

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-1">
        <CardHeader title="Chỉ số tổng kết" />
        <dl className="divide-y divide-slate-100">
          {metrics.map((item) => (
            <div key={item.label} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <dt className="text-slate-500">{item.label}</dt>
              <dd className="text-right font-semibold text-slate-900 tabular-nums">{item.value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card className="xl:col-span-2">
        <CardHeader title={completed ? 'Báo cáo tổng kết' : 'Tổng kết & hoàn tất sự kiện'} description={completed && event.summary ? `Hoàn tất ngày ${date(event.summary.completed_at)}` : 'Ghi nhận kết quả, đánh giá và bài học kinh nghiệm'} />
        <div className="space-y-5 p-5">
          {completed && <Alert tone="green" icon={<Award className="size-4" />} title="Sự kiện đã hoàn tất thành công">Cảm ơn toàn bộ đội ngũ đã đồng hành.</Alert>}
          {!completed && canManage && (unfinished > 0 || openIssues > 0) && (
            <Alert tone="amber" title="Chưa đủ điều kiện hoàn tất">
              Còn {unfinished} công việc chưa hoàn thành{openIssues > 0 && ` và ${openIssues} vấn đề chưa xử lý`}. Bạn vẫn có thể hoàn tất nếu đã thống nhất với khách hàng.
            </Alert>
          )}
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">Mức độ hài lòng của khách hàng</p>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((value) => (
                <button key={value} type="button" disabled={completed || !canManage} onClick={() => setRating(value)} aria-label={`${value} sao`} className="disabled:cursor-default">
                  <Star className={cn('size-7 transition', value <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300 hover:text-amber-300')} />
                </button>
              ))}
            </div>
          </div>
          <Field label="Kết quả thực hiện">
            {(id) => <Textarea id={id} rows={3} value={result} disabled={completed || !canManage} onChange={(e) => setResult(e.target.value)} placeholder="Số khách tham dự, mức độ hoàn thành kịch bản, phản hồi của khách hàng..." />}
          </Field>
          <Field label="Bài học kinh nghiệm / ghi chú đánh giá">
            {(id) => <Textarea id={id} rows={3} value={lessons} disabled={completed || !canManage} onChange={(e) => setLessons(e.target.value)} />}
          </Field>
          {!completed && canManage && (
            <div className="flex justify-end">
              <Button variant="success" icon={<CheckCircle2 className="size-4" />} disabled={!result.trim() || !['IN_PROGRESS', 'ASSIGNED'].includes(event.status)} onClick={() => setConfirm(true)}>Hoàn tất sự kiện</Button>
            </div>
          )}
        </div>
      </Card>

      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={complete} tone="success" title="Hoàn tất sự kiện?" message="Sau khi hoàn tất, thông tin sự kiện và báo cáo tổng kết sẽ được khóa lại." confirmLabel="Hoàn tất" />
    </div>
  )
}
