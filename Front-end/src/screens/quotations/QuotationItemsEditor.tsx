// GĐ6 – góp ý GVHD 16/11/2026: báo giá chi tiết từng mục (setup, danh sách nhân sự / vật tư), số ngày, giá vốn nội bộ,
// lập từ mẫu theo loại sự kiện; tổng giá vốn phải thấp hơn giá trị trước VAT 20–30% (dự phòng + lợi nhuận).
import { Fragment, useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Eye, EyeOff, LayoutTemplate, Plus, Trash2, UsersRound } from 'lucide-react'
import { Badge } from '../../components/ui/Badge'
import { Button, IconButton } from '../../components/ui/Button'
import { Card, CardHeader } from '../../components/ui/Card'
import { Input, Select } from '../../components/ui/Form'
import { ConfirmDialog } from '../../components/ui/Overlay'
import { DETAIL_KIND, financeCheck, MARGIN_LEVEL, MARGIN_MAX, MARGIN_MIN, opsApi, RESERVE_RATE, templateCodeFor, templateQuantity, type ApiTemplate, type DetailKind } from '../../data/api/operations'
import type { QuotationItem, QuoteAdjustment, QuoteCharge } from '../../types/models'
import { cn, money, uid } from '../../utils/format'
import { isStaffingItem, staffingTotal } from './staffing'

const parseNum = (value: string) => Number(value.replace(/\D/g, '')) || 0
const UNITS = ['Gói', 'Người', 'Suất', 'Bộ', 'Chiếc', 'm²', 'Bàn', 'Ngày', 'Xe', 'Gian', 'Tiết mục', 'Phần']

/** Mẫu báo giá theo loại sự kiện (chế độ API) */
export function useTemplates(enabled: boolean) {
  const [templates, setTemplates] = useState<ApiTemplate[]>([])
  useEffect(() => { if (enabled) opsApi.templates().then(setTemplates).catch(() => setTemplates([])) }, [enabled])
  return templates
}

/** Hạng mục báo giá từ mẫu, số lượng theo số khách */
export function itemsFromTemplate(template: ApiTemplate, guests: number): QuotationItem[] {
  return template.items.map((item) => ({
    id: uid('qi'), name: item.item_name, description: item.description ?? undefined, unit: item.unit, category: item.category,
    quantity: templateQuantity(item.quantity_mode, item.quantity, guests || template.base_guests), days: item.days,
    unit_price: item.unit_price, unit_cost: item.unit_cost, details: item.details.map((d) => ({ ...d })), note: item.note ?? undefined,
  }))
}

export function TemplatePicker({ templates, eventType, guests, onApply, hasItems }: {
  templates: ApiTemplate[]; eventType?: string; guests: number; onApply: (template: ApiTemplate) => void; hasItems: boolean
}) {
  const [code, setCode] = useState('')
  const [confirm, setConfirm] = useState(false)
  useEffect(() => { if (!code && templates.length) setCode(templateCodeFor(eventType) ?? '') }, [templates, eventType, code])
  const template = templates.find((t) => t.code === code)
  if (!templates.length) return null
  const preview = template && financeCheck(...(() => {
    const items = itemsFromTemplate(template, guests)
    return [items.reduce((s, i) => s + i.quantity * (i.days ?? 1) * i.unit_price, 0), items.reduce((s, i) => s + i.quantity * (i.days ?? 1) * (i.unit_cost ?? 0), 0)] as const
  })())
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><LayoutTemplate className="size-4 text-brand-600" />Mẫu báo giá theo loại sự kiện</span>}
        description="Điền sẵn hạng mục, chi tiết setup / nhân sự / vật tư, đơn giá và giá vốn – số lượng tính theo số khách." />
      <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Select value={code} onChange={(e) => setCode(e.target.value)} placeholder="— Chọn mẫu —" options={templates.map((t) => ({ value: t.code, label: `${t.name} · ${t.items.length} hạng mục` }))} />
        </div>
        <Button variant="secondary" disabled={!template} onClick={() => (hasItems ? setConfirm(true) : template && onApply(template))}>Áp dụng mẫu cho {guests || template?.base_guests || 0} khách</Button>
      </div>
      {template && preview && (
        <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-600">
          {template.description} · Ước tính <b>{money(preview.net)}</b> trước VAT, giá vốn {money(preview.cost)} (biên {preview.margin?.toFixed(1)}%) ·
          chuẩn bị tối thiểu <b>{template.min_prep_days} ngày</b> · khoảng {Math.ceil(((guests || template.base_guests) / 100) * template.staff_per_100_guests)} nhân sự
        </p>
      )}
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => template && onApply(template)} title="Thay hạng mục bằng mẫu?" message="Các hạng mục đang nhập sẽ được thay bằng hạng mục của mẫu đã chọn." confirmLabel="Áp dụng mẫu" />
    </Card>
  )
}

