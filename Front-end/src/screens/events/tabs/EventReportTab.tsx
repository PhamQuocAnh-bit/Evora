// Góp ý GVHD 17/12/2026: báo cáo tổng kết thay cho nút "Hoàn tất". Số liệu do hệ thống tổng hợp (xem được từ lúc đang làm);
// quản lý sự kiện điền đánh giá → gửi quản lý chung duyệt → duyệt xong sự kiện mới đóng và số liệu được chốt.
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Lock, RotateCcw, Save, Send, ShieldAlert, ThumbsUp } from 'lucide-react'
import { Badge } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { Alert, Card, CardHeader, EmptyState } from '../../../components/ui/Card'
import { Field, Segmented, Textarea } from '../../../components/ui/Form'
import { ConfirmDialog } from '../../../components/ui/Overlay'
import { EMPTY_REPORT, reportApi, type CustomerReport, type ReportContent, type ReportStatus, type ReportView } from '../../../data/api/reports'
import { useApi } from '../../../data/api/useApi'
import { userName } from '../../../data/selectors'
import { useStore } from '../../../data/store'
import { PdfButton } from '../../../pdf/PdfButton'
import { customerReportPdf, internalReportPdf } from '../../../pdf/reportPdf'
import type { EventRecord } from '../../../types/models'
import { cn, dateTime, money } from '../../../utils/format'
import { CustomerReportView } from '../CustomerReportView'
import { EventReviewPanel } from '../EventReview'
import { ReportFactsView } from './ReportFactsView'

const STATUS: Record<ReportStatus, { label: string; tone: 'gray' | 'amber' | 'red' | 'green' }> = {
  draft: { label: 'Bản nháp', tone: 'gray' }, submitted: { label: 'Chờ quản lý chung duyệt', tone: 'amber' },
  returned: { label: 'Cần bổ sung', tone: 'red' }, approved: { label: 'Đã duyệt', tone: 'green' },
}
const STEPS = ['Tổng hợp số liệu', 'Quản lý sự kiện đánh giá', 'Quản lý chung duyệt', 'Đóng sự kiện']
const FIELDS: { key: keyof ReportContent; label: string; hint?: string; placeholder: string }[] = [
  { key: 'result_summary', label: 'Kết quả chung', placeholder: 'Sự kiện diễn ra thế nào, đạt mục tiêu nào, số khách thực tế…' },
  { key: 'done_well', label: 'Điều làm đúng ý', placeholder: 'Hạng mục khách hài lòng, cách làm nên giữ…' },
  { key: 'not_as_expected', label: 'Điều chưa đúng ý', placeholder: 'Hạng mục chưa đạt, nguyên nhân, cách đã xử lý…' },
  { key: 'cost_note', label: 'Giải trình chi phí', hint: 'Bắt buộc khi thực chi vượt dự toán', placeholder: 'Vì sao chênh lệch so với dự toán…' },
  { key: 'lessons', label: 'Bài học rút ra', placeholder: 'Điều cần thay đổi ở sự kiện sau…' },
]
const contentOf = (view: ReportView): ReportContent => Object.fromEntries(Object.keys(EMPTY_REPORT).map((k) => [k, view.report?.[k as keyof ReportContent] ?? ''])) as unknown as ReportContent

