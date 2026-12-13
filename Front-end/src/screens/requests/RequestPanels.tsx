import { useState } from 'react'
import { CalendarClock, Check, MessageSquarePlus } from 'lucide-react'
import { Badge, StatusBadge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Alert, Avatar, Card, CardHeader, DescriptionList, EmptyState } from '../../components/ui/Card'
import { Field, Input, Select, Textarea } from '../../components/ui/Form'
import { useToast } from '../../components/ui/Toast'
import { FEASIBILITY, REQUEST_STATUS } from '../../constants/status'
import { requestApi } from '../../data/api/endpoints'
import { useApi } from '../../data/api/useApi'
import { userName } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { EventRequest, Feasibility, RequestStatus } from '../../types/models'
import { cn, dateTime, money, relative, uid } from '../../utils/format'

const FLOW: { status: RequestStatus[]; label: string }[] = [
  { status: ['NEW'], label: 'Tiếp nhận' },
  { status: ['RECEIVED'], label: 'Liên hệ' },
  { status: ['CONSULTING', 'AWAITING_CUSTOMER_UPDATE'], label: 'Tạo hồ sơ' },
  // 06/12/2026: không còn bước đánh giá riêng (hồ sơ cũ "Chờ / đang đánh giá" tính vào bước Lập báo giá)
  { status: ['QUALIFIED', 'EVALUATING', 'EVALUATED', 'QUOTED'], label: 'Lập báo giá' },
  { status: ['AWAITING_APPROVAL'], label: 'Duyệt hồ sơ' },
  { status: ['APPROVED', 'EVENT_CREATED'], label: 'Tạo sự kiện' },
]

export function RequestStepper({ status }: { status: RequestStatus }) {
  const closed = status === 'REJECTED' || status === 'CANCELLED'
  const current = FLOW.findIndex((step) => step.status.includes(status))
  const finished = status === 'EVENT_CREATED'
  return (
    <>
    {/* Điện thoại, máy tính bảng: nêu bước hiện tại, không phải cuộn ngang để tìm */}
    <div className="px-5 py-4 xl:hidden">
      <div className="flex items-center justify-between gap-3 text-xs">
        {closed
          ? <StatusBadge map={REQUEST_STATUS} value={status} />
          : <span className="font-medium text-slate-900">{finished ? 'Đã hoàn tất các bước' : `Bước ${current + 1}/${FLOW.length}: ${FLOW[current]?.label ?? ''}`}</span>}
        {!closed && !finished && FLOW[current + 1] && <span className="truncate text-slate-500">Tiếp theo: {FLOW[current + 1]!.label}</span>}
      </div>
      <div className="mt-2.5 flex gap-1" aria-hidden="true">
        {FLOW.map((step, index) => <span key={step.label} className={cn('h-1.5 flex-1 rounded-full', closed ? 'bg-slate-200' : finished || index < current ? 'bg-brand-600' : index === current ? 'bg-brand-300' : 'bg-slate-200')} />)}
      </div>
    </div>
    <ol className="scrollbar-thin hidden items-center gap-2 overflow-x-auto px-5 py-4 xl:flex">
      {FLOW.map((step, index) => {
        const done = !closed && (index < current || status === 'EVENT_CREATED')
        const active = !closed && index === current && status !== 'EVENT_CREATED'
        return (
          <li key={step.label} className="flex min-w-fit flex-1 items-center gap-2">
            <span className={cn(
              'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition',
              done ? 'bg-brand-600 text-white' : active ? 'bg-white text-brand-700 ring-2 ring-brand-600' : 'bg-slate-100 text-slate-500',
            )}>
              {done ? <Check className="size-4" /> : index + 1}
            </span>
            <span className={cn('text-xs font-medium whitespace-nowrap', done || active ? 'text-slate-900' : 'text-slate-500')}>{step.label}</span>
            {index < FLOW.length - 1 && <span className={cn('h-0.5 min-w-6 flex-1 rounded-full', done ? 'bg-brand-600' : 'bg-slate-200')} />}
          </li>
        )
      })}
      {closed && <li className="shrink-0"><StatusBadge map={REQUEST_STATUS} value={status} /></li>}
    </ol>
    </>
  )
}

