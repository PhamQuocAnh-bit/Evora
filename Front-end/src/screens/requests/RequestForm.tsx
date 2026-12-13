import { useState, type FormEvent } from 'react'
import { CalendarDays, MapPin, Send, Users, Wallet } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { ChipMulti, SelectOther, SPECIAL_REQUIREMENTS } from '../../components/ui/Choice'
import { Field, Input, Select } from '../../components/ui/Form'
import { ConfirmDialog } from '../../components/ui/Overlay'
import { EVENT_TYPES, REQUEST_SOURCE } from '../../constants/status'
import { requestApi } from '../../data/api/endpoints'
import { nextCode } from '../../data/selectors'
import { useStore } from '../../data/store'
import type { EventRequest, RequestSource } from '../../types/models'
import { uid } from '../../utils/format'

export interface RequestFormValues {
  requester_name: string
  requester_email: string
  requester_phone: string
  event_type: string
  expected_start_time: string
  expected_location: string
  guest_count: string
  expected_budget: string
  special_requirements: string
  source: RequestSource
}

type Errors = Partial<Record<keyof RequestFormValues, string>>

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const PHONE = /^(0|\+84)(3|5|7|8|9)\d{8}$/

// Kiểm tra dữ liệu đầu vào theo NFR-11
export function validateRequest(values: RequestFormValues): Errors {
  const errors: Errors = {}
  if (values.requester_name.trim().length < 2) errors.requester_name = 'Vui lòng nhập họ tên người liên hệ.'
  if (!EMAIL.test(values.requester_email.trim())) errors.requester_email = 'Email không đúng định dạng.'
  if (!PHONE.test(values.requester_phone.replace(/\s/g, ''))) errors.requester_phone = 'Số điện thoại di động Việt Nam gồm 10 số (vd. 0912345678).'
  if (!values.event_type) errors.event_type = 'Chọn loại sự kiện.'
  if (!values.expected_start_time) errors.expected_start_time = 'Chọn ngày dự kiến tổ chức.'
  else if (new Date(values.expected_start_time).getTime() < Date.now()) errors.expected_start_time = 'Ngày tổ chức phải sau hôm nay.'
  if (values.expected_location.trim().length < 3) errors.expected_location = 'Nhập địa điểm hoặc khu vực dự kiến.'
  const guests = Number(values.guest_count)
  if (!Number.isInteger(guests) || guests < 10 || guests > 100000) errors.guest_count = 'Số khách từ 10 đến 100.000.'
  const budget = Number(values.expected_budget.replace(/\D/g, ''))
  if (!budget || budget < 10_000_000) errors.expected_budget = 'Ngân sách tối thiểu 10.000.000 ₫.'
  return errors
}

export function emptyRequest(prefill?: Partial<RequestFormValues>): RequestFormValues {
  return {
    requester_name: '', requester_email: '', requester_phone: '', event_type: '', expected_start_time: '',
    expected_location: '', guest_count: '', expected_budget: '', special_requirements: '', source: 'WEBSITE', ...prefill,
  }
}

