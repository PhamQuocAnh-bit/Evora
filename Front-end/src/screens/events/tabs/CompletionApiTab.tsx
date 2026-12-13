// T-501 / UC-18 (T-502): tổng quan trước khi hoàn tất + hoàn tất sự kiện (chế độ API).
// Chặn: chưa qua giờ kết thúc / còn công việc chưa xong. Cảnh báo: phải tick "Tôi đã xem các cảnh báo" (Q-T501-4).
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react'
import { Badge } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { Card, CardHeader, EmptyState, StatCard } from '../../../components/ui/Card'
import { Field, Textarea } from '../../../components/ui/Form'
import { Modal } from '../../../components/ui/Overlay'
import { closureApi, type ApiClosureCheck } from '../../../data/api/closure'
import { financeCheck, MARGIN_LEVEL, opsApi } from '../../../data/api/operations'
import { useApi } from '../../../data/api/useApi'
import { userName } from '../../../data/selectors'
import { useStore } from '../../../data/store'
import type { EventRecord } from '../../../types/models'
import { EventReviewPanel } from '../EventReview'
import { compactMoney, dateTime, money } from '../../../utils/format'

const TASK_LABEL: Record<string, string> = { todo: 'Chưa giao', assigned: 'Đã giao', in_progress: 'Đang làm', pending_review: 'Chờ xác nhận', issue: 'Vướng mắc', done: 'Hoàn thành' }

