// T-402 / UC-14 (T-404): theo dõi và ghi nhận thanh toán của khách (chế độ API).
// QLSK phụ trách: lập kế hoạch đợt (tổng = báo giá gồm VAT + phát sinh đã chấp nhận), ghi nhận kèm chứng từ, ghi kết quả trao đổi (3a5).
// Kế toán: xác nhận / từ chối (lý do, số thực nhận – 12b). Quản lý: chỉ xem.
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileDown, Pencil, Plus, Trash2, Wallet } from 'lucide-react'
import { Badge } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { Card, CardHeader, EmptyState, StatCard } from '../../../components/ui/Card'
import { Field, Input, Select } from '../../../components/ui/Form'
import { Modal } from '../../../components/ui/Overlay'
import { useToast } from '../../../components/ui/Toast'
import { opsApi, PAYMENT_METHOD, type ApiChangeRequest, type PaymentMethod } from '../../../data/api/operations'
import { INSTALLMENT_STATUS, RECORD_STATUS, paymentApi, type ApiInstallment, type ApiPaymentRecord, type ApiPaymentView, type PlanLineInput } from '../../../data/api/payments'
import { FILE_ACCEPT, fileApi, fileProblem, type ApiFileView } from '../../../data/api/tasks'
import { useApi } from '../../../data/api/useApi'
import type { EventRecord } from '../../../types/models'
import { compactMoney, date, dateTime, money } from '../../../utils/format'

const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
/**
 * Gợi ý hạn từ tên đợt theo điều kiện trên báo giá: "trước sự kiện 7 ngày", "sau nghiệm thu", "khi ký hợp đồng"…
 * Không đoán được thì để trống để người lập tự chọn, không mặc định hôm nay.
 */
function suggestedDue(name: string, event: { start_time?: string; end_time?: string }): string {
  const text = name.toLowerCase()
  const days = Number(text.match(/(\d+)\s*ngày/)?.[1])
  const shift = (from: string, by: number) => {
    const day = new Date(new Date(from).getTime() + 7 * 3600_000 + by * 86_400_000).toISOString().slice(0, 10)
    return day < today() ? today() : day
  }
  if (/(^|\s)ký(\s|$)|cọc/.test(text)) return today()
  if (text.includes('trước') && event.start_time) return shift(event.start_time, -(days || 1))
  if (/sau|nghiệm thu|quyết toán/.test(text) && event.start_time) return shift(event.end_time || event.start_time, days || 7)
  return ''
}
const parse = (value: string) => Number(value.replace(/\D/g, '')) || 0
const fmt = (value: number) => (value ? value.toLocaleString('vi-VN') : '')

/** Mở chứng từ qua URL ký ngắn hạn của File Service */
export async function openFile(id: string) {
  const { url } = await fileApi.downloadUrl(id)
  window.open(url, '_blank', 'noopener')
}

type PaymentEvent = Pick<EventRecord, 'id' | 'status'> & Partial<Pick<EventRecord, 'start_time' | 'end_time'>>

