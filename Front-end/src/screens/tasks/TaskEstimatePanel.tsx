// Góp ý GVHD 17/12/2026: dự toán từng công việc – hệ thống gợi ý, nhân viên tính theo từng khoản, quản lý duyệt thành ngân sách.
import { useCallback, useEffect, useState } from 'react'
import { Calculator, Check, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { Badge } from '../../components/ui/Badge'
import { Button, IconButton } from '../../components/ui/Button'
import { Field, Input, Textarea } from '../../components/ui/Form'
import { estimateApi, type CostLine, type TaskEstimate, type TaskEstimates } from '../../data/api/reports'
import { useApi } from '../../data/api/useApi'
import { userName } from '../../data/selectors'
import { useStore } from '../../data/store'
import { dateTime, money, num } from '../../utils/format'

const parse = (value: string) => Number(value.replace(/\D/g, '')) || 0
const blank = (): CostLine => ({ name: '', quantity: 1, unit_price: 0 })
const total = (lines: CostLine[]) => lines.reduce((sum, l) => sum + l.quantity * l.unit_price, 0)

export const ESTIMATE_STATUS: Record<TaskEstimate['status'], { label: string; tone: 'amber' | 'green' | 'red' | 'gray' }> = {
  pending: { label: 'Chờ duyệt', tone: 'amber' }, approved: { label: 'Đã duyệt', tone: 'green' }, rejected: { label: 'Cần tính lại', tone: 'red' }, replaced: { label: 'Đã thay', tone: 'gray' },
}

export function TaskEstimatePanel({ taskId, canPropose }: { taskId: string; canPropose: boolean }) {
  const api = useApi()
  const { data } = useStore()
  const [view, setView] = useState<TaskEstimates | null>(null)
  const [lines, setLines] = useState<CostLine[] | null>(null)
  const [note, setNote] = useState('')
  const load = useCallback(() => estimateApi.ofTask(taskId).then(setView).catch(() => setView(null)), [taskId])
  useEffect(() => { void load() }, [load])
  if (!view || (!canPropose && !view.items.length && view.budget == null)) return null
  const current = view.items.find((e) => e.status === 'pending') ?? view.items[0]
  const old = view.items.filter((e) => e !== current)
  const set = (i: number, patch: Partial<CostLine>) => setLines((list) => list!.map((l, k) => (k === i ? { ...l, ...patch } : l)))
  const filled = (lines ?? []).filter((l) => l.name.trim() && l.quantity > 0 && l.unit_price > 0)
  const open = (from: CostLine[]) => { setLines(from.map((l) => ({ ...l }))); setNote('') }
  const suggestion = view.suggestion && (view.suggestion.basis === 'history' ? `trung bình ${view.suggestion.samples} sự kiện trước` : 'giá vốn hạng mục trong báo giá')

  return (
    <section className="space-y-3 rounded-lg border border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Calculator className="size-4 text-brand-600" />Dự toán chi phí</h3>
        <span className="text-sm text-slate-600">Ngân sách được duyệt: <b className="text-slate-900 tabular-nums">{view.budget == null ? 'chưa có' : money(view.budget)}</b></span>
      </div>

      {current && !lines && <Estimate item={current} who={userName(data, current.proposed_by)} />}
      {current?.status === 'pending' && view.can_review && !lines && <EstimateReview estimate={current} onDone={() => void load()} />}

      {!lines ? (
        <div className="flex flex-wrap items-center gap-2">
          {canPropose && <Button size="sm" variant="secondary" icon={<Calculator className="size-3.5" />} onClick={() => open(current?.lines.length ? current.lines : [blank()])}>{current ? 'Tính lại' : 'Lập dự toán'}</Button>}
          {view.suggestion && (
            <span className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600"><Sparkles className="size-4 text-brand-600" />Hệ thống ước tính <b className="text-slate-900 tabular-nums">{money(view.suggestion.amount)}</b> theo {suggestion}
              {canPropose && <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => open([{ name: data.tasks.find((t) => t.id === taskId)?.title ?? 'Chi phí công việc', quantity: 1, unit_price: view.suggestion!.amount }])}>Dùng số này</button>}
            </span>
          )}
          {!current && !view.suggestion && !canPropose && <p className="text-sm text-slate-500">Chưa có dự toán.</p>}
        </div>
      ) : (
        <div className="space-y-3 rounded-lg bg-slate-50 p-3">
          <div className="space-y-2">
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[64px_minmax(0,1fr)_32px] items-center gap-2 max-sm:[&>:first-child]:col-span-3 sm:grid-cols-[minmax(0,1fr)_64px_130px_110px_32px]">
                <Input value={l.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Khoản chi, ví dụ: Thuê xe tải 1,5 tấn" aria-label="Tên khoản" />
                <Input inputMode="numeric" className="text-right" value={l.quantity || ''} onChange={(e) => set(i, { quantity: parse(e.target.value) })} placeholder="SL" aria-label="Số lượng" />
                <Input inputMode="numeric" className="text-right" value={l.unit_price ? num(l.unit_price) : ''} onChange={(e) => set(i, { unit_price: parse(e.target.value) })} placeholder="Đơn giá" aria-label="Đơn giá" />
                <span className="hidden text-right text-sm text-slate-700 tabular-nums sm:block">{money(l.quantity * l.unit_price)}</span>
                <IconButton label="Xóa khoản" size="sm" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, k) => k !== i))}><Trash2 className="size-4" /></IconButton>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between text-sm"><Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setLines([...lines, blank()])}>Thêm khoản</Button><span>Tổng <b className="text-slate-900 tabular-nums">{money(total(lines))}</b></span></div>
          <Field label="Căn cứ tính" hint="Báo giá nhà cung cấp, giá lần trước…">{(id) => <Textarea id={id} rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />}</Field>
          <div className="flex justify-end gap-2"><Button size="sm" variant="secondary" onClick={() => setLines(null)}>Hủy</Button>
            <Button size="sm" disabled={api.busy || !filled.length || filled.length !== lines.length} onClick={() => void api.run(() => estimateApi.propose(taskId, filled, note.trim() || undefined), 'Đã gửi dự toán').then((ok) => { if (ok) { setLines(null); void load() } })}>Gửi dự toán</Button></div>
        </div>
      )}
      {old.length > 0 && !lines && (
        <details className="text-sm"><summary className="cursor-pointer text-xs font-medium text-slate-600">{old.length} lần tính trước</summary><div className="mt-2 space-y-2">{old.map((e) => <Estimate key={e.id} item={e} who={userName(data, e.proposed_by)} />)}</div></details>
      )}
    </section>
  )
}

