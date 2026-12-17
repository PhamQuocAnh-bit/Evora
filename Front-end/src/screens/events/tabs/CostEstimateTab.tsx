// T-401 / UC-13 (T-404): quản lý chi phí thực tế theo dự toán hạng mục (chế độ API) – QLSK phụ trách / Quản lý.
// Bước 3–4: dự toán sinh từ báo giá, tổng dự toán / thực chi đã duyệt / chênh lệch, theo hạng mục (cha gộp con) và theo giai đoạn.
// 7a: hạng mục phát sinh. Khoản chi: ghi tại từng công việc (kèm minh chứng); ở đây duyệt / từ chối và gán hạng mục.
import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Plus, Receipt, Sparkles, Wallet } from 'lucide-react'
import { Badge } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { Card, CardHeader, EmptyState, StatCard } from '../../../components/ui/Card'
import { Input, Select } from '../../../components/ui/Form'
import type { ApiCost } from '../../../data/api/contracts'
import { eventApi } from '../../../data/api/endpoints'
import { COST_STATUS, PAYMENT_METHOD, opsApi, type ApiCostEstimate, type ApiEstimateLine, type PaymentMethod } from '../../../data/api/operations'
import { estimateApi, type TaskEstimate } from '../../../data/api/reports'
import { useApi } from '../../../data/api/useApi'
import { Estimate, EstimateReview } from '../../tasks/TaskEstimatePanel'
import { userName } from '../../../data/selectors'
import { useStore } from '../../../data/store'
import type { EventRecord } from '../../../types/models'
import { cn, compactMoney, money } from '../../../utils/format'

const parse = (value: string) => Number(value.replace(/\D/g, '')) || 0