export function PaymentsApiTab({ event, canManage, canConfirm }: { event: PaymentEvent; canManage: boolean; canConfirm: boolean }) {
  const api = useApi()
  const [view, setView] = useState<ApiPaymentView | null>(null)
  const [failed, setFailed] = useState(false)
  const [planning, setPlanning] = useState(false)
  const [recording, setRecording] = useState<ApiInstallment | null>(null)
  const [rejecting, setRejecting] = useState<ApiPaymentRecord | null>(null)
  const load = useCallback(() => paymentApi.view(event.id).then((v) => { setView(v); setFailed(false) }).catch(() => setFailed(true)), [event.id])
  useEffect(() => { void load() }, [load])
  if (failed) return <EmptyState title="Không xem được thông tin thanh toán" description="Bạn không có quyền hoặc máy chủ chưa sẵn sàng." />
  if (!view) return <p className="py-10 text-center text-sm text-slate-500">Đang tải thông tin thanh toán…</p>
  const cancelled = event.status === 'CANCELLED'
  const confirm = (r: ApiPaymentRecord) => void api.run(() => paymentApi.confirm(r.id), 'Đã xác nhận số tiền đã nhận').then((ok) => { if (ok) void load() })
  return (
    <div className="space-y-6">
      <div className="stat-grid sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Phải thu" value={compactMoney(view.required_total)} icon={<Wallet className="size-5" />} hint={view.change_total ? `Báo giá ${compactMoney(view.quotation_total)} + phát sinh ${compactMoney(view.change_total)}` : 'Báo giá đã chấp nhận (gồm VAT)'} />
        <StatCard label="Đã thu (Kế toán xác nhận)" value={compactMoney(view.paid_total)} icon={<CheckCircle2 className="size-5" />} tone="green" />
        <StatCard label="Chờ xác nhận" value={compactMoney(view.submitted_total)} icon={<Wallet className="size-5" />} tone="amber" />
        <StatCard label="Còn phải thu" value={compactMoney(view.remaining)} icon={<AlertTriangle className="size-5" />} tone={view.overdue_count ? 'red' : 'blue'} hint={view.overdue_count ? `${view.overdue_count} đợt quá hạn` : undefined} />
      </div>
      {view.scheduled_total !== view.required_total && view.installments.length > 0 && (
        <p className="rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-800">Tổng các đợt ({money(view.scheduled_total)}) chưa khớp số phải thu ({money(view.required_total)}) – có phát sinh mới, cần cập nhật kế hoạch.</p>
      )}
      <Card>
        <CardHeader title="Các đợt thanh toán" description={view.payment_schedule ? `Điều kiện trên báo giá: ${view.payment_schedule}` : undefined}
          action={canManage && !cancelled && <Button size="sm" variant={view.installments.length ? 'secondary' : 'primary'} icon={view.installments.length ? <Pencil className="size-4" /> : <Plus className="size-4" />} onClick={() => setPlanning(true)}>{view.installments.length ? 'Sửa kế hoạch' : 'Lập kế hoạch thanh toán'}</Button>} />
        {view.installments.length ? (
          <ul className="divide-y divide-slate-100">
            {view.installments.map((i) => (
              <InstallmentRow key={i.id} item={i} canManage={canManage && !cancelled} canConfirm={canConfirm} onRecord={() => setRecording(i)} onConfirm={confirm} onReject={setRejecting} onChanged={load} />
            ))}
          </ul>
        ) : <EmptyState title="Chưa có kế hoạch thanh toán" description={canManage ? 'Lập các đợt theo điều kiện thanh toán đã thỏa thuận với khách.' : 'QLSK phụ trách chưa lập kế hoạch.'} />}
      </Card>
      {planning && <PlanModal event={event} view={view} onClose={() => setPlanning(false)} onSaved={(v) => { setView(v); setPlanning(false) }} />}
      {recording && <RecordModal installment={recording} onClose={() => setRecording(null)} onSaved={() => { setRecording(null); void load() }} />}
      {rejecting && <RejectModal record={rejecting} onClose={() => setRejecting(null)} onSaved={() => { setRejecting(null); void load() }} />}
    </div>
  )
}

