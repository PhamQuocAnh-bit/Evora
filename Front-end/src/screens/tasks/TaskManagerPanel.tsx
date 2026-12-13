import { useState } from 'react'
import { BellRing, CalendarClock, Check, RotateCcw, UserRoundCog } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Alert } from '../../components/ui/Card'
import { Field, Input, Select, Textarea } from '../../components/ui/Form'
import { eventApi } from '../../data/api/endpoints'
import type { ApiFileView, ApiTaskDetail, ApiTaskUpdate } from '../../data/api/tasks'
import { useApi } from '../../data/api/useApi'
import { userName } from '../../data/selectors'
import { useStore } from '../../data/store'
import { TaskFiles } from './TaskFiles'
import { canBeAssigned } from '../../constants/roles'

type Panel = null | 'revision' | 'remind' | 'due' | 'reassign'
interface Props {
  detail: ApiTaskDetail
  submitted: ApiTaskUpdate | null
  files: ApiFileView[]
  filesError: string | null
  onChanged: () => void
}

/** UC-12 (chế độ API): QLSK phụ trách / Quản lý – xác nhận, yêu cầu bổ sung, nhắc nhở, gia hạn, phân công lại */
export function TaskManagerPanel({ detail, submitted, files, filesError, onChanged }: Props) {
  const { data } = useStore()
  const api = useApi()
  const [panel, setPanel] = useState<Panel>(null)
  const [text, setText] = useState('')
  const [items, setItems] = useState('')
  const [due, setDue] = useState('')
  const [from, setFrom] = useState(detail.assignee_ids[0] ?? '')
  const [to, setTo] = useState('')

  const open = (p: Panel) => { setPanel(panel === p ? null : p); setText(''); setItems('') }
  const done = (ok: boolean) => { if (ok) { setPanel(null); onChanged() } }
  // Phân công lại: chỉ Nhân viên thực hiện (event_staff) đang hoạt động; máy chủ kiểm lại qua danh bạ Identity (fail-closed)
  const staff = data.users.filter((u) => canBeAssigned(u) && !detail.assignee_ids.includes(u.id))
  const pending = detail.status === 'pending_review'
  const workable = ['assigned', 'in_progress'].includes(detail.status)
  const evidence = files.filter((f) => f.document_type === 'evidence').length

  return (
    <div className="space-y-4">
      {pending && (
        <section className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/40 p-4">
          <p className="text-sm font-semibold text-slate-900">Kết quả nhân viên gửi xác nhận</p>
          <p className="whitespace-pre-line text-sm text-slate-700">{submitted?.result ?? 'Không đọc được kết quả.'}</p>
          <TaskFiles files={files} error={filesError} />
          {!filesError && !evidence && <Alert tone="red">Không còn tệp minh chứng – hãy yêu cầu nhân viên bổ sung.</Alert>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => open('revision')}>Yêu cầu bổ sung</Button>
            <Button variant="success" icon={<Check className="size-4" />} disabled={api.busy || !!filesError || !evidence} title={filesError ? 'Chưa tải được minh chứng – không xác nhận khi chưa đủ thông tin' : undefined}
              onClick={() => void api.run(() => eventApi.reviewTask(detail.id, { decision: 'approve' }), 'Đã xác nhận hoàn thành').then(done)}>Xác nhận hoàn thành</Button>
          </div>
          {panel === 'revision' && (
            <div className="grid gap-3">
              <Field label="Nội dung cần bổ sung / chỉnh sửa" required>{(id) => <Textarea id={id} rows={2} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
              <Field label="Các mục cần làm lại" hint="Mỗi dòng một mục (tùy chọn)">{(id) => <Textarea id={id} rows={2} value={items} onChange={(e) => setItems(e.target.value)} />}</Field>
              <div className="flex justify-end"><Button size="sm" disabled={api.busy || !text.trim()} onClick={() => void api.run(() => eventApi.reviewTask(detail.id, { decision: 'request_revision', note: text.trim(), items: items.split('\n').map((i) => i.trim()).filter(Boolean) }), 'Đã gửi yêu cầu bổ sung').then(done)}>Gửi yêu cầu</Button></div>
            </div>
          )}
        </section>
      )}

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
