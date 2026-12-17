import { useState } from 'react'
import { Check, FileImage, FileSpreadsheet, FileText, Flag, Lock, Paperclip, Receipt, RotateCcw, Send, Upload } from 'lucide-react'
import { Badge, StatusBadge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Alert, Avatar } from '../../components/ui/Card'
import { Field, Input, Select, Textarea } from '../../components/ui/Form'
import { Drawer } from '../../components/ui/Overlay'
import { useToast } from '../../components/ui/Toast'
import { COST_CATEGORIES, PRIORITY, SEVERITY, TASK_STATUS } from '../../constants/status'
import { eventApi } from '../../data/api/endpoints'
import { useApi } from '../../data/api/useApi'
import { userName } from '../../data/selectors'
import { TaskCostPanel, TaskNotesPanel } from './TaskNotes'
import { can, PERM } from '../../app/permissions'
import { useCurrentUser, useStore } from '../../data/store'
import { ApiTaskWork } from './ApiTaskWork'
import { TaskEstimatePanel } from './TaskEstimatePanel'
import { CustomerTaskOutput } from './TaskOutputPanel'
import { DueTag } from '../../components/ui/DueTag'
import { TaskComments } from './TaskComments'
import { TaskLayout, TaskProps, type TaskProp } from './TaskLayout'
import type { EventTask, IssueSeverity, TaskEvidence, TaskStatus } from '../../types/models'
import { date, money, relative, uid } from '../../utils/format'

type Panel = null | 'cost' | 'issue'
const FILE_ICON = { IMAGE: <FileImage className="size-4 text-sky-500" />, PDF: <FileText className="size-4 text-red-500" />, EXCEL: <FileSpreadsheet className="size-4 text-emerald-600" /> }