/** Tạo bản ghi yêu cầu mới và trả về để điều hướng */
export function useCreateRequest() {
  const { data, commit, user, apiMode, reload } = useStore()
  return async (values: RequestFormValues, customerId?: string): Promise<EventRequest> => {
    const now = new Date().toISOString()
    if (apiMode) {
      const created = await requestApi.create({
        // Khách tự gửi: máy chủ lấy người gửi từ phiên đăng nhập
        customer_id: user && user.role !== 'CUSTOMER' ? customerId : undefined,
        requester_name: values.requester_name.trim(),
        requester_email: values.requester_email.trim(),
        requester_phone: values.requester_phone.replace(/\s/g, ''),
        event_type: values.event_type,
        expected_start_time: new Date(`${values.expected_start_time}T09:00:00`).toISOString(),
        expected_location: values.expected_location.trim(),
        guest_count: Number(values.guest_count),
        expected_budget: Number(values.expected_budget.replace(/\D/g, '')),
        special_requirements: values.special_requirements.trim() || undefined,
        source: user ? values.source.toLowerCase() : undefined,
      })
      if (user) await reload()
      return {
        id: created.id, code: `YC-${created.id.replace(/-/g, '').slice(0, 6).toUpperCase()}`, requester_name: created.requester_name,
        requester_email: created.requester_email, requester_phone: created.requester_phone, event_type: created.event_type,
        expected_start_time: created.expected_start_time ?? now, expected_location: created.expected_location ?? '', guest_count: created.guest_count ?? 0,
        expected_budget: created.expected_budget ?? 0, source: values.source, status: 'NEW', created_at: created.created_at, updated_at: created.updated_at,
      }
    }
    const record: EventRequest = {
      id: uid('r'),
      code: nextCode('YC', data.requests.map((item) => item.code)),
      customer_id: customerId,
      received_by: user?.role === 'CSKH' ? user.id : undefined,
      requester_name: values.requester_name.trim(),
      requester_email: values.requester_email.trim(),
      requester_phone: values.requester_phone.replace(/\s/g, ''),
      event_type: values.event_type,
      expected_start_time: new Date(`${values.expected_start_time}T09:00:00`).toISOString(),
      expected_location: values.expected_location.trim(),
      guest_count: Number(values.guest_count),
      expected_budget: Number(values.expected_budget.replace(/\D/g, '')),
      special_requirements: values.special_requirements.trim(),
      source: values.source,
      status: user?.role === 'CSKH' ? 'RECEIVED' : 'NEW',
      priority: 'MEDIUM',
      created_at: now,
      updated_at: now,
    }
    commit((draft) => {
      draft.requests.unshift(record)
      draft.notifications.unshift({ id: uid('n'), user_role: 'CSKH', title: 'Yêu cầu mới', body: `${record.requester_name} gửi yêu cầu "${record.event_type}".`, link: `/app/requests/${record.id}`, read: false, created_at: now })
    }, { entity_type: 'EVENT_REQUEST', entity_id: record.id, action: 'Tạo yêu cầu tổ chức sự kiện', to_status: record.status })
    return record
  }
}

interface RequestFormProps {
  initial: RequestFormValues
  onSubmit: (values: RequestFormValues) => void | Promise<void>
  submitLabel?: string
  showSource?: boolean
  lockContact?: boolean
  onCancel?: () => void
}