function InstallmentRow({ item, canManage, canConfirm, onRecord, onConfirm, onReject, onChanged }: {
  item: ApiInstallment; canManage: boolean; canConfirm: boolean; onRecord: () => void; onConfirm: (r: ApiPaymentRecord) => void; onReject: (r: ApiPaymentRecord) => void; onChanged: () => void
}) {
  const api = useApi()
  const [note, setNote] = useState('')
  const st = INSTALLMENT_STATUS[item.status]
  const open = item.status !== 'confirmed' && item.remaining - item.submitted_amount > 0
  return (
    <li className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium text-slate-900">Đợt {item.installment_no}: {item.name} <Badge tone={st.tone}>{st.label}</Badge>{item.change_request_id && <Badge tone="violet" dot={false}>Phát sinh</Badge>}</p>
          <p className="text-xs text-slate-500">Hạn {date(item.due_date)} · Đã thu {money(item.paid_amount)} / {money(item.amount)}{item.submitted_amount > 0 && ` · chờ xác nhận ${money(item.submitted_amount)}`}</p>
          {item.reject_reason && item.status === 'rejected' && <p className="mt-1 text-xs text-orange-700">Kế toán: {item.reject_reason}</p>}
          {item.customer_proof_at && item.status !== 'confirmed' && <p className="mt-1 text-xs font-medium text-blue-700">Khách đã gửi chứng từ ({dateTime(item.customer_proof_at)}) – chờ ghi nhận{item.customer_proof_file_id && <> · <button type="button" className="underline" onClick={() => void openFile(item.customer_proof_file_id!)}>xem</button></>}</p>}
        </div>
        {canManage && open && <Button size="sm" icon={<Plus className="size-4" />} onClick={onRecord}>Ghi nhận thanh toán</Button>}
      </div>
      {!!item.records.length && (
        <ul className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs">
          {item.records.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <b className="tabular-nums">{money(r.amount)}</b> · {date(r.paid_at)} · {PAYMENT_METHOD[r.payment_method] ?? r.payment_method}
                {r.note && <span className="text-slate-500"> · {r.note}</span>} <Badge tone={RECORD_STATUS[r.status].tone}>{RECORD_STATUS[r.status].label}</Badge>
                {r.reject_reason && <span className="block text-red-700">Lý do: {r.reject_reason}{r.received_amount !== null && ` (thực nhận ${money(r.received_amount)})`}</span>}
              </span>
              <span className="flex gap-1">
                <Button size="sm" variant="ghost" icon={<FileDown className="size-4" />} onClick={() => void api.run(() => openFile(r.evidence_file_id))}>Chứng từ</Button>
                {canConfirm && r.status === 'submitted' && <>
                  <Button size="sm" variant="ghost" icon={<CheckCircle2 className="size-4 text-emerald-600" />} onClick={() => onConfirm(r)}>Xác nhận</Button>
                  <Button size="sm" variant="ghost" onClick={() => onReject(r)}>Từ chối</Button>
                </>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!!item.notes.length && (
        <ul className="space-y-1 text-xs text-slate-600">
          {item.notes.map((n) => <li key={n.id}>· {n.note} <span className="text-slate-500">({dateTime(n.created_at)})</span></li>)}
        </ul>
      )}
      {canManage && item.status !== 'confirmed' && (
        <div className="flex gap-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Kết quả trao đổi với khách (nếu có)" />
          <Button size="sm" variant="secondary" disabled={!note.trim()} onClick={() => void api.run(() => paymentApi.note(item.id, note.trim()), 'Đã lưu kết quả trao đổi').then((ok) => { if (ok) { setNote(''); onChanged() } })}>Lưu</Button>
        </div>
      )}
    </li>
  )
}

interface Row { id?: string; name: string; amount: string; due_date: string; change_request_id: string }

function PlanModal({ event, view, onClose, onSaved }: { event: PaymentEvent; view: ApiPaymentView; onClose: () => void; onSaved: (v: ApiPaymentView) => void }) {
  const toast = useToast()
  const [changes, setChanges] = useState<ApiChangeRequest[]>([])
  const initial: Row[] = view.installments.length
    ? view.installments.map((i) => ({ id: i.id, name: i.name, amount: String(i.amount), due_date: i.due_date, change_request_id: i.change_request_id ?? '' }))
    : (view.suggestion.length ? view.suggestion : [{ name: 'Thanh toán 100%', percent: 100, amount: view.quotation_total }]).map((s) => ({ name: s.name, amount: String(s.amount), due_date: suggestedDue(s.name, event), change_request_id: '' }))
  const [rows, setRows] = useState<Row[]>(initial)
  const [saving, setSaving] = useState(false)
  useEffect(() => { void opsApi.changeRequests(event.id).then((list) => setChanges(list.filter((c) => c.status === 'accepted' && (c.cost_impact ?? 0) > 0))).catch(() => setChanges([])) }, [event.id])
  const total = rows.reduce((s, r) => s + parse(r.amount), 0)
  const diff = total - view.required_total
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const unplanned = changes.filter((c) => !rows.some((r) => r.change_request_id === c.id))
  const save = async () => {
    setSaving(true)
    try {
      const lines: PlanLineInput[] = rows.map((r) => ({ id: r.id, name: r.name.trim(), amount: parse(r.amount), due_date: r.due_date, change_request_id: r.change_request_id || null }))
      onSaved(await paymentApi.setPlan(event.id, lines))
      toast.success('Đã lưu kế hoạch thanh toán')
    } catch (e) {
      toast.error((e as { detail?: string; message?: string }).detail ?? (e as Error).message ?? 'Không lưu được kế hoạch')
    } finally { setSaving(false) }
  }
  return (
    <Modal open onClose={onClose} size="xl" title="Kế hoạch thanh toán" description={`Tổng các đợt phải bằng ${money(view.required_total)} (báo giá gồm VAT${view.change_total ? ` + phát sinh ${money(view.change_total)}` : ''}).`}
      footer={<><Button variant="secondary" onClick={onClose}>Hủy</Button><Button disabled={saving || diff !== 0 || rows.some((r) => !r.name.trim() || !parse(r.amount) || !r.due_date)} onClick={() => void save()}>Lưu kế hoạch</Button></>}>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={r.id ?? `n${i}`} className="grid grid-cols-2 items-center gap-2 max-sm:rounded-lg max-sm:border max-sm:border-slate-200 max-sm:p-3 max-sm:[&>:first-child]:col-span-full sm:grid-cols-[minmax(0,1fr)_140px_150px_minmax(0,180px)_auto]">
            <Input value={r.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Tên đợt *" />
            <Input inputMode="numeric" className="text-right" value={fmt(parse(r.amount))} onChange={(e) => set(i, { amount: e.target.value })} placeholder="Số tiền *" />
            <Input type="date" value={r.due_date} onChange={(e) => set(i, { due_date: e.target.value })} aria-label="Hạn thanh toán" />
            <Select value={r.change_request_id} onChange={(e) => set(i, { change_request_id: e.target.value })} placeholder="Theo báo giá"
              options={changes.map((c) => ({ value: c.id, label: `Phát sinh ${c.code}: ${c.title}` }))} />
            <Button size="sm" variant="ghost" aria-label="Xóa đợt" icon={<Trash2 className="size-4" />} onClick={() => setRows(rows.filter((_, j) => j !== i))} />
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setRows([...rows, { name: '', amount: '', due_date: today(), change_request_id: '' }])}>Thêm đợt</Button>
          {unplanned.map((c) => <Button key={c.id} size="sm" variant="secondary" onClick={() => setRows([...rows, { name: `Phát sinh: ${c.title}`.slice(0, 150), amount: String(c.cost_impact ?? 0), due_date: today(), change_request_id: c.id }])}>+ Đợt phát sinh {c.code} ({money(c.cost_impact ?? 0)})</Button>)}
        </div>
        <p className={diff === 0 ? 'text-sm text-emerald-700' : 'text-sm text-red-600'}>Tổng {money(total)} {diff === 0 ? '– khớp số phải thu' : `– chênh lệch ${money(diff)}`}</p>
        {rows.some((r) => !r.due_date) ? <p className="text-sm text-red-600">Chọn hạn thanh toán cho mọi đợt.</p>
          : !view.installments.length && <p className="text-xs text-slate-500">Hạn được gợi ý theo ngày sự kiện – chỉnh lại nếu hợp đồng ghi khác.</p>}
      </div>
    </Modal>
  )
}

function RecordModal({ installment, onClose, onSaved }: { installment: ApiInstallment; onClose: () => void; onSaved: () => void }) {
  const api = useApi()
  const toast = useToast()
  const left = installment.remaining - installment.submitted_amount
  const [form, setForm] = useState({ amount: String(left), paid_at: today(), method: 'bank_transfer' as PaymentMethod, note: '', file: installment.customer_proof_file_id ?? '' })
  const [files, setFiles] = useState<ApiFileView[]>([])
  const [uploading, setUploading] = useState(false)
  const [key] = useState(() => crypto.randomUUID())
  const loadFiles = useCallback(() => fileApi.list('payment', installment.id).then((f) => setFiles(f.filter((x) => x.status === 'active'))).catch(() => setFiles([])), [installment.id])
  useEffect(() => { void loadFiles() }, [loadFiles])
  const upload = async (file: File) => {
    const problem = fileProblem(file)
    if (problem) { toast.error(problem); return }
    setUploading(true)
    try {
      const done = await fileApi.upload(file, 'payment', installment.id, 'payment_proof')
      await loadFiles()
      setForm((f) => ({ ...f, file: done.id }))
      toast.success('Đã tải chứng từ')
    } catch (e) { toast.error((e as Error).message) } finally { setUploading(false) }
  }
  const amount = parse(form.amount)
  // UC-13 7a: bấm Lưu khi còn thiếu thì chỉ rõ từng ô cần bổ sung, không khóa nút im lặng
  const [tried, setTried] = useState(false)
  const problems = {
    amount: !amount ? 'Nhập số tiền khách đã thanh toán.' : amount > left ? `Không vượt quá số còn phải thu (${money(left)}).` : undefined,
    paid_at: !form.paid_at ? 'Chọn ngày thanh toán.' : undefined,
    file: !form.file ? 'Tải lên hoặc chọn chứng từ thanh toán.' : undefined,
  }
  const shown: Partial<typeof problems> = tried ? problems : {}
  const save = () => {
    if (Object.values(problems).some(Boolean)) { setTried(true); return }
    void api.run(() => paymentApi.record(installment.id, { amount, paid_at: form.paid_at, payment_method: form.method, note: form.note.trim() || undefined, evidence_file_id: form.file, idempotency_key: key }), 'Đã ghi nhận – chờ Kế toán xác nhận').then((ok) => { if (ok) onSaved() })
  }
  return (
    <Modal open onClose={onClose} title={`Ghi nhận thanh toán – ${installment.name}`} description={`Còn phải thu của đợt: ${money(left)}. Khoản ghi nhận chờ Kế toán xác nhận.`}
      footer={<><Button variant="secondary" onClick={onClose}>Hủy</Button>
        <Button loading={api.busy || uploading} onClick={save}>Lưu</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Số tiền khách thanh toán" required error={shown.amount}>{(id) => <Input id={id} invalid={!!shown.amount} inputMode="numeric" className="text-right" value={fmt(amount)} onChange={(e) => setForm({ ...form, amount: e.target.value })} />}</Field>
        <Field label="Ngày thanh toán" required error={shown.paid_at}>{(id) => <Input id={id} invalid={!!shown.paid_at} type="date" max={today()} value={form.paid_at} onChange={(e) => setForm({ ...form, paid_at: e.target.value })} />}</Field>
        <Field label="Phương thức thanh toán" required>{(id) => <Select id={id} value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as PaymentMethod })} options={Object.entries(PAYMENT_METHOD).map(([value, label]) => ({ value, label }))} />}</Field>
        <Field label="Nội dung / ghi chú">{(id) => <Input id={id} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="VD: UNC số …" />}</Field>
        <Field label="Chứng từ thanh toán" required error={shown.file} className="sm:col-span-2">{(id) => (
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-56 flex-1"><Select id={id} value={form.file} onChange={(e) => setForm({ ...form, file: e.target.value })} placeholder={files.length ? 'Chọn chứng từ đã có' : 'Chưa có chứng từ – tải lên'} options={files.map((f) => ({ value: f.id, label: `${f.title || f.original_name} · ${dateTime(f.uploaded_at)}` }))} /></div>
            <label className="cursor-pointer text-sm font-medium text-blue-700 hover:underline">
              <input type="file" accept={FILE_ACCEPT} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f) }} />
              {uploading ? 'Đang tải…' : '+ Tải chứng từ'}
            </label>
          </div>
        )}</Field>
      </div>
    </Modal>
  )
}

