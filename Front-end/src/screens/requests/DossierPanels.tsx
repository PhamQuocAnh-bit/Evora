// Giai đoạn 1 (chế độ API) – UC-03 Hoàn thiện Hồ sơ sự kiện, Ghi nhận liên hệ; UC-04 Đánh giá yêu cầu.
// Mọi dữ liệu đọc / ghi trực tiếp ở Event Service; máy chủ kiểm tra quyền, trạng thái và tính đầy đủ.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, PhoneCall, PhoneOff, Plus, Save, ShieldCheck, XCircle } from 'lucide-react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Alert, Card, CardHeader, EmptyState } from '../../components/ui/Card'
import { AUDIENCES, CONCEPTS, CONSTRAINTS, ChecklistTable, ChipMulti, EVENT_TYPES, OBJECTIVES, ORGANIZATION_FORMATS, SelectOther, SETUP_REQUIREMENTS, SPECIAL_NOTES } from '../../components/ui/Choice'
import { Field, Input, Select, Textarea } from '../../components/ui/Form'
import type { ApiConsultation, ApiEvaluation, ApiRequest } from '../../data/api/contracts'
import { requestApi, type DossierPayload, type EvaluationPayload } from '../../data/api/endpoints'
import { useApi } from '../../data/api/useApi'
import { userName } from '../../data/selectors'
import { useStore } from '../../data/store'
import { dateTime } from '../../utils/format'
import { useTemplates } from '../quotations/QuotationItemsEditor'
import { AssessmentCard } from './AssessmentCard'
import { PackageSuggestions } from './PackageSuggestions'
import { fullSelection, missingServices, partOf, servicesFrom, SUPPORT_SCOPES, type RequestScope } from './supportScope'
import { joinChoices, splitChoices } from '../../components/ui/Choice'

// GĐ6: lựa chọn hay gặp cho phiếu đánh giá (hạn chế gõ chữ)
const EVAL_CONDITIONS = ['Đặt cọc 40% trước khi triển khai', 'Khách chốt số lượng khách trước 7 ngày', 'Khách cung cấp nội dung, logo trước 14 ngày', 'Địa điểm cho setup trước 1 ngày', 'Thanh toán đúng tiến độ hợp đồng']
const EVAL_RISKS = ['Thời gian chuẩn bị gấp', 'Ngân sách sát / thiếu', 'Thời tiết (ngoài trời)', 'Cao điểm cuối năm – khan hiếm nhà cung cấp', 'Yêu cầu kỹ thuật phức tạp', 'Số khách có thể biến động', 'Cần giấy phép địa phương']

const CHANNELS = [
  { value: 'phone', label: 'Điện thoại' }, { value: 'zalo', label: 'Zalo' }, { value: 'email', label: 'Email' },
  { value: 'meeting', label: 'Gặp trực tiếp' }, { value: 'other', label: 'Khác' },
]
const PRIORITY = [{ value: 'high', label: 'Cao' }, { value: 'medium', label: 'Trung bình' }, { value: 'low', label: 'Thấp' }]
const RESULTS = [
  { value: 'accept', label: 'Đồng ý tiếp nhận', hint: 'Hồ sơ chuyển "Chờ lập báo giá"' },
  { value: 'need_customer', label: 'Cần khách hàng xác nhận/cập nhật', hint: 'CSKH liên hệ lại khách hàng' },
  { value: 'reject', label: 'Từ chối', hint: 'Bắt buộc ghi lý do' },
]

/** Hồ sơ sự kiện đầy đủ từ máy chủ (dùng chung cho các panel) */
export function useDossier(id: string, version: string) {
  const [dossier, setDossier] = useState<ApiRequest | null>(null)
  const load = useCallback(() => requestApi.get(id).then(setDossier).catch(() => setDossier(null)), [id])
  useEffect(() => { void load() }, [load, version])
  return { dossier, reload: load }
}

/** ISO → giá trị ô datetime-local theo GIỜ MÁY NGƯỜI DÙNG (toISOString() là giờ UTC – từng làm lệch 7 tiếng khi lưu lại) */
const toInput = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** UC-03 bước 6-8: cập nhật / bổ sung các thông tin chi tiết đã xác nhận với khách hàng ("Lưu nháp") */
/** Bản nháp hồ sơ đang sửa: trang cha dùng để tự lưu trước khi "Chuyển đánh giá" và cảnh báo khi rời / đổi tab (T-708) */
const OCCUPATIONS = ['Chủ doanh nghiệp', 'Giám đốc / quản lý', 'Nhân viên văn phòng', 'Nhân sự / hành chính', 'Marketing / truyền thông', 'Kinh doanh / bán hàng', 'Kế toán / tài chính', 'Giáo viên / giảng viên', 'Bác sĩ / y tế', 'Kỹ sư / kỹ thuật', 'Công chức / viên chức', 'Sinh viên', 'Tự do']

