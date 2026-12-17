// GĐ6 – góp ý GVHD 16/11/2026: ghi chú cho nhân viên thực hiện để lưu vết khi có thay đổi, vấn đề cần xác nhận / xử lý;
// chi phí thực tế của gói công việc (so với dự toán). Máy chủ quyết định quyền (thành viên đội xem, người ghi / QLSK đóng).
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Receipt, StickyNote } from 'lucide-react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { ChipMulti } from '../../components/ui/Choice'
import { Input, Select, Textarea } from '../../components/ui/Form'
import { useToast } from '../../components/ui/Toast'
import type { ApiCost } from '../../data/api/contracts'
import { COST_STATUS, NOTE_KIND, PAYMENT_METHOD, opsApi, type ApiTaskCosts, type ApiTaskNote, type NoteKind, type PaymentMethod } from '../../data/api/operations'
import { FILE_ACCEPT, fileApi, fileProblem, taskApi, type ApiFileView } from '../../data/api/tasks'
import { useApi } from '../../data/api/useApi'
import { userName } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import { cn, dateTime, money } from '../../utils/format'

const QUICK: Record<NoteKind, string[]> = {
  info: ['Đã liên hệ nhà cung cấp', 'Đã gửi file cho khách', 'Đã khảo sát địa điểm'],
  change: ['Khách đổi số lượng', 'Nhà cung cấp đổi lịch', 'Đổi thiết bị tương đương'],
  issue: ['Nhà cung cấp giao trễ', 'Thiếu nhân sự', 'Thiết bị lỗi', 'Vượt dự toán'],
  need_confirm: ['Cần QLSK duyệt chi phí', 'Cần khách xác nhận nội dung', 'Cần chốt số lượng'],
}

