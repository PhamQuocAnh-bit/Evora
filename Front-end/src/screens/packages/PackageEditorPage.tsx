import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Save } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Button } from '../../components/ui/Button'
import { Card, CardHeader } from '../../components/ui/Card'
import { ChecklistTable } from '../../components/ui/Choice'
import { Checkbox, Field, Input, Select, Textarea } from '../../components/ui/Form'
import { useToast } from '../../components/ui/Toast'
import { EVENT_TYPES, SERVICE_GROUPS } from '../../constants/status'
import { packageApi, type ApiPackage, type PackagePayload } from '../../data/api/operations'
import { quotationBreakdown } from '../../data/selectors'
import { useCurrentUser } from '../../data/store'
import type { QuotationItem } from '../../types/models'
import { money, uid } from '../../utils/format'
import { orderByGroup, QuotationItemsEditor, StaffingNotice } from '../quotations/QuotationItemsEditor'
import { canManagePackages, durationLabel } from './packageUtils'
import { PackageDetailView } from './PackageDetailView'
import { PackageTasksEditor, type PackageTaskDraft } from './PackageTasksEditor'

const toItems = (p: ApiPackage): QuotationItem[] => p.items.map((i) => ({ id: uid('qi'), name: i.item_name, description: i.description ?? undefined, unit: i.unit ?? 'Gói', quantity: i.quantity, days: i.days, unit_price: i.unit_price, unit_cost: i.unit_cost ?? 0, category: i.category ?? undefined, details: i.details ?? [], note: i.note ?? undefined }))