export function RejectModal({ record, onClose, onSaved }: { record: ApiPaymentRecord; onClose: () => void; onSaved: () => void }) {
  const api = useApi()
  const [reason, setReason] = useState('')
  const [mismatch, setMismatch] = useState(false)
  const [received, setReceived] = useState('')
  return (
    <Modal open onClose={onClose} title="Từ chối xác nhận thanh toán" description={`Khoản ${money(record.amount)} ngày ${date(record.paid_at)} sẽ chuyển về "Cần kiểm tra" và báo QLSK.`}
      footer={<><Button variant="secondary" onClick={onClose}>Hủy</Button>
        <Button disabled={!reason.trim() || (mismatch && !received)} onClick={() => void api.run(() => paymentApi.reject(record.id, reason.trim(), mismatch ? parse(received) : undefined), 'Đã từ chối – đã báo QLSK').then((ok) => { if (ok) onSaved() })}>Từ chối</Button></>}>
      <div className="space-y-3">
        <Field label="Lý do" required>{(id) => <Input id={id} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="VD: Chứng từ không rõ / sai số tài khoản" />}</Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mismatch} onChange={(e) => setMismatch(e.target.checked)} />Số tiền thực nhận không khớp</label>
        {mismatch && <Field label="Số tiền thực nhận" required>{(id) => <Input id={id} inputMode="numeric" className="text-right" value={fmt(parse(received))} onChange={(e) => setReceived(e.target.value)} />}</Field>}
      </div>
    </Modal>
  )
}