/** Bảng khoản chi của một lần dự toán */
export function Estimate({ item, who }: { item: TaskEstimate; who: string }) {
  const status = ESTIMATE_STATUS[item.status]
  return (
    <div className="rounded-lg bg-slate-50 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-slate-500">{who} · {dateTime(item.created_at)}</span><Badge tone={status.tone}>{status.label}</Badge></div>
      <ul className="mt-2 space-y-1">{item.lines.map((l, i) => <li key={i} className="flex justify-between gap-3"><span className="text-slate-700">{l.name}{l.quantity > 1 && <span className="text-slate-500"> · {num(l.quantity)} × {money(l.unit_price)}</span>}</span><span className="tabular-nums">{money(l.quantity * l.unit_price)}</span></li>)}</ul>
      <p className="mt-2 flex justify-between border-t border-slate-200 pt-2 font-semibold text-slate-900"><span>Tổng dự toán</span><span className="tabular-nums">{money(item.amount)}</span></p>
      {item.note && <p className="mt-1 text-xs whitespace-pre-line text-slate-600">Căn cứ: {item.note}</p>}
      {item.reject_reason && <p className="mt-1 text-xs text-red-700">Lý do chưa duyệt: {item.reject_reason}</p>}
    </div>
  )
}

/** Duyệt / từ chối dự toán; duyệt xong số tiền thành ngân sách của công việc */
export function EstimateReview({ estimate, onDone }: { estimate: TaskEstimate; onDone: () => void }) {
  const api = useApi()
  const [reason, setReason] = useState<string | null>(null)
  const send = (decision: 'approve' | 'reject') => void api.run(() => estimateApi.review(estimate.id, decision, reason?.trim() || undefined), decision === 'approve' ? 'Đã duyệt dự toán' : 'Đã trả lại để tính lại').then((ok) => { if (ok) { setReason(null); onDone() } })
  if (reason !== null) {
    return (
      <div className="flex flex-wrap gap-2">
        <div className="min-w-48 flex-1"><Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do cần tính lại" aria-label="Lý do cần tính lại" /></div>
        <Button size="sm" variant="danger" disabled={api.busy || !reason.trim()} onClick={() => send('reject')}>Trả lại</Button><Button size="sm" variant="secondary" onClick={() => setReason(null)}>Hủy</Button>
      </div>
    )
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="success" icon={<Check className="size-3.5" />} disabled={api.busy} onClick={() => send('approve')}>Duyệt {money(estimate.amount)}</Button>
      <Button size="sm" variant="secondary" icon={<X className="size-3.5" />} onClick={() => setReason('')}>Cần tính lại</Button>
    </div>
  )
}
