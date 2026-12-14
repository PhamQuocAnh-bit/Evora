import { useState } from 'react'
import { BellRing, CalendarClock, UserRoundCog } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Field, Input, Select, Textarea } from '../../components/ui/Form'
import { eventApi } from '../../data/api/endpoints'
import type { ApiTaskDetail } from '../../data/api/tasks'
import { useApi } from '../../data/api/useApi'
import { userName } from '../../data/selectors'
import { useStore } from '../../data/store'
import { canBeAssigned } from '../../constants/roles'

type Panel = null | 'remind' | 'due' | 'reassign'
interface Props {
  detail: ApiTaskDetail
  onChanged: () => void
}

/** UC-12 (chế độ API): QLSK phụ trách / Quản lý – nhắc nhở, gia hạn, phân công lại */
export function TaskManagerPanel({ detail, onChanged }: Props) {
  const { data } = useStore()
  const api = useApi()
  const [panel, setPanel] = useState<Panel>(null)
  const [text, setText] = useState('')
  const [due, setDue] = useState('')
  const [from, setFrom] = useState(detail.assignee_ids[0] ?? '')
  const [to, setTo] = useState('')

  const open = (p: Panel) => { setPanel(panel === p ? null : p); setText('') }
  const done = (ok: boolean) => { if (ok) { setPanel(null); onChanged() } }
  // Phân công lại: chỉ Nhân viên thực hiện (event_staff) đang hoạt động; máy chủ kiểm lại qua danh bạ Identity (fail-closed)
  const staff = data.users.filter((u) => canBeAssigned(u) && !detail.assignee_ids.includes(u.id))
  const workable = ['assigned', 'in_progress'].includes(detail.status)

  return (
    <div className="space-y-4">
      {workable && (
        <section className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" icon={<BellRing className="size-3.5" />} onClick={() => open('remind')}>Nhắc nhở</Button>
            <Button size="sm" variant="secondary" icon={<CalendarClock className="size-3.5" />} onClick={() => open('due')}>Gia hạn</Button>
            <Button size="sm" variant="secondary" icon={<UserRoundCog className="size-3.5" />} onClick={() => open('reassign')}>Phân công lại</Button>
          </div>
          {panel === 'remind' && (
            <div className="grid gap-3 rounded-lg border border-slate-200 p-4">
              <Field label="Nội dung nhắc nhở" hint="Để trống: “Vui lòng cập nhật tiến độ công việc”">{(id) => <Textarea id={id} rows={2} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
              <div className="flex justify-end"><Button size="sm" disabled={api.busy} onClick={() => void api.run(() => eventApi.remindTask(detail.id, text.trim() || undefined), 'Đã gửi nhắc nhở').then(done)}>Gửi nhắc nhở</Button></div>
            </div>
          )}
          {panel === 'due' && (
            <div className="grid gap-3 rounded-lg border border-slate-200 p-4 sm:grid-cols-2">
              <Field label="Thời hạn mới" required>{(id) => <Input id={id} type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
              <Field label="Lý do" required className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
              <div className="flex justify-end sm:col-span-2"><Button size="sm" disabled={api.busy || !due || !text.trim()} onClick={() => void api.run(() => eventApi.changeTaskDue(detail.id, { due_date: new Date(due).toISOString(), reason: text.trim() }), 'Đã điều chỉnh thời hạn').then(done)}>Lưu thời hạn</Button></div>
            </div>
          )}
          {panel === 'reassign' && (
            <div className="grid gap-3 rounded-lg border border-slate-200 p-4 sm:grid-cols-2">
              <Field label="Người đang thực hiện" required>{(id) => <Select id={id} value={from} onChange={(e) => setFrom(e.target.value)} options={detail.assignee_ids.map((u) => ({ value: u, label: userName(data, u) }))} />}</Field>
              <Field label="Giao cho" required>{(id) => <Select id={id} value={to} onChange={(e) => setTo(e.target.value)} placeholder="Chọn nhân viên thực hiện" options={staff.map((u) => ({ value: u.id, label: u.full_name }))} />}</Field>
              <Field label="Lý do" required className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
              <div className="flex justify-end sm:col-span-2"><Button size="sm" disabled={api.busy || !from || !to || !text.trim()} onClick={() => void api.run(() => eventApi.reassignTask(detail.id, { from_user_id: from, to_user_id: to, reason: text.trim() }), 'Đã phân công lại').then(done)}>Phân công lại</Button></div>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