export interface DossierDraft { dirty: boolean; save: () => Promise<boolean> }

export function DossierPanel({ dossier, editable, onSaved, onDraft }: { dossier: ApiRequest; editable: boolean; onSaved: () => void; onDraft?: (draft: DossierDraft | null) => void }) {
  const api = useApi()
  const initial = (): DossierPayload => ({
    requester_name: dossier.requester_name, requester_phone: dossier.requester_phone, requester_email: dossier.requester_email,
    customer_company: dossier.customer_company ?? '', customer_address: dossier.customer_address ?? '', event_type: dossier.event_type,
    customer_id_number: dossier.customer_id_number ?? '', customer_birth_date: dossier.customer_birth_date ?? '',
    customer_gender: dossier.customer_gender ?? '', customer_occupation: dossier.customer_occupation ?? '',
    event_name: dossier.event_name ?? '', expected_duration_hours: dossier.expected_duration_hours ?? undefined,
    request_scope: dossier.request_scope ?? '', support_areas: dossier.support_areas ?? [], area_details: dossier.area_details ?? {},
    expected_start_time: toInput(dossier.expected_start_time), expected_location: dossier.expected_location ?? '',
    guest_count: dossier.guest_count ?? undefined, expected_budget: dossier.expected_budget ?? undefined,
    objective: dossier.objective ?? '', concept: dossier.concept ?? '', organization_format: dossier.organization_format ?? '',
    audience: dossier.audience ?? '', program_outline: dossier.program_outline ?? '', service_groups: dossier.service_groups,
    setup_requirements: dossier.setup_requirements ?? '', special_requirements: dossier.special_requirements ?? '', constraints_note: dossier.constraints_note ?? '',
  })
  const [v, setV] = useState<DossierPayload>(initial)
  useEffect(() => setV(initial()), [dossier.updated_at]) // eslint-disable-line react-hooks/exhaustive-deps
  const text = (key: keyof DossierPayload) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [key]: e.target.value }))

  const save = (): Promise<boolean> => api.run(async () => {
    await requestApi.updateDossier(dossier.id, {
      ...v,
      expected_start_time: v.expected_start_time ? new Date(v.expected_start_time).toISOString() : undefined,
      // Ô trống thì không gửi (ngày sinh rỗng không phải ngày hợp lệ)
      customer_birth_date: v.customer_birth_date || undefined,
      customer_gender: v.customer_gender || undefined,
      expected_duration_hours: v.expected_duration_hours ? Number(v.expected_duration_hours) : undefined,
      request_scope: v.request_scope || undefined,
      // Chỉ gửi chi tiết của các phần đang chọn; dịch vụ khách cần = các mục con đã chọn (dùng cho bảng "Bên mình tiếp nhận")
      area_details: Object.fromEntries(Object.entries(v.area_details ?? {}).filter(([k]) => (v.support_areas ?? []).includes(k))),
      service_groups: (v.support_areas ?? []).length ? servicesFrom(v.request_scope, v.support_areas ?? [], v.area_details ?? {}) : v.service_groups,
      guest_count: v.guest_count ? Number(v.guest_count) : undefined,
      expected_budget: v.expected_budget !== undefined && String(v.expected_budget) !== '' ? Number(v.expected_budget) : undefined,
    })
    onSaved()
  }, 'Lưu nháp hồ sơ thành công')

  // T-708: có thay đổi chưa lưu ⇒ báo trang cha (tự lưu trước khi chuyển đánh giá, cảnh báo khi rời trang / đổi tab)
  const dirty = editable && JSON.stringify(v) !== JSON.stringify(initial())
  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    onDraft?.({ dirty, save: () => saveRef.current() })
  }, [dirty, onDraft])
  useEffect(() => () => onDraft?.(null), [onDraft])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const setValue = (key: keyof DossierPayload) => (value: string) => setV((s) => ({ ...s, [key]: value }))
  // Góp ý GVHD: chọn từ danh sách hay gặp (select / chip) + "Khác", hạn chế gõ chữ
  const select = (key: keyof DossierPayload, label: string, options: string[], required = false) => (
    <Field label={label} required={required}>
      {(fid) => <SelectOther id={fid} value={(v[key] as string) ?? ''} onChange={setValue(key)} options={options} disabled={!editable} />}
    </Field>
  )
  // Bảng 2 cột: mục | ô tích "Khách cần" – hai bảng xếp cạnh nhau cho gọn
  const chips = (key: keyof DossierPayload, label: string, options: string[], required = false) => (
    <div>
      <p className="mb-2 text-sm font-medium text-slate-700">{label}{required && <span className="text-red-500"> *</span>}</p>
      <ChecklistTable selected={splitChoices((v[key] as string) ?? '')} onChange={(list) => setValue(key)(joinChoices(list))} options={options} disabled={!editable} />
    </div>
  )

  const field = (key: keyof DossierPayload, label: string, opts: { area?: boolean; type?: string; required?: boolean; wide?: boolean } = {}) => (
    <Field label={label} required={opts.required} className={opts.wide || opts.area ? 'sm:col-span-2' : undefined}>
      {(fid) => opts.area
        ? <Textarea id={fid} rows={2} value={(v[key] as string) ?? ''} onChange={text(key)} disabled={!editable} />
        : <Input id={fid} type={opts.type ?? 'text'} value={(v[key] as string | number | undefined) ?? ''} onChange={text(key)} disabled={!editable} />}
    </Field>
  )

  // Dịch vụ khách tích lúc gửi form (livestream, xe đưa đón…) phải thành hạng mục thì mới vào báo giá
  const missing = missingServices(v.request_scope, splitChoices(v.special_requirements ?? ''), v.support_areas ?? [], v.area_details ?? {})
  const addMissing = () => setV((s) => {
    const areas = [...(s.support_areas ?? [])]
    const details = { ...(s.area_details ?? {}) }
    for (const [part, item] of missing.flatMap((m) => m.items)) {
      if (!areas.includes(part)) areas.push(part)
      if (!(details[part] ?? []).includes(item)) details[part] = [...(details[part] ?? []), item]
    }
    return { ...s, support_areas: areas, area_details: details }
  })

  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2">Hồ sơ sự kiện{dirty && <Badge tone="amber" dot={false}>Chưa lưu</Badge>}</span>} description="Thông tin đã xác nhận với khách hàng. Các mục có dấu * bắt buộc trước khi chuyển đánh giá." action={editable && <Button size="sm" icon={<Save className="size-4" />} loading={api.busy} onClick={save}>Lưu nháp</Button>} />
      {/* Thu thập thông tin: khách hàng → thông tin sự kiện → loại hình yêu cầu → chi tiết (+ gói tương tự) */}
      <Section index={1} title="Thông tin khách hàng">
        {field('requester_name', 'Họ và tên', { required: true })}
        {field('requester_phone', 'Số điện thoại', { required: true })}
        {field('requester_email', 'Email', { required: true, type: 'email' })}
        <Field label="Giới tính">
          {(fid) => <Select id={fid} value={v.customer_gender ?? ''} onChange={text('customer_gender')} placeholder="— Chọn —" options={[{ value: 'male', label: 'Nam' }, { value: 'female', label: 'Nữ' }, { value: 'other', label: 'Khác' }]} disabled={!editable} />}
        </Field>
        <Field label="Ngày sinh">
          {(fid) => <Input id={fid} type="date" value={v.customer_birth_date ?? ''} max={new Date(Date.now() - 16 * 365.25 * 864e5).toISOString().slice(0, 10)} onChange={text('customer_birth_date')} disabled={!editable} />}
        </Field>
        <Field label="Số CCCD / CMND">
          {(fid) => <Input id={fid} inputMode="numeric" maxLength={12} value={v.customer_id_number ?? ''} onChange={(e) => setV((s) => ({ ...s, customer_id_number: e.target.value.replace(/\D/g, '') }))} placeholder="12 số (CCCD) hoặc 9 số (CMND)" disabled={!editable} />}
        </Field>
        {select('customer_occupation', 'Nghề nghiệp', OCCUPATIONS)}
        {field('customer_company', 'Nơi công tác')}
      </Section>
      <Section index={2} title="Thông tin sự kiện">
        {select('event_type', 'Loại sự kiện', EVENT_TYPES, true)}
        <Field label="Tên sự kiện" hint="Không bắt buộc">
          {(fid) => <Input id={fid} value={v.event_name ?? ''} onChange={text('event_name')} placeholder="VD: Year End Party 2026 – Công ty ABC" disabled={!editable} />}
        </Field>
        {field('expected_start_time', 'Ngày tổ chức', { required: true, type: 'datetime-local' })}
        <DurationField hours={v.expected_duration_hours} onChange={(h) => setV((s) => ({ ...s, expected_duration_hours: h }))} disabled={!editable} />
        {field('guest_count', 'Số lượng khách', { required: true, type: 'number' })}
        {field('expected_budget', 'Ngân sách dự kiến (₫)', { required: true, type: 'number' })}
        {select('organization_format', 'Hình thức tổ chức', ORGANIZATION_FORMATS, true)}
        {field('expected_location', 'Địa điểm yêu cầu', { required: true })}
        {chips('objective', 'Mục tiêu / mục đích tổ chức', OBJECTIVES, true)}
        {chips('audience', 'Đối tượng tham dự', AUDIENCES, true)}
        {chips('concept', 'Chủ đề / concept mong muốn', CONCEPTS)}
        {field('program_outline', 'Nội dung / chương trình dự kiến', { area: true })}
      </Section>
      <Section index={3} title="Loại hình yêu cầu">
        <div className="space-y-3 sm:col-span-2">
          <div className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(SUPPORT_SCOPES) as RequestScope[]).map((key) => {
              const on = v.request_scope === key
              return (
                <label key={key} className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm transition ${on ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-slate-300'} ${editable ? '' : 'pointer-events-none opacity-80'}`}>
                  <input type="radio" name="request_scope" checked={on} disabled={!editable} className="mt-0.5 accent-brand-600"
                    onChange={() => setV((s) => ({ ...s, request_scope: key, ...(key === 'full' ? fullSelection() : { support_areas: [], area_details: {} }) }))} />
                  <span><span className="block font-medium text-slate-900">{SUPPORT_SCOPES[key].label} {on && <span className="text-red-500">*</span>}</span><span className="block text-xs text-slate-500">{SUPPORT_SCOPES[key].hint}</span></span>
                </label>
              )
            })}
          </div>
          {v.request_scope === 'full' || v.request_scope === 'partial' ? (
            <div>
              <p className="mb-2 text-sm font-medium text-slate-700">{v.request_scope === 'full' ? 'Trọn gói gồm' : 'Các mảng cần hỗ trợ'} <span className="text-red-500">*</span></p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {SUPPORT_SCOPES[v.request_scope].parts.map((part) => {
                  const on = (v.support_areas ?? []).includes(part.key)
                  return (
                    <label key={part.key} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${on ? 'border-brand-300 bg-brand-50/60 font-medium text-slate-900' : 'border-slate-200 text-slate-600'} ${editable ? '' : 'pointer-events-none'}`}>
                      <input type="checkbox" checked={on} disabled={!editable} className="size-4 accent-brand-600"
                        onChange={(e) => setV((s) => ({ ...s, support_areas: e.target.checked ? [...(s.support_areas ?? []), part.key] : (s.support_areas ?? []).filter((k) => k !== part.key),
                          area_details: e.target.checked && s.request_scope === 'full' ? { ...(s.area_details ?? {}), [part.key]: part.core ?? [] } : s.area_details }))} />
                      {part.label}
                    </label>
                  )
                })}
              </div>
            </div>
          ) : <p className="text-sm text-amber-700">Chọn loại hình yêu cầu để hiện các phần cần hỗ trợ.</p>}
        </div>
      </Section>
      <Section index={4} title="Chi tiết sự kiện">
        <p className="text-sm text-slate-600 sm:col-span-2">Chọn những gì công ty sẽ cung cấp cho sự kiện; mỗi hạng mục là một dòng báo giá. Các công việc cần làm được lập sau, trong kế hoạch sự kiện.</p>
        {missing.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:col-span-2">
            <p className="min-w-0"><b className="font-medium">Khách đã yêu cầu {missing.map((m) => m.request.toLowerCase()).join('; ')}</b> nhưng chưa có hạng mục tương ứng nên sẽ không vào báo giá.</p>
            {editable && <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={addMissing}>Thêm vào hạng mục</Button>}
          </div>
        )}
        {(v.support_areas ?? []).length ? (v.support_areas ?? []).map((key) => {
          const part = partOf(v.request_scope, key)
          if (!part) return null
          const chosen = (v.area_details ?? {})[key] ?? []
          const known = part.groups.flatMap((g) => g.items)
          // Hạng mục tự nhập, hoặc đã chọn theo danh mục cũ
          const custom = chosen.filter((c) => !known.includes(c))
          const setChosen = (next: string[]) => setV((s) => ({ ...s, area_details: { ...(s.area_details ?? {}), [key]: next } }))
          return (
            <div key={key} className="rounded-xl border border-slate-200 sm:col-span-2">
              <p className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 text-sm font-semibold text-slate-900">
                {part.label}<span className="text-xs font-normal text-slate-500">{chosen.length} hạng mục đã chọn</span>
              </p>
              <div className="grid items-start gap-3 p-3 lg:grid-cols-3">
                {part.groups.map((group) => {
                  const own = chosen.filter((c) => group.items.includes(c))
                  return (
                    <ChecklistTable key={group.title} selected={own} options={group.items} disabled={!editable} itemHeader={group.title} checkHeader="Cần" allowCustom={false}
                      onChange={(list) => setChosen([...chosen.filter((c) => !own.includes(c)), ...list])} />
                  )
                })}
                {(editable || custom.length > 0) && (
                  <div className="lg:col-span-3"><ChecklistTable selected={custom} options={[]} disabled={!editable} itemHeader="Hạng mục khác" checkHeader="Cần"
                    onChange={(list) => setChosen([...chosen.filter((c) => !custom.includes(c)), ...list.filter((c) => !chosen.includes(c) || custom.includes(c))])} /></div>
                )}
              </div>
            </div>
          )
        }) : <p className="text-sm text-slate-500 sm:col-span-2">Chọn các phần cần hỗ trợ ở mục 3 để hiện hạng mục chi tiết.</p>}
        {chips('special_requirements', 'Yêu cầu đặc biệt (chỉ ghi chú, không vào báo giá)', SPECIAL_NOTES)}
        {chips('setup_requirements', 'Yêu cầu thời gian setup / tháo dỡ', SETUP_REQUIREMENTS)}
        {chips('constraints_note', 'Ràng buộc liên quan', CONSTRAINTS)}
        {/* Gói sự kiện cố định tương tự (giá chênh ngân sách ≤ 50 triệu) – tư vấn, khách đồng ý thì áp dụng */}
        <div className="-mx-5 sm:col-span-2"><PackageSuggestions dossier={dossier} editable={editable} dirty={dirty} onApplied={onSaved} /></div>
      </Section>
    </Card>
  )
}

/** UC-03 bước 3-5 / 2a: Lịch sử liên hệ / trao đổi và ghi nhận liên hệ mới */
/** Số lần "Không liên hệ được" từ đó gợi ý hủy yêu cầu (khách spam / số máy sai) */
export const UNREACHABLE_LIMIT = 3

export function ContactPanel({ requestId, editable, version, onSaved, onCancelRequest }: {
  requestId: string; editable: boolean; version: string; onSaved: (result: string) => void
  /** Mở hộp hủy yêu cầu (truyền số lần không liên hệ được để gợi ý lý do); không truyền = không được hủy */
  onCancelRequest?: (unreachable: number) => void
}) {
  const { data } = useStore()
  const api = useApi()
  const [logs, setLogs] = useState<ApiConsultation[]>([])
  // Thời gian liên hệ = đúng lúc bấm "Ghi nhận liên hệ" (không nhập tay)
  const [form, setForm] = useState({ channel: 'phone', result: 'reached', note: '' })
  // Form ghi nhận gập lại sau nút "+ Liên hệ mới"; chưa có lần liên hệ nào thì mở sẵn
  const [creating, setCreating] = useState<boolean | null>(null)
  const load = useCallback(() => requestApi.consultations(requestId).then(setLogs).catch(() => setLogs([])), [requestId])
  useEffect(() => { void load() }, [load, version])

  const add = () => api.run(async () => {
    await requestApi.addContact(requestId, { ...form, contacted_at: new Date().toISOString(), note: form.note.trim() || undefined })
    setForm((s) => ({ ...s, note: '' }))
    setCreating(false)
    await load()
    onSaved(form.result)
  }, 'Lưu lịch sử liên hệ thành công')

  const showForm = creating ?? logs.length === 0
  const unreachable = logs.filter((log) => log.result === 'unreachable').length
  return (
    <Card>
      <CardHeader title="Lịch sử liên hệ / trao đổi" description={`${logs.length} lần liên hệ`}
        action={editable && (
          <div className="flex gap-2">
            {onCancelRequest && <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50" icon={<XCircle className="size-4" />} onClick={() => onCancelRequest(unreachable)}>Hủy yêu cầu</Button>}
            {!showForm && <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Liên hệ mới</Button>}
          </div>
        )} />
      {editable && onCancelRequest && unreachable >= UNREACHABLE_LIMIT && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-100 bg-red-50 px-5 py-2.5 text-sm text-red-800">
          <span>Đã <b>{unreachable} lần</b> không liên hệ được khách hàng – có thể là yêu cầu spam hoặc sai thông tin.</span>
          <Button size="sm" variant="danger" icon={<XCircle className="size-4" />} onClick={() => onCancelRequest(unreachable)}>Hủy yêu cầu</Button>
        </div>
      )}
      {editable && showForm && (
        <div className="grid gap-3 border-b border-slate-100 p-5 sm:grid-cols-2">
          <Field label="Kênh liên hệ" required>{(id) => <Select id={id} value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })} options={CHANNELS} />}</Field>
          <Field label="Kết quả" required>{(id) => <Select id={id} value={form.result} onChange={(e) => setForm({ ...form, result: e.target.value })} options={[{ value: 'reached', label: 'Liên hệ được' }, { value: 'unreachable', label: 'Không liên hệ được' }]} />}</Field>
          <Field label="Nội dung ghi chú" className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Nhu cầu đã xác nhận, phương án đề xuất…" />}</Field>
          <div className="flex items-center justify-between gap-3 sm:col-span-2">
            <p className="text-xs text-slate-500">Thời gian liên hệ được ghi đúng lúc bấm nút.</p>
            <div className="flex gap-2">
              {logs.length > 0 && <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>Hủy</Button>}
              <Button size="sm" icon={<Plus className="size-4" />} loading={api.busy} onClick={add}>Ghi nhận liên hệ</Button>
            </div>
          </div>
        </div>
      )}
      {!logs.length ? <EmptyState title="Chưa có lần liên hệ nào" /> : (
        <ul className="divide-y divide-slate-100">
          {logs.map((log) => (
            <li key={log.id} className="flex gap-3 px-5 py-3 text-sm">
              {log.result === 'unreachable' ? <PhoneOff className="mt-0.5 size-4 shrink-0 text-red-500" /> : <PhoneCall className="mt-0.5 size-4 shrink-0 text-emerald-600" />}
              <div className="min-w-0 flex-1">
                <p className="text-slate-800">
                  <b className="font-medium">{dateTime(log.contacted_at ?? log.created_at)}</b>
                  {log.channel && <> · {CHANNELS.find((c) => c.value === log.channel)?.label}</>}
                  {log.result && <Badge className="ml-2" tone={log.result === 'reached' ? 'green' : 'red'} dot={false}>{log.result === 'reached' ? 'Liên hệ được' : 'Không liên hệ được'}</Badge>}
                </p>
                {log.content && <p className="mt-1 text-slate-600">{log.content}</p>}
                <p className="mt-0.5 text-xs text-slate-500">Ghi nhận bởi {userName(data, log.staff_id)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/** UC-04: phiếu đánh giá của Quản lý – lưu nháp / xác nhận; và các kết quả đánh giá đã chốt */
export function EvaluationFormPanel({ dossier, editable, onSaved }: { dossier: ApiRequest; editable: boolean; onSaved: () => void }) {
  const { data } = useStore()
  const api = useApi()
  const [form, setForm] = useState<EvaluationPayload>({ priority: dossier.priority ?? '', result: '' })
  const [history, setHistory] = useState<ApiEvaluation[]>([])
  const load = useCallback(async () => {
    setHistory(await requestApi.evaluations(dossier.id).catch(() => []))
    if (editable) {
      const draft = await requestApi.evaluationDraft(dossier.id).catch(() => null)
      if (draft) setForm({ priority: draft.priority ?? '', result: draft.result ?? '', scope_note: draft.scope_note ?? '', conditions: draft.conditions ?? '', notes: draft.notes ?? '', risk_note: draft.risk_note ?? '', customer_requests: draft.customer_requests ?? '' })
    }
  }, [dossier.id, editable])
  useEffect(() => { void load() }, [load, dossier.updated_at])
  const set = (key: keyof EvaluationPayload) => (e: { target: { value: string } }) => setForm((s) => ({ ...s, [key]: e.target.value }))
  const setValue = (key: keyof EvaluationPayload) => (value: string) => setForm((s) => ({ ...s, [key]: value }))
  const templates = useTemplates(api.apiMode)
  const submit = (draft: boolean) => api.run(async () => {
    await requestApi.evaluate(dossier.id, { ...form, priority: form.priority || undefined, result: form.result || undefined, draft })
    onSaved()
  }, draft ? 'Lưu nháp đánh giá thành công' : 'Đã xác nhận kết quả đánh giá')

  return (
    <div className="space-y-6">
      <AssessmentCard request={dossier} templates={templates} onApply={editable ? (a, template) => setForm((f) => ({
        ...f,
        priority: a.priority,
        scope_note: joinChoices(dossier.service_groups?.length ? dossier.service_groups : template ? [...new Set(template.items.map((i) => i.category))] : []),
        risk_note: joinChoices([...(f.risk_note ? [f.risk_note] : []), ...a.risks]),
        conditions: f.conditions || `Quy mô ${a.scale.label.toLowerCase()}, cần khoảng ${a.staff.total} nhân sự, chuẩn bị tối thiểu ${a.prep.needDays} ngày`,
      })) : undefined} />
      {editable && (
        <Card>
          <CardHeader title="Đánh giá yêu cầu" description="Xác định khả năng đáp ứng, mức ưu tiên, điều kiện và rủi ro – làm cơ sở lập báo giá." />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Mức độ ưu tiên" required>{(id) => <Select id={id} value={form.priority ?? ''} onChange={set('priority')} placeholder="Chọn mức ưu tiên" options={PRIORITY} />}</Field>
            <div className="sm:col-span-2">
              <p className="mb-2 text-sm font-medium text-slate-700">Kết quả đánh giá <span className="text-red-500">*</span></p>
              <div className="grid gap-2 sm:grid-cols-3">
                {RESULTS.map((r) => (
                  <label key={r.value} className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm transition ${form.result === r.value ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-slate-300'}`}>
                    <input type="radio" name="result" checked={form.result === r.value} onChange={() => setForm({ ...form, result: r.value })} className="mt-0.5 accent-brand-600" />
                    <span><span className="block font-medium text-slate-900">{r.label}</span><span className="block text-xs text-slate-500">{r.hint}</span></span>
                  </label>
                ))}
              </div>
            </div>
            <div className="sm:col-span-2">
              <p className="mb-2 text-sm font-medium text-slate-700">Phạm vi dịch vụ / hạng mục có thể đáp ứng{form.result === 'accept' && <span className="text-red-500"> *</span>}</p>
              <ScopeTable requested={dossier.service_groups ?? []} value={form.scope_note ?? ''} onChange={setValue('scope_note')} />
            </div>
            <div className="sm:col-span-2">
              <p className="mb-2 text-sm font-medium text-slate-700">Các điều kiện cần đáp ứng</p>
              <ChipMulti value={form.conditions ?? ''} onChange={setValue('conditions')} options={EVAL_CONDITIONS} />
            </div>
            <div className="sm:col-span-2">
              <p className="mb-2 text-sm font-medium text-slate-700">Rủi ro / vấn đề cần lưu ý</p>
              <ChipMulti value={form.risk_note ?? ''} onChange={setValue('risk_note')} options={EVAL_RISKS} />
            </div>
            {form.result === 'need_customer' && <Field label="Thông tin cần khách hàng xác nhận / cập nhật" required className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={form.customer_requests ?? ''} onChange={set('customer_requests')} />}</Field>}
            <Field label={form.result === 'reject' ? 'Lý do từ chối' : 'Nội dung cần lưu ý'} required={form.result === 'reject'} className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={form.notes ?? ''} onChange={set('notes')} />}</Field>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="secondary" icon={<Save className="size-4" />} loading={api.busy} onClick={() => submit(true)}>Lưu nháp</Button>
              <Button icon={<ShieldCheck className="size-4" />} loading={api.busy} onClick={() => submit(false)}>Xác nhận</Button>
            </div>
          </div>
        </Card>
      )}
      <Card>
        <CardHeader title="Kết quả đánh giá" description={`${history.length} lần đánh giá`} />
        {!history.length ? <EmptyState title="Chưa có kết quả đánh giá" /> : (
          <ul className="divide-y divide-slate-100">
            {history.map((e) => (
              <li key={e.id} className="space-y-1.5 px-5 py-4 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <Badge tone={e.result === 'accept' || e.feasibility === 'feasible' ? 'green' : e.result === 'reject' || e.feasibility === 'not_feasible' ? 'red' : 'amber'} dot={false}>
                    {RESULTS.find((r) => r.value === e.result)?.label ?? e.feasibility}
                  </Badge>
                  {e.priority && <span className="text-xs text-slate-500">Ưu tiên: {PRIORITY.find((p) => p.value === e.priority)?.label}</span>}
                  <span className="text-xs text-slate-500">{userName(data, e.evaluated_by)} · {dateTime(e.created_at)}</span>
                </p>
                {e.scope_note && <p><b className="font-medium">Tiếp nhận:</b> {e.scope_note}</p>}
                {(() => { const out = (dossier.service_groups ?? []).filter((g) => !splitChoices(e.scope_note).includes(g)); return out.length > 0 && <p className="text-red-700"><b className="font-medium">Không đáp ứng:</b> {out.join('; ')}</p> })()}
                {e.conditions && <p><b className="font-medium">Điều kiện:</b> {e.conditions}</p>}
                {e.risk_note && <p><b className="font-medium">Rủi ro:</b> {e.risk_note}</p>}
                {e.customer_requests && <Alert tone="amber">Cần khách hàng xác nhận: {e.customer_requests}</Alert>}
                {e.notes && <p className="text-slate-600">{e.result === 'reject' ? 'Lý do: ' : ''}{e.notes}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

/** Bảng 2 cột: hạng mục khách hàng yêu cầu ↔ bên mình tiếp nhận được không; thêm hạng mục bên mình đề xuất ngoài yêu cầu.
 *  Giá trị lưu (scope_note) = danh sách hạng mục tiếp nhận, phân tách "; " như trước. */
function ScopeTable({ requested, value, onChange }: { requested: string[]; value: string; onChange: (value: string) => void }) {
  const accepted = splitChoices(value)
  const extra = accepted.filter((a) => !requested.includes(a))
  const rows = [...requested.map((name) => ({ name, extra: false })), ...extra.map((name) => ({ name, extra: true }))]
  const [draft, setDraft] = useState('')
  const toggle = (name: string, on: boolean) => onChange(joinChoices(on ? [...accepted, name] : accepted.filter((a) => a !== name)))
  const add = () => { const name = draft.trim(); if (name) toggle(name, true); setDraft('') }
  const okCount = requested.filter((r) => accepted.includes(r)).length
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-500 uppercase">
          <tr>
            <th className="px-3 py-2 text-left">Hạng mục khách hàng yêu cầu</th>
            <th className="w-44 px-3 py-2 text-center">Bên mình tiếp nhận{requested.length > 0 && <span className="ml-1 font-normal normal-case">({okCount}/{requested.length})</span>}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(({ name, extra: isExtra }) => {
            const on = accepted.includes(name)
            return (
              <tr key={name} className={on ? 'bg-emerald-50/40' : ''}>
                <td className="px-3 py-2">
                  <span className="text-slate-900">{name}</span>
                  {isExtra && <Badge tone="indigo" dot={false} className="ml-2">Bên mình đề xuất thêm</Badge>}
                </td>
                <td className="px-3 py-2">
                  <label className="flex cursor-pointer items-center justify-center gap-2">
                    <input type="checkbox" checked={on} onChange={(e) => toggle(name, e.target.checked)} className="size-4 rounded border-slate-300 accent-emerald-600" aria-label={`Tiếp nhận ${name}`} />
                    <span className={`inline-flex items-center gap-1 text-xs ${on ? 'text-emerald-700' : 'text-slate-500'}`}>
                      {on ? <><CheckCircle2 className="size-3.5" />Đáp ứng được</> : <><XCircle className="size-3.5" />Không đáp ứng</>}
                    </span>
                  </label>
                </td>
              </tr>
            )
          })}
          {!rows.length && <tr><td colSpan={2} className="px-3 py-3 text-slate-500">Hồ sơ chưa có hạng mục khách hàng yêu cầu – thêm hạng mục bên mình có thể đáp ứng bên dưới.</td></tr>}
        </tbody>
      </table>
      <div className="flex gap-2 border-t border-slate-100 bg-slate-50/60 p-2">
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} placeholder="Thêm hạng mục bên mình đề xuất ngoài yêu cầu (vd. Chụp ảnh, quay phim)" aria-label="Hạng mục đề xuất thêm" />
        <Button type="button" size="sm" variant="secondary" icon={<Plus className="size-4" />} disabled={!draft.trim()} onClick={add}>Thêm</Button>
      </div>
    </div>
  )
}

/** Một mục của hồ sơ: tiêu đề có số thứ tự + lưới 2 cột */
function Section({ index, title, children }: { index: number; title: string; children: ReactNode }) {
  return (
    <section className="border-t border-slate-100 first:border-t-0">
      <h3 className="flex items-center gap-2 px-5 pt-5 text-sm font-semibold text-slate-900">
        <span className="flex size-6 items-center justify-center rounded-full bg-brand-600 text-xs text-white">{index}</span>{title}
      </h3>
      <div className="grid gap-4 p-5 sm:grid-cols-2">{children}</div>
    </section>
  )
}

/** Thời gian kéo dài dự kiến: nhập số + chọn giờ / ngày, lưu thành số giờ */
function DurationField({ hours, onChange, disabled }: { hours?: number; onChange: (hours: number | undefined) => void; disabled?: boolean }) {
  const [unit, setUnit] = useState<'hour' | 'day'>(hours && hours >= 24 && hours % 24 === 0 ? 'day' : 'hour')
  const shown = hours ? (unit === 'day' ? hours / 24 : hours) : ''
  const set = (value: string, u = unit) => { const n = Number(value.replace(/\D/g, '')); onChange(n ? (u === 'day' ? n * 24 : n) : undefined) }
  return (
    <Field label="Thời gian dự kiến (kéo dài)">
      {(fid) => (
        <div className="flex gap-2">
          <Input id={fid} inputMode="numeric" value={shown} onChange={(e) => set(e.target.value)} placeholder={unit === 'day' ? 'Số ngày' : 'Số giờ'} disabled={disabled} />
          <div className="w-28"><Select value={unit} onChange={(e) => { const u = e.target.value as 'hour' | 'day'; setUnit(u); if (shown) set(String(shown), u) }} options={[{ value: 'hour', label: 'giờ' }, { value: 'day', label: 'ngày' }]} disabled={disabled} aria-label="Đơn vị thời gian" /></div>
        </div>
      )}
    </Field>
  )
}