export function TaskNotesPanel({ taskId, canResolveAll, eventId }: { taskId: string; canResolveAll: boolean; eventId?: string }) {
  const { data } = useStore()
  const user = useCurrentUser()
  const api = useApi()
  const [notes, setNotes] = useState<ApiTaskNote[] | null>(null)
  const [kind, setKind] = useState<NoteKind>('info')
  const [content, setContent] = useState('')
  const [resolving, setResolving] = useState<string | null>(null)
  const [resolution, setResolution] = useState('')
  const load = useCallback(() => opsApi.taskNotes(taskId).then(setNotes).catch(() => setNotes([])), [taskId])
  useEffect(() => { void load() }, [load])

  const add = () => api.run(() => opsApi.addTaskNote(taskId, { kind, content: content.trim() }), 'Đã ghi chú').then((ok) => { if (ok) { setContent(''); void load() } })
  const resolve = (id: string) => api.run(() => opsApi.resolveTaskNote(id, resolution.trim()), 'Đã xử lý').then((ok) => { if (ok) { setResolving(null); setResolution(''); void load() } })
  const open = notes?.filter((n) => n.status === 'open').length ?? 0
  // T-403: QLSK / Quản lý chuyển vướng mắc / cần xác nhận thành vấn đề UC-15 (theo dõi ở tab Vấn đề)
  const promote = (id: string) => api.run(() => opsApi.promoteTaskNote(id, {}), 'Đã chuyển thành vấn đề – theo dõi ở tab Vấn đề').then((ok) => { if (ok) void load() })

  return (
    <section className="space-y-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-slate-900"><StickyNote className="size-4 text-slate-400" />Ghi chú & lưu vết {open > 0 && <Badge tone="red" dot={false}>{open} cần xử lý</Badge>}</p>
      <div className="space-y-2 rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200">
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(NOTE_KIND) as NoteKind[]).map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)} className={cn('rounded-full px-2.5 py-1 text-xs font-medium ring-1', kind === k ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-300')}>{NOTE_KIND[k].label}</button>
          ))}
        </div>
        <ChipMulti suggest value={content} onChange={setContent} options={QUICK[kind]} />
        <Textarea rows={2} value={content} onChange={(e) => setContent(e.target.value)} placeholder={kind === 'need_confirm' ? 'Điều cần QLSK / khách xác nhận…' : kind === 'issue' ? 'Vấn đề gặp phải…' : 'Nội dung ghi chú / thay đổi…'} />
        <div className="flex justify-end"><Button size="sm" disabled={!content.trim()} loading={api.busy} onClick={() => void add()}>Lưu ghi chú</Button></div>
      </div>
      {notes === null ? <p className="text-xs text-slate-500">Đang tải…</p> : !notes.length ? <p className="text-xs text-slate-500">Chưa có ghi chú.</p> : (
        <ul className="space-y-2">
          {notes.map((n) => (
            <li key={n.id} className={cn('rounded-lg p-3 text-sm ring-1', n.status === 'open' ? 'bg-amber-50/60 ring-amber-200' : 'bg-white ring-slate-200')}>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <Badge tone={NOTE_KIND[n.kind].tone} dot={false}>{NOTE_KIND[n.kind].label}</Badge>
                <span>{userName(data, n.author_id)} · {dateTime(n.created_at)}</span>
                {n.status === 'open' && <Badge tone="amber" dot={false}>Chờ xử lý</Badge>}
              </div>
              <p className="mt-1 whitespace-pre-line text-slate-800">{n.content}</p>
              {n.issue_id && <p className="mt-1 text-xs"><a href={eventId ? `/app/events/${eventId}?tab=issues&issue=${n.issue_id}` : undefined} className="inline-flex items-center gap-1 font-medium text-red-700 hover:underline"><AlertTriangle className="size-3.5" />Đã chuyển thành vấn đề (UC-15)</a></p>}
              {n.resolution && <p className="mt-1 flex items-start gap-1 text-xs text-emerald-700"><CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />{n.resolution} – {userName(data, n.resolved_by ?? undefined)}, {dateTime(n.resolved_at)}</p>}
              {n.status === 'open' && (canResolveAll || n.author_id === user.id) && (resolving === n.id ? (
                <div className="mt-2 flex gap-2"><Input value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="Kết quả xử lý / xác nhận" /><Button size="sm" disabled={!resolution.trim()} onClick={() => void resolve(n.id)}>Đóng</Button></div>
              ) : <div className="mt-1 flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" onClick={() => setResolving(n.id)}>Xử lý / xác nhận</Button>
                {canResolveAll && !n.issue_id && <Button size="sm" variant="ghost" icon={<AlertTriangle className="size-4 text-red-500" />} onClick={() => void promote(n.id)}>Chuyển thành vấn đề</Button>}
              </div>)}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Chi phí thực tế của gói (T-401 / UC-13): ngày chi, phương thức TT, người nhận, minh chứng từ Báo cáo công việc (bắt buộc).
 *  Người được giao ghi ⇒ chờ QLSK duyệt; QLSK / Quản lý ghi ⇒ duyệt ngay, duyệt / từ chối (có lý do). 403 ⇒ ẩn. */
interface Proof { report_id: string; file: ApiFileView; at: string }
const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
const emptyCost = () => ({ id: '', name: '', amount: '', paid_at: today(), method: 'bank_transfer' as PaymentMethod, payee: '', note: '', proof: '' })

export function TaskCostPanel({ taskId, canRecord, canReview = false }: { taskId: string; canRecord: boolean; canReview?: boolean }) {
  const api = useApi()
  const user = useCurrentUser()
  const toast = useToast()
  const [view, setView] = useState<ApiTaskCosts | null>(null)
  const [hidden, setHidden] = useState(false)
  const [proofs, setProofs] = useState<Proof[]>([])
  const [form, setForm] = useState(emptyCost)
  const [rejecting, setRejecting] = useState<{ id: string; reason: string } | null>(null)
  const [uploading, setUploading] = useState(false)
  const [adding, setAdding] = useState(false)
  const load = useCallback(() => opsApi.taskCosts(taskId).then(setView).catch(() => setHidden(true)), [taskId])
  // Bước 10: minh chứng đã có trong các báo cáo của công việc
  const loadProofs = useCallback(async () => {
    const reports = (await taskApi.updates(taskId).catch(() => [])).filter((u) => u.kind === 'report' || u.kind === 'submit')
    const lists = await Promise.all(reports.map((r) => fileApi.list('task_progress', r.id)
      .then((files) => files.filter((f) => f.status === 'active').map((file) => ({ report_id: r.id, file, at: r.created_at })))
      .catch(() => [] as Proof[])))
    setProofs(lists.flat())
    return reports
  }, [taskId])
  useEffect(() => { void load() }, [load])
  useEffect(() => { if (canRecord) void loadProofs() }, [canRecord, loadProofs])
  if (hidden || !view) return null
  const amount = Number(form.amount.replace(/\D/g, '')) || 0
  const used = view.budget ? (view.actual / view.budget) * 100 : null
  const chosen = proofs.find((p) => p.file.id === form.proof)
  const ready = !!form.name.trim() && amount > 0 && !!form.paid_at && !!chosen
  const reset = () => { setForm(emptyCost()); setAdding(false) }
  const save = () => {
    if (!chosen) return
    const input = {
      cost_name: form.name.trim(), amount, paid_at: form.paid_at, payment_method: form.method, payee: form.payee.trim() || undefined,
      note: form.note.trim() || undefined, evidence_report_id: chosen.report_id, evidence_file_id: chosen.file.id,
    }
    void api.run(() => (form.id ? opsApi.resubmitCost(form.id, input) : opsApi.addTaskCost(taskId, { ...input, idempotency_key: crypto.randomUUID() })),
      canReview ? 'Đã ghi chi phí' : 'Đã gửi khoản chi – chờ QLSK duyệt')
      .then((ok) => { if (ok) { reset(); void load() } })
  }
  // 10a: tải thêm hóa đơn / chứng từ vào báo cáo mới nhất của công việc
  const upload = async (file: File) => {
    const problem = fileProblem(file)
    if (problem) { toast.error(problem); return }
    const reports = await loadProofs()
    const latest = [...reports].sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
    if (!latest) return
    setUploading(true)
    const ok = await api.run(() => fileApi.upload(file, 'task_progress', latest.id, 'invoice'), 'Đã tải minh chứng lên báo cáo công việc')
    setUploading(false)
    if (ok) void loadProofs()
  }
  const edit = (c: ApiCost) => setForm({
    id: c.id, name: c.cost_name, amount: String(c.amount), paid_at: c.paid_at ?? today(), method: (c.payment_method as PaymentMethod) ?? 'bank_transfer',
    payee: c.payee ?? '', note: c.note ?? '', proof: c.evidence_file_id ?? '',
  })
  const review = (id: string, decision: 'approve' | 'reject', reason?: string) =>
    void api.run(() => opsApi.reviewCost(id, decision, reason), decision === 'approve' ? 'Đã duyệt khoản chi' : 'Đã từ chối khoản chi')
      .then((ok) => { if (ok) { setRejecting(null); void load() } })
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Receipt className="size-4 text-slate-400" />Tiền đã chi cho công việc này</p>
          <p className="mt-0.5 text-xs text-slate-500">Khoản trả nhà cung cấp, mua vật tư… kèm hóa đơn. {canReview ? 'Khoản của nhân viên cần bạn duyệt.' : 'Quản lý sự kiện duyệt rồi mới tính vào chi phí.'}</p>
        </div>
        {canRecord && !adding && !form.id && <Button size="sm" variant="secondary" className="shrink-0" onClick={() => setAdding(true)}>Ghi khoản chi</Button>}
      </div>
      <div className="flex flex-wrap gap-4 rounded-lg bg-slate-50 p-3 text-xs">
        {!!view.budget && <span>Dự toán: <b>{money(view.budget)}</b></span>}
        <span>Thực chi (đã duyệt): <b className={cn(used !== null && used > 100 && 'text-red-600')}>{money(view.actual)}</b>{used !== null && ` (${used.toFixed(0)}%)`}</span>
        {view.pending > 0 && <span className="text-amber-700">Chờ duyệt: <b>{money(view.pending)}</b></span>}
      </div>
      {canRecord && (adding || !!form.id) && (
        <div className="space-y-2 rounded-lg border border-slate-200 p-3">
          {!form.id && <p className="flex justify-between text-xs font-medium text-slate-600">Khoản chi mới <button type="button" className="text-slate-500 underline" onClick={reset}>Đóng</button></p>}
          {form.id && <p className="text-xs font-medium text-amber-700">Đang sửa khoản chi để gửi lại · <button type="button" className="underline" onClick={reset}>Hủy</button></p>}
          <div className="grid grid-cols-[minmax(0,1fr)_130px] gap-2">
            <Input list="cost-names" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nội dung khoản chi *" />
            <Input inputMode="numeric" className="text-right" value={amount ? amount.toLocaleString('vi-VN') : ''} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="Số tiền *" />
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <Input type="date" max={today()} value={form.paid_at} onChange={(e) => setForm({ ...form, paid_at: e.target.value })} aria-label="Ngày chi" />
            <Select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as PaymentMethod })} options={Object.entries(PAYMENT_METHOD).map(([value, label]) => ({ value, label }))} aria-label="Phương thức thanh toán" />
            <Input value={form.payee} onChange={(e) => setForm({ ...form, payee: e.target.value })} placeholder="Người / đơn vị nhận" />
          </div>
          {proofs.length ? (
            <Select value={form.proof} onChange={(e) => setForm({ ...form, proof: e.target.value })} placeholder="Chọn minh chứng trong báo cáo công việc *"
              options={proofs.map((p) => ({ value: p.file.id, label: `${p.file.title || p.file.original_name} · báo cáo ${dateTime(p.at)}` }))} />
          ) : <p className="rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800">Chưa có minh chứng cho khoản chi – cần tải hóa đơn / chứng từ vào Báo cáo công việc trước.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Ghi chú" className="min-w-40 flex-1" />
            <label className={cn('cursor-pointer text-xs font-medium text-blue-700 hover:underline', (uploading || !proofs.length) && 'pointer-events-none opacity-50')} title={proofs.length ? 'Tải thêm vào báo cáo mới nhất' : 'Công việc chưa có báo cáo'}>
              <input type="file" accept={FILE_ACCEPT} disabled={uploading || !proofs.length} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f) }} />
              {uploading ? 'Đang tải…' : '+ Thêm minh chứng'}
            </label>
            <Button size="sm" disabled={!ready} onClick={save}>{form.id ? 'Gửi lại' : 'Ghi'}</Button>
          </div>
          <datalist id="cost-names">{['Thuê thiết bị', 'Nhân sự thời vụ', 'Vật tư tiêu hao', 'Vận chuyển', 'In ấn', 'Ăn uống đội', 'Đặt cọc nhà cung cấp'].map((n) => <option key={n} value={n} />)}</datalist>
        </div>
      )}
      {!!view.costs.length && (
        <ul className="divide-y divide-slate-100 text-xs">
          {view.costs.map((c) => {
            const st = COST_STATUS[c.status ?? 'approved']
            return (
              <li key={c.id} className="space-y-1 py-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-700">{c.cost_name} <Badge tone={st.tone}>{st.label}</Badge>
                    <span className="block text-slate-500">{c.paid_at ? `Chi ${c.paid_at}` : dateTime(c.created_at)}{c.payment_method && ` · ${PAYMENT_METHOD[c.payment_method as PaymentMethod] ?? c.payment_method}`}{c.payee && ` · ${c.payee}`}</span>
                  </span>
                  <span className="tabular-nums">{money(c.amount)}</span>
                </div>
                {c.reject_reason && <p className="text-red-700">Lý do từ chối: {c.reject_reason}</p>}
                <div className="flex flex-wrap gap-1">
                  {canReview && c.status === 'pending' && <>
                    <Button size="sm" variant="ghost" icon={<CheckCircle2 className="size-4 text-emerald-600" />} onClick={() => review(c.id, 'approve')}>Duyệt</Button>
                    <Button size="sm" variant="ghost" onClick={() => setRejecting({ id: c.id, reason: '' })}>Từ chối</Button>
                  </>}
                  {canRecord && c.recorded_by === user.id && c.status !== 'approved' && c.task_id && <Button size="sm" variant="ghost" onClick={() => edit(c)}>Sửa &amp; gửi lại</Button>}
                </div>
                {rejecting?.id === c.id && (
                  <div className="flex gap-2">
                    <Input autoFocus value={rejecting.reason} onChange={(e) => setRejecting({ id: c.id, reason: e.target.value })} placeholder="Lý do từ chối *" />
                    <Button size="sm" disabled={!rejecting.reason.trim()} onClick={() => review(c.id, 'reject', rejecting.reason.trim())}>Từ chối</Button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