/** Chi tiết công việc: nhân viên cập nhật (UC-11), QLSK xác nhận (UC-12), khách hàng góp ý (FR-25) */
export function TaskDrawer({ taskId, onClose }: { taskId: string | null; onClose: () => void }) {
  const { data, commit } = useStore()
  const user = useCurrentUser()
  const toast = useToast()
  const api = useApi()
  const task = data.tasks.find((item) => item.id === taskId)
  const [progress, setProgress] = useState<number | null>(null)
  const [comment, setComment] = useState('')
  const [panel, setPanel] = useState<Panel>(null)
  const [cost, setCost] = useState({ category: COST_CATEGORIES[0], description: '', amount: '', receipt: '' })
  const [issue, setIssue] = useState({ title: '', description: '', severity: 'MEDIUM' as IssueSeverity })
  const [progressNote, setProgressNote] = useState('')

  if (!task) return <Drawer open={false} onClose={onClose} title="" />

  const event = data.events.find((item) => item.id === task.event_id)!
  const isAssignee = user.role === 'STAFF' && task.assignee_ids.includes(user.id)
  const isOwner = user.role === 'EVENT_MANAGER' && event.event_manager_id === user.id
  const isCustomer = user.role === 'CUSTOMER'
  const teammateTask = api.apiMode && !isCustomer && event.event_manager_id !== user.id && !task.assignee_ids.includes(user.id) && !can(user, PERM.EVENT_SUPERVISE)
  const locked = task.status === 'DONE'
  const canWork = isAssignee && !locked && task.status !== 'REVIEW' && ['ASSIGNED', 'IN_PROGRESS'].includes(event.status)
  const value = progress ?? task.progress
  // Chế độ API: tiến độ chỉ cập nhật được khi công việc đang thực hiện (đã bấm "Bắt đầu thực hiện")
  const canUpdateProgress = canWork && (!api.apiMode || task.status === 'IN_PROGRESS')

  const mutate = (fn: (t: EventTask) => void, action: string, to?: TaskStatus, note?: string) => {
    commit((draft) => {
      const target = draft.tasks.find((item) => item.id === task.id)
      if (target) { fn(target); target.updated_at = new Date().toISOString() }
    }, { entity_type: 'TASK', entity_id: task.id, action, from_status: task.status, to_status: to, note })
  }

  const saveProgress = () => {
    if (api.apiMode) {
      if (!progressNote.trim()) { toast.error('Nhập nội dung đã thực hiện'); return }
      api.run(() => eventApi.updateTaskProgress(task.id, { progress_percent: Math.min(value, 99), note: progressNote.trim() }), 'Đã cập nhật tiến độ').then((ok) => { if (ok) { setProgress(null); setProgressNote('') } })
      return
    }
    const status: TaskStatus = value === 0 ? 'ASSIGNED' : 'IN_PROGRESS'
    mutate((t) => { t.progress = Math.min(value, 99); t.status = t.status === 'ISSUE' ? 'ISSUE' : status }, `Cập nhật tiến độ ${value}%`, status)
    setProgress(null)
    toast.success('Đã cập nhật tiến độ')
  }

  const uploadEvidence = (files: FileList | null) => {
    if (!files?.length) return
    const added: TaskEvidence[] = [...files].map((file) => ({
      id: uid('f'), file_name: file.name, size: `${(file.size / 1024 / 1024).toFixed(1)} MB`, uploaded_by: user.id, created_at: new Date().toISOString(),
      file_type: file.type.startsWith('image') ? 'IMAGE' : /sheet|excel|csv/.test(file.type) ? 'EXCEL' : 'PDF',
    }))
    mutate((t) => { t.evidences.push(...added) }, 'Tải lên minh chứng')
    toast.success(`Đã tải lên ${added.length} minh chứng`)
  }

  const submitDone = () => {
    // T-304: chế độ API cần minh chứng tải lên File Service – màn hình gửi xác nhận làm ở T-306 (nút đang khóa)
    if (api.apiMode) return
    if (!task.evidences.length) { toast.error('Cần minh chứng hoàn thành', 'Tải lên ảnh, PDF hoặc Excel trước khi gửi xác nhận.'); return }
    mutate((t) => { t.progress = 100; t.status = 'REVIEW' }, 'Gửi minh chứng chờ xác nhận hoàn thành', 'REVIEW')
    commit((draft) => { draft.notifications.unshift({ id: uid('n'), user_role: 'EVENT_MANAGER', title: 'Chờ xác nhận hoàn thành', body: task.title, link: `/app/events/${event.id}?tab=tasks`, read: false, created_at: new Date().toISOString() }) })
    toast.success('Đã gửi xác nhận', 'Quản lý sự kiện sẽ kiểm tra minh chứng.')
  }

  const review = (approve: boolean) => {
    mutate((t) => { t.status = approve ? 'DONE' : 'IN_PROGRESS'; t.progress = approve ? 100 : 80 }, approve ? 'Xác nhận hoàn thành công việc' : 'Yêu cầu bổ sung minh chứng', approve ? 'DONE' : 'IN_PROGRESS')
    toast.success(approve ? 'Đã xác nhận hoàn thành' : 'Đã trả lại để bổ sung')
  }

  const addComment = () => {
    if (!comment.trim()) return
    mutate((t) => { t.comments.push({ id: uid('cm'), author_id: user.id, content: comment.trim(), created_at: new Date().toISOString() }) }, 'Bình luận công việc')
    setComment('')
  }

  const saveCost = () => {
    const amount = Number(cost.amount.replace(/\D/g, ''))
    if (!cost.description.trim() || !amount) { toast.error('Nhập nội dung và số tiền'); return }
    commit((draft) => {
      draft.costs.push({ id: uid('co'), event_id: event.id, task_id: task.id, category: cost.category, description: cost.description, cost_type: 'ACTUAL', amount, receipt: cost.receipt || undefined, recorded_by: user.id, created_at: new Date().toISOString() })
    }, { entity_type: 'TASK', entity_id: task.id, action: `Ghi nhận chi phí ${money(amount)}` })
    setCost({ category: COST_CATEGORIES[0], description: '', amount: '', receipt: '' })
    setPanel(null)
    toast.success('Đã ghi nhận chi phí thực tế')
  }

  const reportIssue = () => {
    if (!issue.title.trim()) { toast.error('Nhập tiêu đề vấn đề'); return }
    if (api.apiMode) {
      api.run(() => eventApi.reportTaskIssue(task.id, { content: issue.title.trim(), cause: issue.description.trim() || undefined }), 'Đã báo cáo vấn đề', 'Quản lý sự kiện đã được thông báo.')
        .then((ok) => { if (ok) { setIssue({ title: '', description: '', severity: 'MEDIUM' }); setPanel(null) } })
      return
    }
    commit((draft) => {
      draft.issues.unshift({ id: uid('is'), event_id: event.id, task_id: task.id, ...issue, status: 'OPEN', reported_by: user.id, created_at: new Date().toISOString() })
      const target = draft.tasks.find((item) => item.id === task.id)
      if (target) { target.status = 'ISSUE'; target.flagged = true }
      draft.notifications.unshift({ id: uid('n'), user_role: 'EVENT_MANAGER', title: 'Công việc gặp vấn đề', body: `${task.title} – ${issue.title}`, link: `/app/events/${event.id}?tab=issues`, read: false, created_at: new Date().toISOString() })
    }, { entity_type: 'TASK', entity_id: task.id, action: 'Báo cáo vấn đề phát sinh', from_status: task.status, to_status: 'ISSUE' })
    setIssue({ title: '', description: '', severity: 'MEDIUM' })
    setPanel(null)
    toast.success('Đã báo cáo vấn đề', 'Quản lý sự kiện đã được thông báo.')
  }

  const taskCosts = data.costs.filter((item) => item.task_id === task.id)
  // Thuộc tính cột phải (giống Jira / ClickUp)
  const baseProps: TaskProp[] = [
    { label: 'Trạng thái', value: <StatusBadge map={TASK_STATUS} value={task.status} /> },
    { label: 'Người thực hiện', value: task.assignee_ids.length ? <span className="flex flex-col items-end gap-1">{task.assignee_ids.map((id) => <span key={id} className="flex items-center gap-1.5"><Avatar name={userName(data, id)} size="sm" /><span className="text-xs">{userName(data, id)}</span></span>)}</span> : <span className="text-slate-500">Chưa giao</span> },
    { label: 'Ưu tiên', value: <Badge tone={PRIORITY[task.priority].tone}>{PRIORITY[task.priority].label}</Badge> },
    { label: 'Bắt đầu', value: date(task.start_date) },
    { label: 'Hạn hoàn thành', value: <DueTag task={task} className="justify-end" /> },
  ]
  const comments = (
        <section>
          <p className="mb-3 text-sm font-semibold text-slate-900">Trao đổi ({task.comments.length})</p>
          <ul className="space-y-4">
            {task.comments.map((item) => (
              <li key={item.id} className="flex gap-3">
                <Avatar name={userName(data, item.author_id)} size="sm" />
                <div className="min-w-0 flex-1 rounded-lg bg-slate-50 px-3 py-2 text-sm">
                  <p><b className="font-medium text-slate-900">{userName(data, item.author_id)}</b> <span className="text-xs text-slate-500">{relative(item.created_at)}</span></p>
                  <p className="mt-0.5 text-slate-700">{item.content}</p>
                </div>
              </li>
            ))}
          </ul>
          {(!isCustomer || !locked) ? (
            <div className="mt-4 flex gap-2">
              <Input value={comment} onChange={(e) => setComment(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addComment()} placeholder={isCustomer ? 'Góp ý cho hạng mục này...' : 'Viết bình luận...'} />
              <Button onClick={addComment} disabled={!comment.trim()}>Gửi</Button>
            </div>
          ) : <p className="mt-3 text-xs text-slate-500">Hạng mục đã hoàn thành, không thể góp ý thêm.</p>}
        </section>
  )

  return (
    <Drawer
      open={!!taskId}
      onClose={onClose}
      width="max-w-5xl"
      title={<span className="flex items-center gap-2">{task.flagged && <Flag className="size-4 fill-red-500 text-red-500" />}{task.title}</span>}
      description={<span className="flex flex-wrap items-center gap-2">{event.event_code} · {event.name}</span>}
      footer={api.apiMode ? undefined : (
        <>
          {isOwner && task.status === 'REVIEW' && !api.apiMode && <><Button variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => review(false)}>Yêu cầu bổ sung</Button><Button variant="success" icon={<Check className="size-4" />} onClick={() => review(true)}>Xác nhận hoàn thành</Button></>}
          {isOwner && task.status === 'ISSUE' && !api.apiMode && <Button variant="secondary" onClick={() => { mutate((t) => { t.status = 'IN_PROGRESS'; t.flagged = false }, 'Tiếp tục thực hiện', 'IN_PROGRESS'); toast.success('Công việc tiếp tục thực hiện') }}>Gỡ cờ & tiếp tục</Button>}
          {canWork && !api.apiMode && <Button icon={<Send className="size-4" />} onClick={submitDone}>Gửi xác nhận hoàn thành</Button>}
          {!isOwner && !canWork && <Button variant="secondary" onClick={onClose}>Đóng</Button>}
        </>
      )}
    >
      <div className="space-y-6">
        {locked && !(api.apiMode && isCustomer) && !teammateTask && <Alert tone="green" icon={<Lock className="size-4" />}>Công việc đã hoàn thành và được khóa, không thể thay đổi.</Alert>}
        {task.status === 'REVIEW' && !api.apiMode && <Alert tone="amber">Đang chờ Quản lý sự kiện xác nhận minh chứng hoàn thành.</Alert>}

        {api.apiMode && isCustomer ? (
          // Khách hàng: trạng thái, thời gian, tiến độ và góp ý – không có thao tác, lịch sử hay chi phí nội bộ
          <TaskLayout aside={<TaskProps items={[...baseProps.filter((p) => ['Trạng thái', 'Bắt đầu', 'Hạn hoàn thành'].includes(p.label)), { label: 'Tiến độ', value: `${task.progress}%` }]} />} main={<>
            <CustomerTaskOutput key={`output-${task.id}`} taskId={task.id} />
            <TaskComments key={task.id} taskId={task.id} />
          </>} />
        ) : teammateTask ? (
          // Cùng đội dự án nhưng không được giao việc này: máy chủ không trả chi tiết ⇒ chỉ hiện thông tin chung
          <TaskLayout aside={<TaskProps items={[...baseProps, { label: 'Tiến độ', value: `${task.progress}%` }]} />} main={<>
            <Alert tone="blue" title="Công việc của đồng đội">Bạn không được giao việc này nên chỉ xem thông tin chung. Việc của bạn nằm ở mục “Công việc của tôi”.</Alert>
            {task.description && <p className="whitespace-pre-line rounded-lg bg-slate-50 p-4 text-sm text-slate-700">{task.description}</p>}
          </>} />
        ) : api.apiMode ? (
          <ApiTaskWork key={task.id} taskId={task.id} baseProps={baseProps} description={task.description}
            extras={<>
              <TaskComments key={`comments-${task.id}`} taskId={task.id} />
              {!isCustomer && <>
          {/* GĐ6: chi phí thực tế của gói + ghi chú lưu vết (thay đổi, vấn đề, cần xác nhận) – cả đội cùng thấy */}
          <TaskEstimatePanel key={`estimate-${task.id}`} taskId={task.id} canPropose={(task.assignee_ids.includes(user.id) || isOwner || can(user, PERM.EVENT_SUPERVISE)) && task.status !== 'DONE' && !['COMPLETED', 'CANCELLED'].includes(event.status)} />
          <TaskCostPanel key={`cost-${task.id}`} taskId={task.id} canRecord={(task.assignee_ids.includes(user.id) || isOwner || can(user, PERM.EVENT_SUPERVISE)) && event.status !== 'CANCELLED'} canReview={isOwner || can(user, PERM.EVENT_SUPERVISE)} />
          <TaskNotesPanel key={`notes-${task.id}`} taskId={task.id} eventId={task.event_id} canResolveAll={isOwner || can(user, PERM.EVENT_SUPERVISE)} />
              </>}
            </>} />
        ) : (
          <TaskLayout aside={<TaskProps items={baseProps} />} main={<>
        {task.description && <p className="whitespace-pre-line rounded-lg bg-slate-50 p-4 text-sm text-slate-700">{task.description}</p>}
        <section>
          <div className="mb-2 flex items-center justify-between"><p className="text-sm font-semibold text-slate-900">Tiến độ</p><span className="text-sm font-semibold text-brand-700 tabular-nums">{value}%</span></div>
          <input type="range" min={0} max={api.apiMode ? 95 : 100} step={5} value={value} disabled={!canUpdateProgress} onChange={(e) => setProgress(Number(e.target.value))} className="w-full accent-brand-600 disabled:opacity-60" aria-label="Phần trăm tiến độ" />
          {canUpdateProgress && progress !== null && progress !== task.progress && (
            <div className="mt-2 space-y-2">
              {api.apiMode && <Field label="Nội dung đã thực hiện">{(id) => <Textarea id={id} rows={2} value={progressNote} onChange={(e) => setProgressNote(e.target.value)} />}</Field>}
              <div className="flex justify-end"><Button size="sm" onClick={saveProgress} disabled={api.apiMode && !progressNote.trim()}>Lưu tiến độ</Button></div>
            </div>
          )}
        </section>

        <section>
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-semibold text-slate-900">Minh chứng ({task.evidences.length})</p>
            {canWork && !api.apiMode && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-brand-600 hover:bg-brand-50">
                <Upload className="size-3.5" /> Tải lên
                <input type="file" multiple accept="image/*,.pdf,.xlsx,.xls,.csv" className="sr-only" onChange={(e) => uploadEvidence(e.target.files)} />
              </label>
            )}
          </div>
          {!task.evidences.length ? <p className="rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">Chưa có minh chứng (ảnh, PDF, Excel).</p> : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {task.evidences.map((file) => (
                <li key={file.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  {FILE_ICON[file.file_type]}
                  <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{file.file_name}</span>
                  <span className="text-xs text-slate-500">{file.size} · {relative(file.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {(isAssignee || isOwner) && (
          <section>
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-semibold text-slate-900">Chi phí thực tế ({money(taskCosts.reduce((s, c) => s + c.amount, 0))})</p>
              {canWork && <div className="flex gap-1">{!api.apiMode && <Button size="sm" variant="ghost" icon={<Receipt className="size-3.5" />} onClick={() => setPanel(panel === 'cost' ? null : 'cost')}>Ghi chi phí</Button>}<Button size="sm" variant="ghost" className="text-red-600" icon={<Flag className="size-3.5" />} onClick={() => setPanel(panel === 'issue' ? null : 'issue')}>Báo vấn đề</Button></div>}
            </div>
            {panel === 'cost' && (
              <div className="mb-3 grid animate-pop-in gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                <Field label="Hạng mục">{(id) => <Select id={id} value={cost.category} onChange={(e) => setCost({ ...cost, category: e.target.value })} options={COST_CATEGORIES.map((c) => ({ value: c, label: c }))} />}</Field>
                <Field label="Số tiền (VNĐ)">{(id) => <Input id={id} inputMode="numeric" value={cost.amount ? Number(cost.amount.replace(/\D/g, '')).toLocaleString('vi-VN') : ''} onChange={(e) => setCost({ ...cost, amount: e.target.value })} />}</Field>
                <Field label="Nội dung chi" className="sm:col-span-2">{(id) => <Input id={id} value={cost.description} onChange={(e) => setCost({ ...cost, description: e.target.value })} />}</Field>
                <Field label="Số hóa đơn / chứng từ" className="sm:col-span-2">{(id) => <Input id={id} value={cost.receipt} onChange={(e) => setCost({ ...cost, receipt: e.target.value })} leading={<Paperclip className="size-4" />} />}</Field>
                <div className="flex justify-end gap-2 sm:col-span-2"><Button size="sm" variant="secondary" onClick={() => setPanel(null)}>Hủy</Button><Button size="sm" onClick={saveCost}>Lưu chi phí</Button></div>
              </div>
            )}
            {panel === 'issue' && (
              <div className="mb-3 grid animate-pop-in gap-3 rounded-lg border border-red-200 bg-red-50/50 p-4">
                <Field label="Vấn đề / rủi ro">{(id) => <Input id={id} value={issue.title} onChange={(e) => setIssue({ ...issue, title: e.target.value })} />}</Field>
                <Field label="Mức độ">{(id) => <Select id={id} value={issue.severity} onChange={(e) => setIssue({ ...issue, severity: e.target.value as IssueSeverity })} options={Object.entries(SEVERITY).map(([v, m]) => ({ value: v, label: m.label }))} />}</Field>
                <Field label="Mô tả chi tiết">{(id) => <Textarea id={id} rows={2} value={issue.description} onChange={(e) => setIssue({ ...issue, description: e.target.value })} />}</Field>
                <div className="flex justify-end gap-2"><Button size="sm" variant="secondary" onClick={() => setPanel(null)}>Hủy</Button><Button size="sm" variant="danger" onClick={reportIssue}>Báo cáo & gắn cờ</Button></div>
              </div>
            )}
            {!!taskCosts.length && (
              <ul className="space-y-1.5 text-sm">
                {taskCosts.map((item) => <li key={item.id} className="flex justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2"><span className="truncate text-slate-700">{item.description}</span><span className="font-medium tabular-nums">{money(item.amount)}</span></li>)}
              </ul>
            )}
          </section>
        )}
        {comments}
          </>} />
        )}
      </div>
    </Drawer>
  )
}