export function CostEstimateTab({ event, canManage }: { event: EventRecord; canManage: boolean }) {
  const api = useApi()
  const { data } = useStore()
  const [view, setView] = useState<ApiCostEstimate | null>(null)
  const [costs, setCosts] = useState<ApiCost[]>([])
  const [estimates, setEstimates] = useState<TaskEstimate[]>([])
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState<{ id: string; amount: string } | null>(null)
  const [extra, setExtra] = useState({ name: '', amount: '', parent: '' })
  const [rejecting, setRejecting] = useState<{ id: string; reason: string } | null>(null)
  const closed = ['COMPLETED', 'CANCELLED'].includes(event.status)
  const load = useCallback(() => Promise.all([opsApi.costEstimate(event.id), eventApi.costs(event.id), estimateApi.ofEvent(event.id).catch(() => [])])
    .then(([v, c, e]) => { setView(v); setCosts(c); setEstimates(e); setFailed(false) }).catch(() => setFailed(true)), [event.id])
  useEffect(() => { void load() }, [load])
  if (failed) return <EmptyState title="Không xem được chi phí" description="Chỉ QLSK phụ trách / Quản lý xem dự toán và chi phí thực tế." />
  if (!view) return <p className="py-10 text-center text-sm text-slate-500">Đang tải dự toán…</p>
  const waiting = estimates.filter((e) => e.status === 'pending')
  const after = (ok: boolean) => { if (ok) void load() }
  const tops = view.items.filter((i) => !i.parent_id)
  const children = (id: string) => view.items.filter((i) => i.parent_id === id)
  const taskTitle = (id?: string | null) => data.tasks.find((t) => t.id === id)?.title
  const actualCosts = costs.filter((c) => c.cost_type !== 'estimated').sort((a, b) => b.created_at.localeCompare(a.created_at))
  const row = (line: ApiEstimateLine, child = false) => (
    <tr key={line.id} className="border-t border-slate-100">
      <td className={cn('py-2 pr-3', child && 'pl-6')}>
        <span className="text-slate-800">{line.name}</span> {line.is_extra && <Badge tone="violet" dot={false}>Phát sinh</Badge>}
        {line.category && <span className="block text-xs text-slate-500">{line.category}</span>}
      </td>
      <td className="py-2 pr-3 text-right tabular-nums">
        {editing?.id === line.id ? (
          <span className="flex justify-end gap-1">
            <Input autoFocus inputMode="numeric" className="h-8 w-32 text-right" value={parse(editing.amount).toLocaleString('vi-VN')} onChange={(e) => setEditing({ id: line.id, amount: e.target.value })} />
            <Button size="sm" onClick={() => void api.run(() => opsApi.updateEstimateItem(line.id, { estimated_amount: parse(editing.amount) }), 'Đã sửa dự toán').then((ok) => { if (ok) setEditing(null); after(ok) })}>Lưu</Button>
          </span>
        ) : <button type="button" disabled={!canManage || closed} className="tabular-nums disabled:cursor-default" onClick={() => setEditing({ id: line.id, amount: String(line.estimated_amount) })}>{money(child ? line.estimated_amount : line.rollup_estimate)}</button>}
      </td>
      <td className="py-2 pr-3 text-right tabular-nums">{money(child ? line.actual : line.rollup_actual)}{line.pending > 0 && <span className="block text-xs text-amber-700">chờ duyệt {money(line.pending)}</span>}</td>
      <td className={cn('py-2 text-right tabular-nums', (child ? line.estimated_amount - line.actual : line.variance) < 0 ? 'text-red-600' : 'text-emerald-700')}>{money(child ? line.estimated_amount - line.actual : line.variance)}</td>
    </tr>
  )
  return (
    <div className="space-y-6">
      <div className="stat-grid sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Tổng dự toán" value={compactMoney(view.estimate_total)} icon={<Receipt className="size-5" />} tone="violet" hint={`HĐ trước VAT ${compactMoney(view.contract_net)}`} />
        <StatCard label="Thực chi (đã duyệt)" value={compactMoney(view.actual_total)} icon={<Wallet className="size-5" />} tone="blue" hint={view.unassigned_actual ? `${compactMoney(view.unassigned_actual)} chưa gắn hạng mục` : undefined} />
        <StatCard label="Chờ duyệt" value={compactMoney(view.pending_total)} icon={<Receipt className="size-5" />} tone="amber" hint={`${view.pending_count} khoản`} />
        <StatCard label="Chênh lệch dự toán − thực tế" value={compactMoney(view.variance)} icon={<Wallet className="size-5" />} tone={view.variance < 0 ? 'red' : 'green'} />
      </div>
      {waiting.length > 0 && (
        <Card>
          <CardHeader title={`Dự toán nhân viên gửi, chờ duyệt (${waiting.length})`} description={`Tổng ${money(waiting.reduce((s, e) => s + e.amount, 0))}. Duyệt xong, số tiền thành ngân sách của công việc.`} />
          <ul className="grid gap-4 p-5 lg:grid-cols-2">{waiting.map((e) => <li key={e.id} className="space-y-2"><p className="text-sm font-semibold text-slate-900">{e.task_title}</p><Estimate item={e} who={userName(data, e.proposed_by)} />{canManage && !closed && <EstimateReview estimate={e} onDone={() => void load()} />}</li>)}</ul>
        </Card>
      )}
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Dự toán theo hạng mục" description="Sinh từ báo giá đã chấp nhận (SL × ngày × đơn giá vốn); bấm số dự toán để sửa"
            action={canManage && !closed && <Button size="sm" variant={view.items.length ? 'secondary' : 'primary'} icon={<Sparkles className="size-4" />} onClick={() => void api.run(() => opsApi.generateEstimate(event.id), 'Đã cập nhật dự toán từ báo giá').then(after)}>{view.items.length ? 'Bổ sung từ báo giá' : 'Sinh dự toán từ báo giá'}</Button>} />
          {view.items.length ? (
            <div className="overflow-x-auto px-5 pb-4">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-slate-500"><th className="py-2">Hạng mục</th><th className="py-2 text-right">Dự toán</th><th className="py-2 text-right">Thực chi</th><th className="py-2 text-right">Chênh lệch</th></tr></thead>
                <tbody>{tops.flatMap((t) => [row(t), ...children(t.id).map((c) => row(c, true))])}</tbody>
              </table>
            </div>
          ) : <EmptyState title="Chưa có dự toán theo hạng mục" description={canManage ? 'Sinh từ báo giá đã chấp nhận, sau đó thêm hạng mục phát sinh nếu cần.' : undefined} />}
          {canManage && !closed && view.items.length > 0 && (
            <div className="grid gap-2 border-t border-slate-100 p-4 sm:grid-cols-[minmax(0,1fr)_140px_minmax(0,200px)_auto]">
              <Input value={extra.name} onChange={(e) => setExtra({ ...extra, name: e.target.value })} placeholder="Tên hạng mục phát sinh" />
              <Input inputMode="numeric" className="text-right" value={parse(extra.amount) ? parse(extra.amount).toLocaleString('vi-VN') : ''} onChange={(e) => setExtra({ ...extra, amount: e.target.value })} placeholder="Dự toán" />
              <Select value={extra.parent} onChange={(e) => setExtra({ ...extra, parent: e.target.value })} placeholder="Mục độc lập" options={tops.map((t) => ({ value: t.id, label: `Thuộc: ${t.name}` }))} />
              <Button size="sm" icon={<Plus className="size-4" />} disabled={!extra.name.trim()} onClick={() => void api.run(() => opsApi.addEstimateItem(event.id, { name: extra.name.trim(), estimated_amount: parse(extra.amount), parent_id: extra.parent || null }), 'Đã thêm hạng mục phát sinh').then((ok) => { if (ok) setExtra({ name: '', amount: '', parent: '' }); after(ok) })}>Thêm hạng mục phát sinh</Button>
            </div>
          )}
        </Card>
        <Card>
          <CardHeader title="Thực chi theo giai đoạn" />
          <ul className="space-y-2 p-5 text-sm">
            {view.phases.map((p) => <li key={p.phase_id ?? 'none'} className="flex justify-between"><span>{p.name}</span><span className="tabular-nums">{money(p.actual)}{p.pending > 0 && <span className="block text-right text-xs text-amber-700">chờ {money(p.pending)}</span>}</span></li>)}
            {!view.phases.length && <li className="text-slate-500">Chưa có khoản chi.</li>}
          </ul>
        </Card>
      </div>
      <Card>
        <CardHeader title="Khoản chi thực tế" description="Ghi tại từng công việc (kèm minh chứng trong Báo cáo công việc). Nhân viên ghi ⇒ chờ duyệt; chỉ khoản đã duyệt tính vào thực chi." />
        {actualCosts.length ? (
          <ul className="divide-y divide-slate-100">
            {actualCosts.map((c) => {
              const st = COST_STATUS[c.status ?? 'approved']
              return (
                <li key={c.id} className="space-y-1 px-5 py-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium text-slate-900">{c.cost_name} <Badge tone={st.tone}>{st.label}</Badge>{c.cost_type === 'extra' && <Badge tone="violet" dot={false}>Phát sinh</Badge>}</p>
                      <p className="text-xs text-slate-500">{taskTitle(c.task_id) ?? 'Không gắn công việc'}{c.paid_at && ` · chi ${c.paid_at}`}{c.payment_method && ` · ${PAYMENT_METHOD[c.payment_method as PaymentMethod] ?? c.payment_method}`}{c.payee && ` · ${c.payee}`}</p>
                      {c.reject_reason && <p className="text-xs text-red-700">Lý do từ chối: {c.reject_reason}</p>}
                    </div>
                    <span className="font-medium tabular-nums">{money(c.amount)}</span>
                  </div>
                  {canManage && (
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="w-60"><Select value={c.cost_estimate_item_id ?? ''} onChange={(e) => void api.run(() => opsApi.assignCostItem(c.id, e.target.value || null), 'Đã gán hạng mục').then(after)} placeholder="Chưa gắn hạng mục" options={view.items.map((i) => ({ value: i.id, label: i.parent_id ? `— ${i.name}` : i.name }))} /></div>
                      {c.status === 'pending' && <>
                        <Button size="sm" variant="ghost" icon={<CheckCircle2 className="size-4 text-emerald-600" />} onClick={() => void api.run(() => opsApi.reviewCost(c.id, 'approve'), 'Đã duyệt khoản chi').then(after)}>Duyệt</Button>
                        <Button size="sm" variant="ghost" onClick={() => setRejecting({ id: c.id, reason: '' })}>Từ chối</Button>
                      </>}
                    </div>
                  )}
                  {rejecting?.id === c.id && (
                    <div className="flex gap-2">
                      <Input autoFocus value={rejecting.reason} onChange={(e) => setRejecting({ id: c.id, reason: e.target.value })} placeholder="Lý do từ chối *" />
                      <Button size="sm" disabled={!rejecting.reason.trim()} onClick={() => void api.run(() => opsApi.reviewCost(c.id, 'reject', rejecting.reason.trim()), 'Đã từ chối khoản chi').then((ok) => { if (ok) setRejecting(null); after(ok) })}>Từ chối</Button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        ) : <EmptyState title="Chưa có khoản chi thực tế" description="Người được giao / QLSK ghi chi phí trong ngăn chi tiết của từng công việc." />}
      </Card>
    </div>
  )
}
