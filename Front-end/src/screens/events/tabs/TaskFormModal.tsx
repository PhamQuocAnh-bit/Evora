import { useState } from 'react'
import { Button } from '../../../components/ui/Button'
import { Avatar } from '../../../components/ui/Card'
import { Field, Input, Select, Textarea } from '../../../components/ui/Form'
import { Modal } from '../../../components/ui/Overlay'
import { useToast } from '../../../components/ui/Toast'
import { PRIORITY, TASK_PHASE } from '../../../constants/status'
import { eventApi } from '../../../data/api/endpoints'
import { useApi } from '../../../data/api/useApi'
import { describeBusy, probeKey, useScheduleConflicts } from '../../../data/api/schedule'
import { useStore } from '../../../data/store'
import type { EventRecord, EventTask, Priority, TaskPhase } from '../../../types/models'
import { cn, dateTime, toInputDate, uid } from '../../../utils/format'
import { canBeAssigned } from '../../../constants/roles'

/** Thêm / sửa công việc trong kế hoạch (UC-08) và phân công nhân viên (UC-10) */
export function TaskFormModal({ event, task, open, onClose, assignOnly }: { event: EventRecord; task?: EventTask; open: boolean; onClose: () => void; assignOnly?: boolean }) {
  const { data, commit } = useStore()
  const toast = useToast()
  const staff = data.users.filter(canBeAssigned)
  const api = useApi()
  const load = (id: string) => data.tasks.filter((t) => t.assignee_ids.includes(id) && t.status !== 'DONE').length

  const [values, setValues] = useState({
    title: task?.title ?? '', description: task?.description ?? '', phase: task?.phase ?? 'BEFORE_EVENT' as TaskPhase, priority: task?.priority ?? 'MEDIUM' as Priority,
    start_date: toInputDate(task?.start_date ?? new Date().toISOString()), due_date: toInputDate(task?.due_date ?? event.start_time), assignee_ids: task?.assignee_ids ?? [] as string[],
  })

  // Chế độ API: chưa có API gỡ người – người đã giao bị khóa, đổi người qua "Phân công lại" trong chi tiết công việc (UC-12)
  const lockedIds = api.apiMode ? task?.assignee_ids ?? [] : []
  const toggle = (id: string) => !lockedIds.includes(id) && setValues((v) => ({ ...v, assignee_ids: v.assignee_ids.includes(id) ? v.assignee_ids.filter((x) => x !== id) : [...v.assignee_ids, id] }))

  // EV-S11: người được chọn đang có việc ở sự kiện khác trùng khoảng [bắt đầu, hạn] – chỉ cảnh báo
  const taskKey = task?.id ?? 'new'
  const span = { start: values.start_date ? new Date(values.start_date).toISOString() : undefined, end: values.due_date ? new Date(`${values.due_date}T17:00:00`).toISOString() : undefined }
  const { conflicts, failed } = useScheduleConflicts(event.id, values.due_date ? values.assignee_ids.map((user) => ({ key: probeKey(taskKey, user), user_id: user, ...span })) : [])

  const save = () => {
    if (values.title.trim().length < 3) { toast.error('Nhập tên công việc'); return }
    if (!values.due_date || values.due_date < values.start_date) { toast.error('Thời hạn không hợp lệ', 'Hạn hoàn thành phải sau ngày bắt đầu.'); return }
    const now = new Date().toISOString()
    const payload = {
      ...values, title: values.title.trim(), start_date: new Date(values.start_date).toISOString(), due_date: new Date(`${values.due_date}T17:00:00`).toISOString(),
    }
    if (api.apiMode) {
      const added = payload.assignee_ids.filter((a) => !task?.assignee_ids.includes(a))
      if (task && !added.length) { toast.error('Chưa chọn thêm nhân viên', 'Chọn ít nhất một nhân viên mới để giao việc.'); return }
      api.run(async () => {
        const taskId = task?.id ?? (await eventApi.createTask(event.id, {
          title: payload.title, description: payload.description || undefined, phase: payload.phase.toLowerCase(),
          priority: payload.priority.toLowerCase(), due_date: payload.due_date, is_customer_visible: false, // bật ở "Kết quả đưa cho khách" trong công việc
        })).id
        for (const userId of added) await eventApi.assignTask(taskId, userId)
      }, task ? 'Đã phân công công việc' : 'Đã thêm công việc').then((ok) => ok && onClose())
      return
    }
    const id = task?.id ?? uid('t')
    commit((draft) => {
      const target = draft.tasks.find((item) => item.id === id)
      const status = payload.assignee_ids.length ? (target && target.status !== 'TODO' ? target.status : 'ASSIGNED') : 'TODO'
      if (target) Object.assign(target, payload, { status, updated_at: now })
      else draft.tasks.push({ id, event_id: event.id, ...payload, progress: 0, status, flagged: false, evidences: [], comments: [], updated_at: now })
      const ev = draft.events.find((item) => item.id === event.id)
      if (ev) {
        ev.member_ids = [...new Set([...ev.member_ids, ...payload.assignee_ids])]
        if (ev.status === 'WAITING_PLAN') ev.status = 'PLANNING'
      }
      if (payload.assignee_ids.some((a) => !task?.assignee_ids.includes(a))) {
        draft.notifications.unshift({ id: uid('n'), user_role: 'STAFF', title: 'Bạn được giao việc mới', body: payload.title, link: '/app/my-tasks', read: false, created_at: now })
      }
    }, { entity_type: 'TASK', entity_id: id, action: task ? (assignOnly ? 'Phân công công việc' : 'Cập nhật công việc') : 'Thêm công việc vào kế hoạch' })
    toast.success(task ? 'Đã cập nhật công việc' : 'Đã thêm công việc')
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={assignOnly ? 'Phân công công việc' : task ? 'Sửa công việc' : 'Thêm công việc'}
      description={assignOnly ? task?.title : `${event.event_code} · ${event.name}`}
      footer={<><Button variant="secondary" onClick={onClose}>Hủy</Button><Button onClick={save}>Lưu</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!assignOnly && (
          <>
            <Field label="Tên công việc" required className="sm:col-span-2">{(id) => <Input id={id} value={values.title} onChange={(e) => setValues({ ...values, title: e.target.value })} autoFocus />}</Field>
            <Field label="Giai đoạn">{(id) => <Select id={id} value={values.phase} onChange={(e) => setValues({ ...values, phase: e.target.value as TaskPhase })} options={Object.entries(TASK_PHASE).map(([value, label]) => ({ value, label }))} />}</Field>
            <Field label="Mức ưu tiên">{(id) => <Select id={id} value={values.priority} onChange={(e) => setValues({ ...values, priority: e.target.value as Priority })} options={Object.entries(PRIORITY).map(([value, m]) => ({ value, label: m.label }))} />}</Field>
            <Field label="Ngày bắt đầu">{(id) => <Input id={id} type="date" value={values.start_date} onChange={(e) => setValues({ ...values, start_date: e.target.value })} />}</Field>
            <Field label="Hạn hoàn thành" required>{(id) => <Input id={id} type="date" value={values.due_date} onChange={(e) => setValues({ ...values, due_date: e.target.value })} />}</Field>
            <Field label="Mô tả / ghi chú thực hiện" className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={values.description} onChange={(e) => setValues({ ...values, description: e.target.value })} />}</Field>
          </>
        )}
        <div className="sm:col-span-2">
          <p className="mb-2 text-sm font-medium text-slate-700">Nhân viên thực hiện <span className="font-normal text-slate-500">({values.assignee_ids.length} đã chọn)</span></p>
          {failed && <p className="mb-2 text-xs text-slate-600">Chưa kiểm được trùng lịch nhân sự (máy chủ không trả lời). Vẫn lưu được.</p>}
          {lockedIds.length > 0 && <p className="mb-2 text-xs text-slate-500">Người đã được giao không bỏ chọn ở đây – muốn đổi người, mở chi tiết công việc và dùng "Phân công lại".</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            {staff.map((person) => {
              const selected = values.assignee_ids.includes(person.id)
              return (
                <button key={person.id} type="button" disabled={lockedIds.includes(person.id)} onClick={() => toggle(person.id)} className={cn('flex items-center gap-3 rounded-lg border p-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-70', selected ?'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-slate-300')}>
                  <Avatar name={person.full_name} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{person.full_name}</span>
                    <span className="block truncate text-xs text-slate-500">{person.title && `${person.title} · `}{load(person.id)} việc đang làm ở sự kiện này</span>
                    {selected && (() => {
                      const clash = conflicts.get(probeKey(taskKey, person.id))
                      return clash && <span className="block text-xs text-amber-800" title={clash.conflicts.map((t) => describeBusy(t, dateTime)).join('\n')}>Trùng lịch: {clash.total} việc ở sự kiện khác ({clash.conflicts[0].event_name})</span>
                    })()}
                  </span>
                  <span className={cn('size-4 rounded border', selected ? 'border-brand-600 bg-brand-600' : 'border-slate-300')} />
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </Modal>
  )
}