export function RequestForm({ initial, onSubmit, submitLabel = 'Gửi yêu cầu', showSource, lockContact, onCancel }: RequestFormProps) {
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<Errors>({})
  const [touched, setTouched] = useState(false)
  const [loading, setLoading] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const dirty = (Object.keys(initial) as (keyof RequestFormValues)[]).some((key) => values[key] !== initial[key])

  const set = (key: keyof RequestFormValues) => (event: { target: { value: string } }) => {
    const next = { ...values, [key]: event.target.value }
    setValues(next)
    if (touched) setErrors(validateRequest(next))
  }

  const budgetDisplay = values.expected_budget ? Number(values.expected_budget.replace(/\D/g, '')).toLocaleString('vi-VN') : ''

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    setTouched(true)
    const result = validateRequest(values)
    setErrors(result)
    if (Object.keys(result).length) {
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      return
    }
    setLoading(true)
    Promise.resolve(onSubmit(values)).finally(() => setLoading(false))
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-8">
      <fieldset className="space-y-4">
        <legend className="text-sm font-semibold text-slate-900">Thông tin liên hệ</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Họ và tên" required error={errors.requester_name} className="sm:col-span-2">
            {(id) => <Input id={id} value={values.requester_name} onChange={set('requester_name')} invalid={!!errors.requester_name} aria-invalid={!!errors.requester_name} disabled={lockContact} placeholder="Nguyễn Văn A" autoComplete="name" />}
          </Field>
          <Field label="Email" required error={errors.requester_email}>
            {(id) => <Input id={id} type="email" value={values.requester_email} onChange={set('requester_email')} invalid={!!errors.requester_email} aria-invalid={!!errors.requester_email} disabled={lockContact} placeholder="ban@congty.vn" autoComplete="email" />}
          </Field>
          <Field label="Số điện thoại" required error={errors.requester_phone}>
            {(id) => <Input id={id} type="tel" value={values.requester_phone} onChange={set('requester_phone')} invalid={!!errors.requester_phone} aria-invalid={!!errors.requester_phone} placeholder="0912 345 678" autoComplete="tel" />}
          </Field>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="text-sm font-semibold text-slate-900">Thông tin sự kiện</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Loại sự kiện" required error={errors.event_type}>
            {(id) => <SelectOther id={id} value={values.event_type} onChange={(value) => set('event_type')({ target: { value } })} placeholder="Chọn loại sự kiện" options={EVENT_TYPES} otherPlaceholder="Nhập loại sự kiện" />}
          </Field>
          <Field label="Ngày dự kiến" required error={errors.expected_start_time}>
            {(id) => <Input id={id} type="date" value={values.expected_start_time} onChange={set('expected_start_time')} invalid={!!errors.expected_start_time} aria-invalid={!!errors.expected_start_time} leading={<CalendarDays className="size-4" />} />}
          </Field>
          <Field label="Địa điểm dự kiến" required error={errors.expected_location} className="sm:col-span-2">
            {(id) => <Input id={id} value={values.expected_location} onChange={set('expected_location')} invalid={!!errors.expected_location} aria-invalid={!!errors.expected_location} placeholder="Tên địa điểm hoặc tỉnh/thành phố" leading={<MapPin className="size-4" />} />}
          </Field>
          <Field label="Số lượng khách" required error={errors.guest_count}>
            {(id) => <Input id={id} type="number" inputMode="numeric" value={values.guest_count} onChange={set('guest_count')} invalid={!!errors.guest_count} aria-invalid={!!errors.guest_count} placeholder="200" leading={<Users className="size-4" />} />}
          </Field>
          <Field label="Ngân sách dự kiến (VNĐ)" required error={errors.expected_budget}>
            {(id) => <Input id={id} inputMode="numeric" value={budgetDisplay} onChange={set('expected_budget')} invalid={!!errors.expected_budget} aria-invalid={!!errors.expected_budget} placeholder="300.000.000" leading={<Wallet className="size-4" />} />}
          </Field>
          {showSource && (
            <Field label="Nguồn tiếp nhận">
              {(id) => <Select id={id} value={values.source} onChange={set('source')} options={Object.entries(REQUEST_SOURCE).map(([value, label]) => ({ value, label }))} />}
            </Field>
          )}
          {showSource && values.source === 'DIRECT' && (
            <p className="self-end rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-800">Khách gặp trực tiếp: lưu xong hệ thống ghi nhận đã liên hệ và mở ngay <b>Hồ sơ sự kiện</b> để lập hồ sơ cùng khách.</p>
          )}
          <div className="sm:col-span-2">
            <p className="mb-2 text-sm font-medium text-slate-700">Yêu cầu đặc biệt <span className="font-normal text-slate-500">(chọn các mục cần, bấm “Khác” để thêm)</span></p>
            <ChipMulti value={values.special_requirements} onChange={(value) => set('special_requirements')({ target: { value } })} options={SPECIAL_REQUIREMENTS} />
          </div>
        </div>
      </fieldset>

      <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-6 sm:flex-row sm:justify-end">
        {onCancel && <Button variant="secondary" onClick={() => (dirty ? setLeaving(true) : onCancel())}>Hủy</Button>}
        <Button type="submit" size="lg" loading={loading} icon={<Send className="size-4" />}>{submitLabel}</Button>
      </div>
      <ConfirmDialog open={leaving} onClose={() => setLeaving(false)} onConfirm={() => onCancel?.()} tone="danger" title="Thoát biểu mẫu?" message="Dữ liệu đã nhập sẽ không được lưu. Bạn có chắc muốn thoát?" confirmLabel="Đồng ý" />
    </form>
  )
}