const blankItem = (category: string): QuotationItem => ({ id: uid('qi'), name: '', unit: 'Gói', quantity: 1, days: 1, unit_price: 0, unit_cost: 0, category: category || undefined, details: [] })

/** Nhóm hạng mục theo thứ tự xuất hiện; hạng mục không có nhóm vào "Hạng mục khác" */
export function groupItems(items: QuotationItem[]) {
  const groups: { key: string; items: QuotationItem[] }[] = []
  for (const item of items) {
    const key = item.category?.trim() ?? ''
    const group = groups.find((g) => g.key === key)
    if (group) group.items.push(item)
    else groups.push({ key, items: [item] })
  }
  return groups
}
/** Gom các hạng mục cùng nhóm liền nhau (thứ tự lưu = thứ tự hiển thị trong báo giá) */
export const orderByGroup = (items: QuotationItem[]) => groupItems(items).flatMap((g) => g.items)

/** Bước 8–9: thêm / sửa / xóa nhóm và hạng mục; thành tiền = SL × số ngày × đơn giá, tổng theo từng nhóm */
export function QuotationItemsEditor({ items, setItems, revisionFor, showCost }: {
  items: QuotationItem[]
  setItems: (fn: (list: QuotationItem[]) => QuotationItem[]) => void
  revisionFor: (itemId: string) => { id: string; request: string }[]
  showCost: boolean
}) {
  const [open, setOpen] = useState<string[]>([])
  const [removing, setRemoving] = useState<string | null>(null)
  const update = (itemId: string, patch: Partial<QuotationItem>) => setItems((list) => list.map((item) => (item.id === itemId ? { ...item, ...patch } : item)))
  const toggle = (itemId: string) => setOpen((o) => (o.includes(itemId) ? o.filter((x) => x !== itemId) : [...o, itemId]))
  const groups = groupItems(items)
  const renameGroup = (from: string, to: string) => setItems((list) => list.map((item) => ((item.category?.trim() ?? '') === from ? { ...item, category: to } : item)))
  // Thêm vào cuối nhóm để các hạng mục cùng nhóm luôn liền nhau
  const addToGroup = (key: string) => setItems((list) => {
    const last = list.map((i) => i.category?.trim() ?? '').lastIndexOf(key)
    const next = [...list]
    next.splice(last + 1, 0, blankItem(key))
    return next
  })
  const addGroup = () => setItems((list) => {
    const names = new Set(list.map((i) => i.category?.trim() ?? ''))
    let n = groups.length + 1
    while (names.has(`Nhóm ${n}`)) n++
    return [...list, blankItem(`Nhóm ${n}`)]
  })
  const cols = showCost ? 9 : 8
  return (
    <Card>
      <CardHeader title="Hạng mục dịch vụ" description={`${groups.length} nhóm · ${items.length} hạng mục · bấm ▸ để liệt kê chi tiết setup, nhân sự, vật tư của từng mục`}
        action={<Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={addGroup}>Thêm nhóm hạng mục</Button>} />
      <datalist id="qi-units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
      <div className="scrollbar-thin overflow-x-auto">
        <table className="stack-table w-full min-w-[960px] text-sm">
          <thead className="bg-slate-50 text-xs font-semibold tracking-wide text-slate-500 uppercase">
            <tr>
              <th className="w-16 py-2.5 pl-3 text-left">STT</th>
              <th className="px-2 py-2.5 text-left">Hạng mục</th>
              <th className="w-24 px-2 py-2.5 text-left">ĐVT</th>
              <th className="w-20 px-2 py-2.5 text-right">SL</th>
              <th className="w-16 px-2 py-2.5 text-right">Ngày</th>
              <th className="w-32 px-2 py-2.5 text-right">Đơn giá</th>
              {showCost && <th className="w-32 bg-slate-100 px-2 py-2.5 text-right" title="Nội bộ – không gửi khách hàng">Đơn giá vốn</th>}
              <th className="w-32 px-2 py-2.5 text-right">Thành tiền</th>
              <th className="w-10" />
            </tr>
          </thead>
          {groups.map((group, groupIndex) => {
            const groupTotal = group.items.reduce((s, i) => s + i.quantity * (i.days ?? 1) * i.unit_price, 0)
            return (
              <tbody key={`${groupIndex}-${group.key}`} className="divide-y divide-slate-100 border-t-2 border-slate-200">
                <tr className="bg-brand-50/40">
                  <td className="pl-3 font-semibold text-brand-700 tabular-nums">{groupIndex + 1}</td>
                  <td colSpan={showCost ? 6 : 5} className="px-2 py-2">
                    <Input value={group.key} onChange={(e) => renameGroup(group.key, e.target.value)} placeholder="Tên nhóm (Địa điểm, Kỹ thuật, Nhân sự…)" aria-label="Tên nhóm hạng mục" className="h-8 font-semibold" />
                  </td>
                  <td className="px-2 py-2 text-right font-semibold text-slate-900 tabular-nums" title="Tổng nhóm">{money(groupTotal)}</td>
                  <td className="pr-3 text-right">
                    <IconButton label="Xóa nhóm" size="sm" className="hover:text-red-600" onClick={() => setRemoving(group.key)}><Trash2 className="size-4" /></IconButton>
                  </td>
                </tr>
                {group.items.map((item, itemIndex) => {
                  const expanded = open.includes(item.id)
                  const days = item.days ?? 1
                  const amount = item.quantity * days * item.unit_price
                  const margin = showCost && amount > 0 && item.unit_cost ? ((item.unit_price - item.unit_cost) / item.unit_price) * 100 : null
                  return (
                    <Fragment key={item.id}>
                      <tr className="group align-top">
                        <td className="self-start pt-3 pl-3 whitespace-nowrap">
                          <button type="button" onClick={() => toggle(item.id)} className="-ml-1 flex items-center gap-0.5 rounded p-1 text-slate-600 tabular-nums hover:bg-slate-100 hover:text-slate-900" aria-expanded={expanded} aria-label={`Chi tiết hạng mục ${groupIndex + 1}.${itemIndex + 1}`}>
                            {groupIndex + 1}.{itemIndex + 1}
                            {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                          </button>
                        </td>
                        <td className="stack-main space-y-1 px-2 py-2">
                          <Input value={item.name} onChange={(e) => update(item.id, { name: e.target.value })} placeholder="Tên hạng mục" />
                          <Input value={item.description ?? ''} onChange={(e) => update(item.id, { description: e.target.value || undefined })} placeholder="Mô tả / thời gian sử dụng" className="h-7 text-xs" />
                          {!!item.details?.length && !expanded && <p className="text-xs text-slate-500">{item.details.length} dòng chi tiết · khách xem {item.details.filter((d) => d.customer_visible).length}</p>}
                          {revisionFor(item.id).map((r) => <p key={r.id} className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">Khách yêu cầu: {r.request}</p>)}
                        </td>
                        <td data-label="ĐVT" className="stack-half px-2 py-2"><Input list="qi-units" value={item.unit} onChange={(e) => update(item.id, { unit: e.target.value })} /></td>
                        <td data-label="Số lượng" className="stack-half px-2 py-2"><Input inputMode="numeric" className="text-right" value={item.quantity || ''} onChange={(e) => update(item.id, { quantity: parseNum(e.target.value) })} /></td>
                        <td data-label="Số ngày" className="stack-half px-2 py-2"><Input inputMode="numeric" className="text-right" value={days || ''} onChange={(e) => update(item.id, { days: parseNum(e.target.value) || 1 })} /></td>
                        <td data-label="Đơn giá" className="stack-half px-2 py-2"><Input inputMode="numeric" className="text-right" value={item.unit_price ? item.unit_price.toLocaleString('vi-VN') : ''} onChange={(e) => update(item.id, { unit_price: parseNum(e.target.value) })} placeholder="0" /></td>
                        {showCost && (
                          <td data-label="Đơn giá vốn" className="stack-half bg-slate-50/70 px-2 py-2">
                            <Input inputMode="numeric" className="text-right" value={item.unit_cost ? item.unit_cost.toLocaleString('vi-VN') : ''} onChange={(e) => update(item.id, { unit_cost: parseNum(e.target.value) })} placeholder="0" invalid={!item.unit_cost} />
                            {margin !== null && <p className={cn('mt-1 text-right text-[11px]', margin < MARGIN_MIN ? 'text-red-600' : 'text-slate-500')}>lãi {margin.toFixed(0)}%</p>}
                          </td>
                        )}
                        <td data-label="Thành tiền" className="px-2 py-2 pt-4 text-right font-medium text-slate-900 tabular-nums">{money(amount)}</td>
                        <td className="pt-2 pr-3 text-right">
                          <IconButton label="Xóa hạng mục" size="sm" className="hover:text-red-600 sm:opacity-60 sm:group-hover:opacity-100" onClick={() => setItems((list) => list.filter((i) => i.id !== item.id))}><Trash2 className="size-4" /></IconButton>
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="bg-slate-50/60">
                          <td />
                          <td colSpan={cols - 1} className="px-2 pb-4">
                            <DetailsEditor item={item} onChange={(details) => update(item.id, { details })} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
                <tr>
                  <td />
                  <td colSpan={cols - 1} className="px-2 py-1.5">
                    <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => addToGroup(group.key)}>Thêm hạng mục vào nhóm</Button>
                  </td>
                </tr>
              </tbody>
            )
          })}
        </table>
      </div>
      {!items.length && <p className="px-5 py-6 text-center text-sm text-slate-500">Chưa có hạng mục – thêm nhóm hạng mục hoặc áp dụng mẫu báo giá.</p>}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => { const key = removing; setItems((list) => list.filter((i) => (i.category?.trim() ?? '') !== key)); setRemoving(null) }}
        title="Xóa nhóm hạng mục?"
        message={`Mọi hạng mục trong nhóm "${removing || 'Hạng mục khác'}" sẽ bị xóa khỏi báo giá.`}
        confirmLabel="Xóa nhóm"
      />
    </Card>
  )
}

/** Bước 10: chi phí tổng hợp (số tiền hoặc % trên tổng các nhóm – chịu VAT) và các khoản điều chỉnh khác (+/−, sau VAT) */
export function QuoteAdjustmentsEditor({ charges, setCharges, adjustments, setAdjustments, subtotal }: {
  charges: QuoteCharge[]; setCharges: (next: QuoteCharge[]) => void
  adjustments: QuoteAdjustment[]; setAdjustments: (next: QuoteAdjustment[]) => void
  subtotal: number
}) {
  const setCharge = (index: number, patch: Partial<QuoteCharge>) => setCharges(charges.map((c, i) => (i === index ? { ...c, ...patch } : c)))
  const setAdjustment = (index: number, patch: Partial<QuoteAdjustment>) => setAdjustments(adjustments.map((a, i) => (i === index ? { ...a, ...patch } : a)))
  const signed = (value: string) => { const n = Number(value.replace(/[^\d-]/g, '').replace(/(?!^)-/g, '')); return Number.isFinite(n) ? n : 0 }
  return (
    <Card>
      <CardHeader title="Chi phí tổng hợp & điều chỉnh" description="Chi phí tổng hợp (phí quản lý, dự phòng…) chịu VAT; các khoản điều chỉnh khác cộng / trừ sau VAT" />
      <div className="space-y-5 p-5 text-sm">
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-600">Chi phí tổng hợp</p>
          {charges.map((c, index) => (
            <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_36px] items-center gap-2 max-sm:[&>:first-child]:col-span-full max-sm:[&>:nth-child(3)]:col-span-2 max-sm:[&>:nth-child(4)]:col-span-2 max-sm:[&>:nth-child(4)]:text-left sm:grid-cols-[minmax(0,1fr)_120px_140px_120px_32px]">
              <Input value={c.name} onChange={(e) => setCharge(index, { name: e.target.value })} placeholder="VD: Phí quản lý dự án" aria-label="Tên chi phí" />
              <Select value={c.mode} onChange={(e) => setCharge(index, { mode: e.target.value as QuoteCharge['mode'], value: 0 })} options={[{ value: 'percent', label: '% tổng nhóm' }, { value: 'amount', label: 'Số tiền' }]} aria-label="Cách tính" />
              <Input inputMode="numeric" className="text-right" value={c.value ? (c.mode === 'amount' ? c.value.toLocaleString('vi-VN') : String(c.value)) : ''}
                onChange={(e) => setCharge(index, { value: c.mode === 'percent' ? Math.min(100, parseNum(e.target.value)) : parseNum(e.target.value) })} placeholder={c.mode === 'percent' ? '%' : '0'} aria-label="Giá trị" />
              <span className="text-right tabular-nums text-slate-700">{money(c.mode === 'percent' ? Math.round((subtotal * c.value) / 100) : c.value)}</span>
              <IconButton label="Xóa chi phí" size="sm" onClick={() => setCharges(charges.filter((_, i) => i !== index))}><Trash2 className="size-4" /></IconButton>
            </div>
          ))}
          <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setCharges([...charges, { name: '', mode: 'percent', value: 0 }])}>Thêm chi phí tổng hợp</Button>
        </div>
        <div className="space-y-2 border-t border-slate-100 pt-4">
          <p className="text-xs font-semibold text-slate-600">Các khoản điều chỉnh khác (số âm = giảm trừ)</p>
          {adjustments.map((a, index) => (
            <div key={index} className="grid grid-cols-[minmax(0,1fr)_110px_36px] items-center sm:grid-cols-[minmax(0,1fr)_160px_32px] gap-2">
              <Input value={a.name} onChange={(e) => setAdjustment(index, { name: e.target.value })} placeholder="VD: Làm tròn, phụ thu ngoài giờ" aria-label="Tên khoản điều chỉnh" />
              <Input inputMode="numeric" className="text-right" value={a.amount ? a.amount.toLocaleString('vi-VN') : ''} onChange={(e) => setAdjustment(index, { amount: signed(e.target.value) })} placeholder="0" aria-label="Số tiền điều chỉnh" />
              <IconButton label="Xóa khoản điều chỉnh" size="sm" onClick={() => setAdjustments(adjustments.filter((_, i) => i !== index))}><Trash2 className="size-4" /></IconButton>
            </div>
          ))}
          <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setAdjustments([...adjustments, { name: '', amount: 0 }])}>Thêm khoản điều chỉnh</Button>
        </div>
      </div>
    </Card>
  )
}

function DetailsEditor({ item, onChange }: { item: QuotationItem; onChange: (details: NonNullable<QuotationItem['details']>) => void }) {
  const details = item.details ?? []
  const set = (index: number, patch: Partial<(typeof details)[number]>) => onChange(details.map((d, i) => (i === index ? { ...d, ...patch } : d)))
  return (
    <div className="space-y-2 rounded-lg bg-white p-3 ring-1 ring-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-700">Chi tiết trong “{item.name || 'hạng mục'}” – đội triển khai dùng làm checklist, khách chỉ thấy dòng bật <Eye className="inline size-3.5 text-emerald-600" /></p>
        {details.length > 1 && <Button size="sm" variant="ghost" onClick={() => { const on = details.some((d) => !d.customer_visible); onChange(details.map((d) => ({ ...d, customer_visible: on }))) }}>{details.some((d) => !d.customer_visible) ? 'Cho khách xem tất cả' : 'Ẩn tất cả với khách'}</Button>}
      </div>
      {details.map((d, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_36px] items-center gap-2 max-sm:[&>:nth-child(1)]:col-span-full max-sm:[&>:nth-child(2)]:col-span-full sm:grid-cols-[110px_minmax(0,1fr)_80px_90px_118px_32px]">
          <Select value={d.kind} onChange={(e) => set(index, { kind: e.target.value as DetailKind })} options={Object.entries(DETAIL_KIND).map(([value, label]) => ({ value, label }))} />
          <Input value={d.name} onChange={(e) => set(index, { name: e.target.value })} placeholder="VD: Loa line array, Kỹ thuật viên âm thanh…" />
          <Input inputMode="numeric" className="text-right" value={d.quantity ?? ''} onChange={(e) => set(index, { quantity: parseNum(e.target.value) || null })} placeholder="SL" />
          <Input value={d.unit ?? ''} onChange={(e) => set(index, { unit: e.target.value })} placeholder="ĐVT" />
          <button type="button" aria-pressed={!!d.customer_visible} onClick={() => set(index, { customer_visible: !d.customer_visible })} title="Bấm để đổi: khách xem được / chỉ nội bộ"
            className={cn('inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium ring-1 ring-inset transition', d.customer_visible ? 'bg-emerald-50 text-emerald-800 ring-emerald-600/30' : 'bg-slate-50 text-slate-500 ring-slate-300')}>
            {d.customer_visible ? <><Eye className="size-3.5" />Khách xem</> : <><EyeOff className="size-3.5" />Nội bộ</>}
          </button>
          <IconButton label="Xóa dòng" size="sm" onClick={() => onChange(details.filter((_, i) => i !== index))}><Trash2 className="size-4" /></IconButton>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {(Object.keys(DETAIL_KIND) as DetailKind[]).map((kind) => (
          <Button key={kind} size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => onChange([...details, { kind, name: '', quantity: null, unit: null }])}>{DETAIL_KIND[kind]}</Button>
        ))}
      </div>
    </div>
  )
}

/** Nhắc khi báo giá chưa có chi phí nhân sự; bấm để thêm nhóm "Nhân sự" với các vị trí thường dùng */
export function StaffingNotice({ items, setItems, guests }: { items: QuotationItem[]; setItems: (fn: (list: QuotationItem[]) => QuotationItem[]) => void; guests: number }) {
  if (!items.length) return null
  const total = staffingTotal(items)
  const unpriced = items.filter((i) => isStaffingItem(i) && i.unit_price <= 0)
  if (total > 0 && !unpriced.length) {
    return <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 ring-1 ring-emerald-600/20"><UsersRound className="size-4 shrink-0" />Đã có chi phí nhân sự: <b className="tabular-nums">{money(total)}</b></p>
  }
  const add = () => setItems((list) => [...list, ...[
    ['Quản lý và điều phối sự kiện', 1], ['Nhân viên hậu cần, setup', Math.max(2, Math.ceil(guests / 50))], ['Kỹ thuật viên âm thanh, ánh sáng', 2], ['Lễ tân, đón khách', Math.max(2, Math.ceil(guests / 100))],
  ].map(([name, quantity]) => ({ ...blankItem('Nhân sự'), name: String(name), unit: 'Người', quantity: Number(quantity) }))])
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-500/40">
      <span className="flex items-center gap-2"><UsersRound className="size-4 shrink-0" />{unpriced.length ? `Còn ${unpriced.length} dòng nhân sự chưa có đơn giá.` : 'Báo giá chưa có chi phí nhân sự – khách cần thấy phần tiền trả cho người thực hiện.'}</span>
      {!unpriced.length && <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={add}>Thêm nhóm Nhân sự</Button>}
    </div>
  )
}

/** Tổng giá vốn, lãi gộp, biên (vạch 20–30%), dự phòng, lợi nhuận kỳ vọng – chỉ nội bộ */
export function MarginPanel({ net, cost }: { net: number; cost: number }) {
  const check = financeCheck(net, cost)
  const level = MARGIN_LEVEL[check.level]
  const pos = Math.max(0, Math.min(100, ((check.margin ?? 0) / 50) * 100))
  return (
    <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs ring-1 ring-slate-200">
      <div className="flex items-center justify-between"><span className="font-semibold text-slate-700">Biên lợi nhuận (nội bộ)</span><Badge tone={level.tone} dot={false}>{level.label}</Badge></div>
      <div className="flex justify-between"><span className="text-slate-500">Tổng giá vốn</span><span className="tabular-nums">{money(cost)}</span></div>
      <div className="flex justify-between"><span className="text-slate-500">Lãi gộp</span><span className="font-medium tabular-nums">{money(net - cost)} {check.margin !== null && `(${check.margin.toFixed(1)}%)`}</span></div>
      <div className="relative mt-1 h-2 rounded-full bg-slate-200" title={`Vùng mục tiêu ${MARGIN_MIN}–${MARGIN_MAX}%`}>
        <div className="absolute inset-y-0 rounded-full bg-emerald-300" style={{ left: `${(MARGIN_MIN / 50) * 100}%`, width: `${((MARGIN_MAX - MARGIN_MIN) / 50) * 100}%` }} />
        {check.margin !== null && cost > 0 && <div className="absolute -top-1 h-4 w-1 rounded bg-slate-900" style={{ left: `calc(${pos}% - 2px)` }} />}
      </div>
      <div className="flex justify-between text-[11px] text-slate-500"><span>0%</span><span>{MARGIN_MIN}%</span><span>{MARGIN_MAX}%</span><span>50%</span></div>
      <div className="flex justify-between"><span className="text-slate-500">Trần giá vốn ({100 - MARGIN_MIN}% trước VAT)</span><span className="tabular-nums">{money(check.cap)}</span></div>
      <div className="flex justify-between"><span className="text-slate-500">Dự phòng rủi ro ({RESERVE_RATE}%)</span><span className="tabular-nums">{money(check.reserve)}</span></div>
      <div className="flex justify-between border-t border-slate-200 pt-2"><span className="text-slate-600">Lợi nhuận kỳ vọng</span><span className={cn('font-semibold tabular-nums', check.profit < 0 ? 'text-red-600' : 'text-emerald-700')}>{money(check.profit)}</span></div>
    </div>
  )
}