export function CompletionApiTab({ event, canManage, onCompleted }: { event: EventRecord; canManage: boolean; onCompleted: () => void }) {
  const api = useApi()
  const { data } = useStore()
  const [check, setCheck] = useState<ApiClosureCheck | null>(null)
  const [failed, setFailed] = useState(false)
  const [note, setNote] = useState('')
  const [ack, setAck] = useState(false)
  const [confirming, setConfirming] = useState(false)
  // MAJOR-PM-2: chưa hoàn tất ⇒ biên DỰ KIẾN theo tổng dự toán (không dùng thực chi dở dang)
  const [estimateTotal, setEstimateTotal] = useState<number | null>(null)
  const load = useCallback(() => {
    void opsApi.costEstimate(event.id).then((v) => setEstimateTotal(v.estimate_total)).catch(() => setEstimateTotal(null))
    return closureApi.check(event.id).then((c) => { setCheck(c); setFailed(false) }).catch(() => setFailed(true))
  }, [event.id])
  useEffect(() => { void load() }, [load])
  if (failed) return <EmptyState title="Không tải được tổng quan hoàn tất" description="Chỉ QLSK phụ trách / Quản lý xem được." />
  if (!check) return <p className="py-10 text-center text-sm text-slate-500">Đang kiểm tra điều kiện hoàn tất…</p>
  const c = check.closure
  const completed = check.status === 'completed'
  // Đã hoàn tất (có biên bản): biên thực tế từ event_closures; chưa hoàn tất: biên dự kiến theo dự toán
  // MINOR-PM-4: 3 trường hợp – đã hoàn tất có biên bản (thực tế), đã hoàn tất trước UC-18 (thực tế tạm tính theo thực chi đã duyệt),
  // chưa hoàn tất (dự kiến theo tổng dự toán; chưa có dự toán ⇒ "—")
  const mode: 'closed' | 'provisional' | 'planned' = c ? 'closed' : completed ? 'provisional' : 'planned'
  const margin = mode === 'closed' ? financeCheck(c!.revenue_net, c!.total_cost) : mode === 'provisional' ? financeCheck(check.revenue_net, check.actual_cost) : financeCheck(check.revenue_net, estimateTotal ?? 0)
  const noEstimate = mode === 'planned' && !estimateTotal
  const marginText = noEstimate || margin.margin === null ? '—' : `${margin.margin.toFixed(1)}%`
  const marginLabel = { closed: 'Biên thực tế (đã hoàn tất)', provisional: 'Biên thực tế (tạm tính)', planned: 'Biên dự kiến (theo dự toán)' }[mode]
  const marginHint = mode === 'closed' ? MARGIN_LEVEL[margin.level].label
    : mode === 'provisional' ? `${MARGIN_LEVEL[margin.level].label} · theo thực chi đã duyệt ${compactMoney(check.actual_cost)}`
    : noEstimate ? `Chưa có dự toán · thực chi đến nay ${compactMoney(check.actual_cost)}` : `${MARGIN_LEVEL[margin.level].label} · thực chi đến nay ${compactMoney(check.actual_cost)}`
  const ready = check.can_complete && (ack || !check.warnings.length)
  const finish = () => void api.run(() => closureApi.complete(event.id, note.trim() || undefined, ack), 'Hoàn tất sự kiện thành công').then((ok) => { setConfirming(false); if (ok) { void load(); onCompleted() } })
  return (
    <div className="space-y-6">
      <div className="stat-grid sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Công việc hoàn thành" value={`${check.task_done}/${check.task_total}`} icon={<CheckCircle2 className="size-5" />} tone={check.open_tasks.length ? 'amber' : 'green'} hint={`${check.tasks_with_report} việc có báo cáo kết quả`} />
        <StatCard label="Chi phí thực tế (đã duyệt)" value={compactMoney(check.actual_cost)} icon={<AlertTriangle className="size-5" />} tone="blue" hint={check.pending_cost_count ? `${check.pending_cost_count} khoản chờ duyệt (${compactMoney(check.pending_cost)})` : undefined} />
        <StatCard label={marginLabel} value={marginText} icon={<CheckCircle2 className="size-5" />}
          tone={noEstimate ? 'violet' : margin.level === 'target' ? 'green' : margin.level === 'high' ? 'amber' : margin.level === 'no_cost' ? 'violet' : 'red'} hint={`Doanh thu trước VAT ${compactMoney(c ? c.revenue_net : check.revenue_net)} · ${marginHint}`} />
        <StatCard label="Khách còn phải thanh toán" value={compactMoney(check.payment_remaining)} icon={<AlertTriangle className="size-5" />} tone={check.payment_remaining ? 'red' : 'green'} hint={`Đã thu ${compactMoney(check.paid_total)} / ${compactMoney(check.revenue)}`} />
      </div>
      {c ? (
        <Card>
          <CardHeader title="Đã hoàn tất sự kiện" description={`${userName(data, c.completed_by)} · ${dateTime(c.completed_at)}`} />
          <div className="space-y-2 p-5 text-sm">
            <p>Kết quả / ghi chú: {c.result_note || <span className="text-slate-500">(không có)</span>}</p>
            <p>Doanh thu {money(c.revenue)} (trước VAT {money(c.revenue_net)}) · Tổng chi {money(c.total_cost)} · Lãi gộp {money(c.revenue_net - c.total_cost)} · Biên {marginText} ({MARGIN_LEVEL[margin.level].label})</p>
            {!!c.warnings.length && <div><p className="font-medium text-amber-800">Cảnh báo đã xác nhận lúc hoàn tất:</p><ul className="list-disc pl-5 text-amber-800">{c.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>}
          </div>
        </Card>
      ) : completed ? (
        // MINOR-PM-3: hoàn tất trước khi có UC-18 (không có event_closures) – không hiện khung điều kiện
        <Card>
          <CardHeader title="Sự kiện đã hoàn tất" description="Hoàn tất trước khi có biên bản tổng kết – không có số liệu chốt lúc hoàn tất." />
        </Card>
      ) : (
        <Card>
          <CardHeader title="Điều kiện hoàn tất" description={check.end_time ? `Kết thúc tổ chức: ${dateTime(check.end_time)}` : undefined} />
          <div className="space-y-4 p-5 text-sm">
            {check.blockers.length ? (
              <div className="rounded-lg bg-red-50 p-3 text-red-800"><p className="flex items-center gap-2 font-medium"><ShieldAlert className="size-4" />Chưa đủ điều kiện hoàn tất</p><ul className="mt-1 list-disc pl-5">{check.blockers.map((b) => <li key={b}>{b}</li>)}</ul></div>
            ) : <p className="flex items-center gap-2 font-medium text-emerald-700"><CheckCircle2 className="size-4" />Đã qua thời điểm kết thúc và mọi công việc đã hoàn thành.</p>}
            {!!check.open_tasks.length && (
              <div>
                <p className="mb-1 font-medium text-slate-900">Công việc chưa hoàn thành</p>
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {check.open_tasks.map((t) => <li key={t.id} className="flex flex-wrap justify-between gap-2 px-3 py-2"><span>{t.title} <Badge tone="amber">{TASK_LABEL[t.status] ?? t.status}</Badge></span><span className="text-xs text-slate-500">{t.assignee_ids.map((u) => userName(data, u)).join(', ') || 'Chưa giao'}{t.due_date && ` · hạn ${dateTime(t.due_date)}`}</span></li>)}
                </ul>
              </div>
            )}
            {!!check.unresolved_issues.length && <p>Vấn đề chưa giải quyết: {check.unresolved_issues.map((i) => i.title).join('; ')}</p>}
            {!!check.warnings.length && (
              <div className="rounded-lg bg-amber-50 p-3 text-amber-900">
                <p className="font-medium">Nội dung còn tồn tại cần lưu ý</p>
                <ul className="mt-1 list-disc pl-5">{check.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
                {canManage && <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />Tôi đã xem các cảnh báo</label>}
              </div>
            )}
            {canManage && (
              <>
                <Field label="Kết quả / ghi chú hoàn tất">{(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: Sự kiện diễn ra đúng kế hoạch, khách hài lòng" />}</Field>
                <Button variant="success" icon={<CheckCircle2 className="size-4" />} disabled={!ready} onClick={() => setConfirming(true)}>Hoàn tất sự kiện</Button>
              </>
            )}
          </div>
        </Card>
      )}
      {completed && <EventReviewPanel eventId={event.id} canReview={false} />}
      <Modal open={confirming} onClose={() => setConfirming(false)} title="Xác nhận hoàn tất sự kiện" footer={<><Button variant="secondary" onClick={() => setConfirming(false)}>Hủy</Button><Button variant="success" onClick={finish}>Xác nhận</Button></>}>
        <dl className="grid grid-cols-[96px_1fr] sm:grid-cols-[140px_1fr] gap-y-2 text-sm">
          <dt className="text-slate-500">Sự kiện</dt><dd className="font-medium">{check.event_name}</dd>
          <dt className="text-slate-500">Trạng thái</dt><dd>Đang thực hiện → <b>Hoàn thành</b></dd>
          <dt className="text-slate-500">Thời điểm</dt><dd>{dateTime(new Date().toISOString())}</dd>
          {note.trim() && <><dt className="text-slate-500">Ghi chú</dt><dd>{note.trim()}</dd></>}
        </dl>
      </Modal>
    </div>
  )
}