export function EventReportTab({ event, onCompleted }: { event: EventRecord; onCompleted: () => void }) {
  const api = useApi()
  const { data } = useStore()
  const [view, setView] = useState<ReportView | null>(null)
  const [failed, setFailed] = useState(false)
  const [audience, setAudience] = useState<'internal' | 'customer'>('internal')
  const [customer, setCustomer] = useState<CustomerReport | null>(null)
  const [draft, setDraft] = useState<ReportContent>(EMPTY_REPORT)
  const [dirty, setDirty] = useState(false)
  const [ack, setAck] = useState(false)
  const [dialog, setDialog] = useState<'submit' | 'approve' | 'return' | null>(null)
  const [note, setNote] = useState('')

  const apply = useCallback((v: ReportView) => { setView(v); setFailed(false); setDirty(false); setDraft(contentOf(v)) }, [])
  useEffect(() => { reportApi.get(event.id).then(apply).catch(() => setFailed(true)) }, [event.id, apply])
  useEffect(() => { if (audience === 'customer') reportApi.customer(event.id).then(setCustomer).catch(() => setCustomer(null)) }, [audience, event.id, view])

  if (failed) return <EmptyState title="Không tải được báo cáo" description="Chỉ quản lý sự kiện phụ trách và quản lý chung xem được báo cáo này." />
  if (!view) return <p className="py-10 text-center text-sm text-slate-500">Đang tổng hợp số liệu…</p>

  const { facts, report } = view
  const status = report?.status
  const manager = userName(data, event.event_manager_id)
  const step = status === 'approved' || event.status === 'COMPLETED' ? 4 : status === 'submitted' ? 2 : view.blockers.length ? 0 : 1
  const overBudget = facts.estimate_total > 0 && facts.actual_cost > facts.estimate_total
  const required = (key: keyof ReportContent) => key === 'result_summary' || key === 'customer_summary' || (key === 'cost_note' && overBudget)
  const missing = [...FIELDS, { key: 'customer_summary' as const, label: 'Lời tổng kết gửi khách hàng' }].filter((f) => required(f.key) && !draft[f.key].trim()).map((f) => f.label)
  const set = (key: keyof ReportContent) => (e: { target: { value: string } }) => { setDraft((d) => ({ ...d, [key]: e.target.value })); setDirty(true) }
  const run = (work: () => Promise<ReportView>, message: string, after?: () => void) => {
    void api.run(async () => { apply(await work()) }, message).then((ok) => { if (ok) { setDialog(null); setNote(''); after?.() } })
  }
  const approval = status === 'approved' && report?.reviewed_at ? { name: userName(data, report.reviewed_by ?? undefined), at: report.reviewed_at } : null

  const field = (key: keyof ReportContent, label: string, placeholder: string, hint?: string) => view.can_edit ? (
    <Field key={key} label={label} required={required(key)} hint={hint}>{(id) => <Textarea id={id} rows={3} maxLength={4000} value={draft[key]} onChange={set(key)} placeholder={placeholder} />}</Field>
  ) : (
    <div key={key} className="text-sm"><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-1 whitespace-pre-line text-slate-900">{draft[key] || '—'}</p></div>
  )

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold text-slate-900">Báo cáo tổng kết{status && <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>}</h3>
            <p className="mt-0.5 text-xs text-slate-500">{view.frozen ? `Số liệu chốt lúc duyệt ${dateTime(report?.reviewed_at)}` : `Số liệu đến ${dateTime(facts.as_of)}, tự cập nhật theo công việc và khoản chi`}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented value={audience} onChange={setAudience} options={[{ value: 'internal', label: 'Bản nội bộ' }, { value: 'customer', label: 'Bản gửi khách' }]} />
            {audience === 'internal'
              ? <PdfButton make={() => internalReportPdf(event, facts, draft, manager, approval)}>PDF nội bộ</PdfButton>
              : customer && <PdfButton make={() => customerReportPdf(event, customer, manager)}>PDF gửi khách</PdfButton>}
          </div>
        </div>
        <ol className="grid grid-cols-2 gap-px border-t border-slate-100 bg-slate-100 sm:grid-cols-4">
          {STEPS.map((label, i) => (
            <li key={label} aria-current={i === step ? 'step' : undefined} className={cn('flex items-center gap-2 bg-white px-4 py-3 text-xs', i < step ? 'text-emerald-700' : i === step ? 'font-semibold text-brand-700' : 'text-slate-500')}>
              <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold', i < step ? 'bg-emerald-600 text-white' : i === step ? 'bg-brand-600 text-white' : 'bg-slate-200 text-slate-600')}>{i < step ? '✓' : i + 1}</span>{label}
            </li>
          ))}
        </ol>
      </Card>

      {status === 'returned' && <Alert tone="red" icon={<RotateCcw className="size-4" />} title={`${userName(data, report?.reviewed_by ?? undefined)} yêu cầu bổ sung báo cáo`}>{report?.review_note}</Alert>}
      {approval && <Alert tone="green" icon={<Lock className="size-4" />} title={`${approval.name} đã duyệt lúc ${dateTime(approval.at)}`}>{report?.review_note || 'Sự kiện đã đóng, số liệu không thay đổi nữa.'}</Alert>}

      {audience === 'customer' ? (!customer ? <p className="py-10 text-center text-sm text-slate-500">Đang tải…</p> : (
        <>
          <Alert tone="blue">Khách thấy đúng nội dung dưới đây trên cổng khách hàng.{!customer.approved && ' Lời tổng kết chỉ hiện với khách sau khi báo cáo được duyệt.'}</Alert>
          <CustomerReportView report={customer} preview={customer.approved ? undefined : draft} />
        </>
      )) : (
        <>
          <ReportFactsView facts={facts} />
          <Card>
            <CardHeader title="Đánh giá của quản lý sự kiện" description={view.can_edit ? 'Lưu nháp được từ lúc đang triển khai, gửi duyệt khi sự kiện đã kết thúc.' : report ? `${userName(data, report.updated_by)} · ${dateTime(report.updated_at)}` : undefined} />
            <div className="grid gap-4 p-5 lg:grid-cols-2">
              {FIELDS.map((f) => field(f.key, f.label, f.placeholder, f.hint))}
              <div className="grid gap-4 rounded-lg bg-brand-50/60 p-4 ring-1 ring-brand-200 lg:col-span-2 lg:grid-cols-2">
                <p className="text-sm font-semibold text-brand-900 lg:col-span-2">Phần gửi khách hàng</p>
                {field('customer_summary', 'Lời tổng kết gửi khách hàng', 'Cảm ơn khách, nêu kết quả đã bàn giao…')}
                {field('customer_recommendation', 'Đề xuất cho lần sau', 'Gợi ý cho sự kiện tiếp theo của khách…')}
              </div>
            </div>

            {(view.can_edit || view.can_review) && (
              <div className="space-y-3 border-t border-slate-100 p-5 text-sm">
                {view.blockers.length > 0 && (
                  <div className="rounded-lg bg-red-50 p-3 text-red-800">
                    <p className="flex items-center gap-2 font-medium"><ShieldAlert className="size-4" />{view.can_edit ? 'Chưa gửi duyệt được' : 'Chưa đóng được sự kiện'}</p>
                    <ul className="mt-1 list-disc pl-5">{view.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
                  </div>
                )}
                {view.warnings.length > 0 && (
                  <div className="rounded-lg bg-amber-50 p-3 text-amber-900">
                    <p className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4" />Còn tồn tại, cần lưu ý</p>
                    <ul className="mt-1 list-disc pl-5">{view.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
                    {view.can_edit && !view.blockers.length && <label className="mt-2 flex items-center gap-2 font-medium"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />Tôi đã xem các cảnh báo</label>}
                  </div>
                )}
                {view.can_edit && (
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {missing.length > 0 && !view.blockers.length && <span className="mr-auto text-xs text-slate-500">Còn thiếu: {missing.join(', ')}</span>}
                    <Button variant="secondary" icon={<Save className="size-4" />} disabled={api.busy || !dirty} onClick={() => run(() => reportApi.save(event.id, draft), 'Đã lưu nháp báo cáo')}>Lưu nháp</Button>
                    <Button icon={<Send className="size-4" />} disabled={api.busy || !!view.blockers.length || !!missing.length || (!!view.warnings.length && !ack)} onClick={() => setDialog('submit')}>Gửi quản lý chung duyệt</Button>
                  </div>
                )}
                {view.can_review && (
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => setDialog('return')}>Trả lại để bổ sung</Button>
                    <Button variant="success" icon={<ThumbsUp className="size-4" />} disabled={!!view.blockers.length} onClick={() => setDialog('approve')}>Duyệt và đóng sự kiện</Button>
                  </div>
                )}
              </div>
            )}
          </Card>
        </>
      )}
      {event.status === 'COMPLETED' && <EventReviewPanel eventId={event.id} canReview={false} />}

      <ConfirmDialog open={dialog === 'submit'} onClose={() => setDialog(null)} title="Gửi báo cáo để duyệt?" message="Trong lúc chờ duyệt bạn không sửa được báo cáo. Sự kiện đóng khi quản lý chung duyệt." confirmLabel="Gửi duyệt"
        onConfirm={() => run(async () => { await reportApi.save(event.id, draft); return reportApi.submit(event.id, ack) }, 'Đã gửi báo cáo cho quản lý chung duyệt')} />
      <ConfirmDialog open={dialog === 'approve'} onClose={() => setDialog(null)} tone="success" title="Duyệt báo cáo và đóng sự kiện?" message={`Lợi nhuận ${money(facts.profit)}. Số liệu được chốt và khách nhận được bản tổng kết.`} confirmLabel="Duyệt và đóng"
        onConfirm={() => run(() => reportApi.review(event.id, 'approve', note.trim() || undefined), 'Đã duyệt báo cáo, sự kiện đã đóng', onCompleted)}>
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nhận xét (không bắt buộc)" aria-label="Nhận xét" />
      </ConfirmDialog>
      <ConfirmDialog open={dialog === 'return'} onClose={() => setDialog(null)} tone="danger" blocked={!note.trim() && 'Vui lòng nhập nội dung cần bổ sung.'} title="Trả báo cáo để bổ sung?" message="Quản lý sự kiện sẽ nhận được nội dung bạn ghi." confirmLabel="Trả lại"
        onConfirm={() => run(() => reportApi.review(event.id, 'return', note.trim()), 'Đã trả báo cáo để bổ sung')}>
        <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nội dung cần bổ sung *" aria-label="Nội dung cần bổ sung" />
      </ConfirmDialog>
    </div>
  )
}