/** Soạn gói (Quản lý / admin) hoặc xem chi tiết gói (CSKH) */
export function PackageEditorPage() {
  const { id } = useParams()
  const user = useCurrentUser()
  const navigate = useNavigate()
  const toast = useToast()
  const editable = canManagePackages(user)
  const [loaded, setLoaded] = useState(!id)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [eventType, setEventType] = useState(EVENT_TYPES[0] ?? '')
  const [description, setDescription] = useState('')
  const [guests, setGuests] = useState('50')
  const [hours, setHours] = useState('2')
  const [vat, setVat] = useState('8')
  const [groups, setGroups] = useState<string[]>([])
  const [active, setActive] = useState(true)
  const [sortOrder, setSortOrder] = useState(0)
  const [items, setItems] = useState<QuotationItem[]>([])
  const [tasks, setTasks] = useState<PackageTaskDraft[]>([])
  const [busy, setBusy] = useState(false)
  // Có id: mặc định xem gói (thông tin + báo giá + công việc); Quản lý bấm "Chỉnh sửa" mới mở form
  const [pkg, setPkg] = useState<ApiPackage | null>(null)
  const [editing, setEditing] = useState(!id)

  useEffect(() => {
    if (!id) return
    packageApi.get(id).then((p) => {
      setPkg(p)
      setCode(p.code); setName(p.name); setEventType(p.event_type); setDescription(p.description ?? ''); setGuests(String(p.guest_count)); setHours(String(p.duration_hours))
      setVat(String(p.vat_rate)); setGroups(p.service_groups); setActive(p.is_active); setSortOrder(p.sort_order); 
      const loadedItems = toItems(p)
      setItems(loadedItems)
      setTasks(p.tasks.map((t) => ({ ...t, key: uid('pt'), itemId: loadedItems[p.items.findIndex((i) => i.line_no === t.item_line_no)]?.id ?? '' })))
      setLoaded(true)
    }).catch((e: Error) => { toast.error('Không tải được gói', e.message); navigate('/app/packages') })
  }, [id, navigate, toast])

  const breakdown = quotationBreakdown({ items, discount: 0, vat_rate: Number(vat) })

  const save = async () => {
    const ordered = orderByGroup(items)
    const payload: PackagePayload = {
      code: code.trim(), name: name.trim(), event_type: eventType, description: description.trim() || undefined, guest_count: Number(guests) || 0,
      duration_hours: Number(hours) || 0, vat_rate: Number(vat), service_groups: groups, is_active: active, sort_order: sortOrder,
      items: ordered.map((i) => ({ item_name: i.name.trim(), description: i.description, quantity: i.quantity, unit_price: i.unit_price, unit: i.unit, note: i.note, category: i.category?.trim() || undefined, days: i.days ?? 1, unit_cost: i.unit_cost ?? 0, details: (i.details ?? []).filter((d) => d.name.trim()) })),
      tasks: tasks.filter((t) => t.title.trim()).map(({ key: _key, itemId, ...t }) => ({ ...t, title: t.title.trim(), id: undefined, item_line_no: ordered.findIndex((i) => i.id === itemId) + 1 || null })),
    }
    setBusy(true)
    try {
      const saved = id ? await packageApi.update(id, payload) : await packageApi.create(payload)
      toast.success(id ? 'Đã lưu gói' : 'Đã tạo gói', `${saved.name} · ${money(saved.price_total)}`)
      setPkg(saved)
      setEditing(false)
      navigate(`/app/packages/${saved.id}`, { replace: true })
    } catch (e) {
      toast.error('Chưa lưu được gói', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!loaded) return <p className="py-16 text-center text-sm text-slate-500">Đang tải…</p>
  if (id && pkg && !editing) return <PackageDetailView pkg={pkg} onEdit={editable ? () => setEditing(true) : undefined} />

  return (
    <>
      <PageHeader title={id ? name || 'Gói sự kiện' : 'Tạo gói sự kiện'} breadcrumbs={[{ label: 'Gói sự kiện', to: '/app/packages' }, { label: id ? code : 'Tạo mới' }]}
        actions={editable && <>
          <Button variant="secondary" onClick={() => (id ? setEditing(false) : navigate('/app/packages'))}>Hủy</Button>
          <Button icon={<Save className="size-4" />} loading={busy} onClick={() => void save()}>{id ? 'Lưu gói' : 'Tạo gói'}</Button>
        </>} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Thông tin gói" />
            <fieldset disabled={!editable} className="grid gap-4 p-5 sm:grid-cols-2">
              <Field label="Mã gói" required hint="Chữ, số, '-' – vd. HN-50">{(fid) => <Input id={fid} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />}</Field>
              <Field label="Tên gói" required>{(fid) => <Input id={fid} value={name} onChange={(e) => setName(e.target.value)} placeholder="Hội nghị nhỏ 50 khách – 2 giờ" />}</Field>
              <Field label="Loại sự kiện" required>{(fid) => <Select id={fid} value={eventType} onChange={(e) => setEventType(e.target.value)} options={EVENT_TYPES.map((t) => ({ value: t, label: t }))} />}</Field>
              <Field label="Số khách" required>{(fid) => <Input id={fid} inputMode="numeric" value={guests} onChange={(e) => setGuests(e.target.value.replace(/\D/g, ''))} />}</Field>
              <Field label="Thời lượng (giờ)" required hint={Number(hours) ? durationLabel(Number(hours)) : undefined}>{(fid) => <Input id={fid} inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value.replace(/\D/g, ''))} />}</Field>
              <Field label="Thuế VAT">{(fid) => <Select id={fid} value={vat} onChange={(e) => setVat(e.target.value)} options={[{ value: '0', label: 'Không VAT' }, { value: '8', label: 'VAT 8%' }, { value: '10', label: 'VAT 10%' }]} />}</Field>
              <Field label="Mô tả" className="sm:col-span-2">{(fid) => <Textarea id={fid} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Gói phù hợp cho…, đã gồm…" />}</Field>
              <div className="sm:col-span-2"><Checkbox label="Đang bán (hiện trong gợi ý gói khi tư vấn)" checked={active} onChange={setActive} /></div>
            </fieldset>
          </Card>

          <Card>
            <CardHeader title="Nhóm dịch vụ của gói" description="Điền vào hồ sơ khi CSKH áp dụng gói" />
            <div className="p-5"><ChecklistTable selected={groups} onChange={setGroups} options={SERVICE_GROUPS} disabled={!editable} itemHeader="Nhóm dịch vụ" checkHeader="Có trong gói" /></div>
          </Card>

          <StaffingNotice items={items} setItems={setItems} guests={100} />
          <fieldset disabled={!editable}><QuotationItemsEditor items={items} setItems={setItems} revisionFor={() => []} showCost={editable} /></fieldset>

          <PackageTasksEditor items={items} tasks={tasks} onChange={setTasks} />
        </div>

        <aside>
          <Card className="sticky top-24">
            <CardHeader title="Giá trọn gói" description="Tự tính từ hạng mục" />
            <div className="space-y-2 p-5 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Tổng hạng mục</span><span className="tabular-nums">{money(breakdown.subtotal)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">VAT ({vat}%)</span><span className="tabular-nums">{money(breakdown.vat)}</span></div>
              <div className="flex items-end justify-between border-t border-slate-200 pt-3"><span className="font-semibold">Giá trọn gói</span><span className="text-xl font-semibold text-brand-700 tabular-nums">{money(breakdown.total)}</span></div>
              <p className="pt-2 text-xs text-slate-500">{Number(guests) || 0} khách · {Number(hours) ? durationLabel(Number(hours)) : '—'} · {items.length} hạng mục · {tasks.length} công việc</p>
            </div>
          </Card>
        </aside>
      </div>
    </>
  )
}