export function RequestInfo({ request }: { request: EventRequest }) {
  return (
    <Card>
      <CardHeader title="Thông tin yêu cầu" />
      <div className="p-5">
        <DescriptionList items={[
          { label: 'Loại sự kiện', value: request.event_type },
          { label: 'Thời gian dự kiến', value: dateTime(request.expected_start_time) },
          { label: 'Địa điểm', value: request.expected_location },
          { label: 'Số lượng khách', value: `${request.guest_count.toLocaleString('vi-VN')} khách` },
          { label: 'Ngân sách dự kiến', value: <b>{money(request.expected_budget)}</b> },
          { label: 'Ngân sách / khách', value: money(request.expected_budget / Math.max(1, request.guest_count)) },
        ]} />
        <div className="mt-5 rounded-lg bg-slate-50 p-4">
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">Yêu cầu đặc biệt</p>
          <p className="mt-1.5 text-sm whitespace-pre-line text-slate-700">{request.special_requirements || 'Không có'}</p>
        </div>
      </div>
    </Card>
  )
}

export function ConsultationPanel({ request, editable }: { request: EventRequest; editable: boolean }) {
  const { data, commit } = useStore()
  const user = useCurrentUser()
  const toast = useToast()
  const [form, setForm] = useState({ content: '', customer_feedback: '', next_action: '', next_follow_up_at: '' })
  const api = useApi()
  const logs = data.consultations.filter((item) => item.event_request_id === request.id).sort((a, b) => b.created_at.localeCompare(a.created_at))

  const save = () => {
    if (form.content.trim().length < 5) { toast.error('Nội dung tư vấn quá ngắn'); return }
    if (api.apiMode) {
      const payload = {
        content: form.content.trim(), customer_feedback: form.customer_feedback || undefined, next_action: form.next_action || undefined,
        next_follow_up_at: form.next_follow_up_at ? new Date(form.next_follow_up_at).toISOString() : undefined,
      }
      api.run(async () => {
        if (request.status === 'RECEIVED') await requestApi.transition(request.id, { status: 'consulting' })
        await requestApi.addConsultation(request.id, payload)
      }, 'Đã lưu nhật ký tư vấn').then((ok) => ok && setForm({ content: '', customer_feedback: '', next_action: '', next_follow_up_at: '' }))
      return
    }
    commit((draft) => {
      draft.consultations.push({ id: uid('cl'), event_request_id: request.id, staff_id: user.id, ...form, next_follow_up_at: form.next_follow_up_at ? new Date(form.next_follow_up_at).toISOString() : undefined, created_at: new Date().toISOString() })
      const target = draft.requests.find((item) => item.id === request.id)
      if (target && target.status === 'RECEIVED') { target.status = 'CONSULTING'; target.updated_at = new Date().toISOString() }
    }, { entity_type: 'EVENT_REQUEST', entity_id: request.id, action: 'Ghi nhận tư vấn', from_status: request.status, to_status: request.status === 'RECEIVED' ? 'CONSULTING' : request.status })
    setForm({ content: '', customer_feedback: '', next_action: '', next_follow_up_at: '' })
    toast.success('Đã lưu nhật ký tư vấn')
  }

  return (
    <div className="space-y-6">
      {editable && (
        <Card>
          <CardHeader title="Ghi nhận tư vấn mới" description="Nội dung trao đổi, phản hồi của khách và hành động tiếp theo" />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Nội dung tư vấn" required className="sm:col-span-2">
              {(id) => <Textarea id={id} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder="Đã trao đổi những gì với khách hàng?" />}
            </Field>
            <Field label="Phản hồi của khách hàng" className="sm:col-span-2">
              {(id) => <Textarea id={id} rows={2} value={form.customer_feedback} onChange={(e) => setForm({ ...form, customer_feedback: e.target.value })} />}
            </Field>
            <Field label="Hành động tiếp theo">
              {(id) => <Input id={id} value={form.next_action} onChange={(e) => setForm({ ...form, next_action: e.target.value })} placeholder="VD: Gửi profile năng lực" />}
            </Field>
            <Field label="Lịch hẹn liên hệ">
              {(id) => <Input id={id} type="datetime-local" value={form.next_follow_up_at} onChange={(e) => setForm({ ...form, next_follow_up_at: e.target.value })} />}
            </Field>
            <div className="flex justify-end sm:col-span-2">
              <Button icon={<MessageSquarePlus className="size-4" />} onClick={save}>Lưu nhật ký</Button>
            </div>
          </div>
        </Card>
      )}
      <Card>
        <CardHeader title="Lịch sử tư vấn" description={`${logs.length} lần trao đổi`} />
        {!logs.length ? <EmptyState title="Chưa có nhật ký tư vấn" description="Các lần trao đổi với khách hàng sẽ được lưu tại đây." /> : (
          <ul className="divide-y divide-slate-100">
            {logs.map((log) => (
              <li key={log.id} className="flex gap-3 px-5 py-4">
                <Avatar name={userName(data, log.staff_id)} size="sm" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="flex flex-wrap items-center gap-x-2"><b className="font-medium text-slate-900">{userName(data, log.staff_id)}</b><span className="text-xs text-slate-500">{relative(log.created_at)}</span></p>
                  <p className="mt-1 whitespace-pre-line text-slate-700">{log.content}</p>
                  {log.customer_feedback && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-900"><b className="font-medium">Khách phản hồi:</b> {log.customer_feedback}</p>}
                  {(log.next_action || log.next_follow_up_at) && (
                    <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <CalendarClock className="size-3.5" />
                      {log.next_action}{log.next_follow_up_at && <Badge tone="indigo" dot={false}>{dateTime(log.next_follow_up_at)}</Badge>}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

export function EvaluationPanel({ request, editable }: { request: EventRequest; editable: boolean }) {
  const { data, commit } = useStore()
  const user = useCurrentUser()
  const toast = useToast()
  const existing = data.evaluations.filter((item) => item.event_request_id === request.id).at(-1)
  const [form, setForm] = useState({ feasibility: 'FEASIBLE' as Feasibility, scope_note: '', resource_note: '', risk_note: '', estimated_cost: '', conclusion: '' })
  const api = useApi()

  const submit = () => {
    if (!form.scope_note.trim() || !form.conclusion.trim()) { toast.error('Thiếu thông tin', 'Nhập phạm vi dịch vụ và kết luận đánh giá.'); return }
    const next: RequestStatus = form.feasibility === 'FEASIBLE' ? 'EVALUATED' : form.feasibility === 'NEED_MORE_INFO' ? 'CONSULTING' : 'REJECTED'
    if (api.apiMode) {
      api.run(() => requestApi.addEvaluation(request.id, {
        feasibility: form.feasibility.toLowerCase(), scope_note: form.scope_note, resource_note: form.resource_note || undefined,
        risk_note: form.risk_note || undefined, estimated_cost: Number(form.estimated_cost.replace(/\D/g, '')) || undefined, conclusion: form.conclusion,
      }), 'Đã lưu kết quả đánh giá')
      return
    }
    commit((draft) => {
      draft.evaluations.push({ id: uid('ev'), event_request_id: request.id, evaluated_by: user.id, ...form, estimated_cost: Number(form.estimated_cost.replace(/\D/g, '')) || 0, created_at: new Date().toISOString() })
      const target = draft.requests.find((item) => item.id === request.id)
      if (target) { target.status = next; target.updated_at = new Date().toISOString() }
    }, { entity_type: 'EVENT_REQUEST', entity_id: request.id, action: 'Đánh giá yêu cầu', from_status: request.status, to_status: next })
    toast.success('Đã lưu kết quả đánh giá', next === 'EVALUATED' ? 'Yêu cầu sẵn sàng để lập báo giá.' : `Trạng thái: ${REQUEST_STATUS[next].label}`)
  }

  if (existing && !(editable && request.status === 'QUALIFIED')) {
    return (
      <Card>
        <CardHeader title="Kết quả đánh giá" description={`${userName(data, existing.evaluated_by)} · ${dateTime(existing.created_at)}`} action={<StatusBadge map={FEASIBILITY} value={existing.feasibility} />} />
        <div className="p-5">
          <DescriptionList items={[
            { label: 'Phạm vi dịch vụ', value: existing.scope_note },
            { label: 'Nguồn lực cần thiết', value: existing.resource_note },
            { label: 'Rủi ro', value: existing.risk_note },
            { label: 'Chi phí ước tính', value: money(existing.estimated_cost) },
          ]} />
          <div className="mt-5 rounded-lg bg-brand-50 p-4 text-sm text-brand-900"><b>Kết luận:</b> {existing.conclusion}</div>
        </div>
      </Card>
    )
  }

  if (!editable) return <Card><EmptyState title="Chưa có đánh giá" description="Quản lý sẽ đánh giá yêu cầu sau khi Sales/CSKH chuyển hồ sơ." /></Card>

  return (
    <Card>
      <CardHeader title="Đánh giá yêu cầu" description="Đánh giá khả năng đáp ứng, nguồn lực và rủi ro làm cơ sở lập báo giá (UC-04)" />
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <Field label="Mức độ khả thi" required>
          {(id) => <Select id={id} value={form.feasibility} onChange={(e) => setForm({ ...form, feasibility: e.target.value as Feasibility })} options={Object.entries(FEASIBILITY).map(([value, meta]) => ({ value, label: meta.label }))} />}
        </Field>
        <Field label="Chi phí ước tính (VNĐ)">
          {(id) => <Input id={id} inputMode="numeric" value={form.estimated_cost ? Number(form.estimated_cost.replace(/\D/g, '')).toLocaleString('vi-VN') : ''} onChange={(e) => setForm({ ...form, estimated_cost: e.target.value })} placeholder="0" />}
        </Field>
        <Field label="Phạm vi dịch vụ đáp ứng" required className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={2} value={form.scope_note} onChange={(e) => setForm({ ...form, scope_note: e.target.value })} />}
        </Field>
        <Field label="Nguồn lực cần thiết">
          {(id) => <Textarea id={id} rows={2} value={form.resource_note} onChange={(e) => setForm({ ...form, resource_note: e.target.value })} placeholder="Nhân sự, thiết bị, đối tác..." />}
        </Field>
        <Field label="Rủi ro cần lưu ý">
          {(id) => <Textarea id={id} rows={2} value={form.risk_note} onChange={(e) => setForm({ ...form, risk_note: e.target.value })} />}
        </Field>
        <Field label="Kết luận" required className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={2} value={form.conclusion} onChange={(e) => setForm({ ...form, conclusion: e.target.value })} />}
        </Field>
        <div className="sm:col-span-2">
          <Alert tone={form.feasibility === 'FEASIBLE' ? 'green' : form.feasibility === 'NEED_MORE_INFO' ? 'amber' : 'red'}>
            {form.feasibility === 'FEASIBLE' && 'Yêu cầu sẽ chuyển sang trạng thái "Chờ lập báo giá".'}
            {form.feasibility === 'NEED_MORE_INFO' && 'Yêu cầu sẽ được trả về Sales/CSKH để bổ sung thông tin.'}
            {form.feasibility === 'NOT_FEASIBLE' && 'Yêu cầu sẽ bị từ chối và đóng hồ sơ.'}
          </Alert>
        </div>
        <div className="flex justify-end sm:col-span-2"><Button onClick={submit}>Lưu đánh giá</Button></div>
      </div>
    </Card>
  )
}
