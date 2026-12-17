import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { ChevronDown, Flag, MessageSquare, MoreHorizontal, Paperclip, Pencil, Plus, Trash2, UserPlus } from 'lucide-react'
import { Badge, StatusBadge } from '../../../components/ui/Badge'
import { Button, IconButton } from '../../../components/ui/Button'
import { Avatar, Card, EmptyState, Progress } from '../../../components/ui/Card'
import { Dropdown } from '../../../components/ui/Dropdown'
import { Segmented } from '../../../components/ui/Form'
import { DUE_ROW, dueState, DueTag } from '../../../components/ui/DueTag'
import { ConfirmDialog } from '../../../components/ui/Overlay'
import { useToast } from '../../../components/ui/Toast'
import { EVENT_STATUS, PRIORITY, TASK_STATUS } from '../../../constants/status'
import { eventProgress, isOverdue, userName } from '../../../data/selectors'
import { useStore } from '../../../data/store'
import type { EventRecord, EventTask } from '../../../types/models'
import { cn, date } from '../../../utils/format'
import { rowKeyProps } from '../../../utils/rowKeyProps'
import { TaskDrawer } from '../../tasks/TaskDrawer'
import { TaskFormModal } from './TaskFormModal'
import { EventStaffStats } from './EventStaffStats'
import { phaseGroups } from './phaseGroups'

type Filter = 'all' | 'open' | 'review' | 'issue' | 'overdue' | 'soon'
const FILTER: Record<Filter, (t: EventTask) => boolean> = {
  all: () => true,
  open: (t) => t.status !== 'DONE',
  review: (t) => t.status === 'REVIEW',
  issue: (t) => t.status === 'ISSUE',
  overdue: isOverdue,
  soon: (t) => dueState(t) === 'soon',
}

export function TasksTab({ event, canManage, initialTask, isOwner = false, onOpenPlan, showStaff = false, canReview = false }: { event: EventRecord; canManage: boolean; initialTask?: string; isOwner?: boolean; onOpenPlan?: () => void; showStaff?: boolean; canReview?: boolean }) {
  const { data, commit, apiMode } = useStore()
  const toast = useToast()
  const [filter, setFilter] = useState<Filter>('all')
  const [collapsed, setCollapsed] = useState<string[]>([])
  const [form, setForm] = useState<{ task?: EventTask; assignOnly?: boolean } | null>(null)
  const [deleting, setDeleting] = useState<EventTask | null>(null)
  const [openTask, setOpenTask] = useState<string | null>(initialTask ?? null)
  // Bấm thông báo khi đang mở sẵn sự kiện này: mở đúng công việc
  const location = useLocation()
  useEffect(() => { if (initialTask) setOpenTask(initialTask) }, [initialTask, location.key])

  const tasks = data.tasks.filter((task) => task.event_id === event.id)
  // 06/12/2026: chế độ API nhóm theo giai đoạn kế hoạch (= các mục trong chi tiết báo giá), đúng thứ tự giai đoạn
  const groups = phaseGroups(tasks, apiMode)
  const editable = canManage && !['COMPLETED', 'CANCELLED'].includes(event.status)
  // Chế độ API: công việc sinh từ kế hoạch (tab Kế hoạch, UC-08) – không thêm/sửa lẻ ngoài kế hoạch đã duyệt
  const planEditable = editable && !apiMode && ['WAITING_PLAN', 'PLANNING', 'ASSIGNED', 'STAFFED', 'IN_PROGRESS'].includes(event.status)
  // UC-10: máy chủ chỉ cho phân công khi kế hoạch đã xác nhận (Chờ phân công / Đã phân công / Đang thực hiện / Tạm dừng)
  const assignable = !apiMode || ['ASSIGNED', 'STAFFED', 'IN_PROGRESS', 'PAUSED'].includes(event.status)

  const remove = (task: EventTask) => {
    commit((draft) => { draft.tasks = draft.tasks.filter((item) => item.id !== task.id) }, { entity_type: 'TASK', entity_id: task.id, action: 'Xóa công việc khỏi kế hoạch' })
    toast.success('Đã xóa công việc')
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Segmented value={filter} onChange={setFilter} options={[
          { value: 'all', label: 'Tất cả', count: tasks.length },
          { value: 'open', label: 'Chưa xong', count: tasks.filter(FILTER.open).length },
          { value: 'review', label: 'Chờ xác nhận', count: tasks.filter(FILTER.review).length },
          // Máy chủ ghi vấn đề ở tab Vấn đề, không đổi trạng thái công việc ⇒ chỉ dữ liệu mẫu có bộ lọc này
          ...(apiMode ? [] : [{ value: 'issue' as Filter, label: 'Gặp vấn đề', count: tasks.filter(FILTER.issue).length }]),
          { value: 'soon', label: 'Sắp đến hạn', count: tasks.filter(FILTER.soon).length },
          { value: 'overdue', label: 'Quá hạn', count: tasks.filter(FILTER.overdue).length },
        ]} />
        {planEditable && <Button icon={<Plus className="size-4" />} onClick={() => setForm({})}>Thêm công việc</Button>}
      </div>

      {!tasks.length && apiMode ? (
        <PlanFlowEmpty event={event} ownerName={userName(data, event.event_manager_id)} isOwner={isOwner} onOpenPlan={onOpenPlan} />
      ) : !tasks.length ? (
        <Card><EmptyState title="Chưa có công việc nào" description={apiMode ? 'Công việc được tạo khi Quản lý sự kiện lưu kế hoạch ở tab Kế hoạch.' : 'Lập checklist công việc theo 3 giai đoạn: trước, trong và sau sự kiện.'} action={planEditable && <Button icon={<Plus className="size-4" />} onClick={() => setForm({})}>Thêm công việc đầu tiên</Button>} /></Card>
      ) : filter !== 'all' && !tasks.some(FILTER[filter]) ? (
        <Card><EmptyState title="Không có công việc phù hợp" description="Chọn “Tất cả” để xem toàn bộ công việc của sự kiện." /></Card>
      ) : groups.map(({ key: phase, label, tasks: all }, groupIndex) => {
        const list = all.filter(FILTER[filter])
        // Đang lọc: chỉ hiện giai đoạn có công việc khớp
        if (filter !== 'all' && !list.length) return null
        const isCollapsed = collapsed.includes(phase)
        return (
          <Card key={phase} className="overflow-hidden">
            <button onClick={() => setCollapsed((c) => (c.includes(phase) ? c.filter((p) => p !== phase) : [...c, phase]))} className="flex w-full items-center gap-3 border-b border-slate-100 bg-slate-50/60 px-5 py-3 text-left">
              <ChevronDown className={cn('size-4 text-slate-400 transition', isCollapsed && '-rotate-90')} />
              <span className="text-sm font-semibold text-slate-900">{groupIndex + 1}. {label}</span>
              <span className="text-xs text-slate-500">{all.filter((t) => t.status === 'DONE').length}/{all.length} hoàn thành</span>
              <div className="ml-auto hidden w-40 sm:block"><Progress value={eventProgress(all)} size="sm" showLabel /></div>
            </button>
            {!isCollapsed && (
              !list.length ? <p className="px-5 py-5 text-sm text-slate-500">Không có công việc phù hợp.</p> : (
                <div className="overflow-x-auto">
                  <table className="stack-table w-full min-w-[760px] table-fixed text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                        <th className="w-14 py-2 pl-5 pr-2 font-medium">STT</th>
                        <th className="px-3 py-2 font-medium">Công việc</th>
                        <th className="w-48 px-3 py-2 font-medium">Thời gian</th>
                        <th className="w-48 px-3 py-2 font-medium">Người phụ trách</th>
                        <th className="w-36 px-3 py-2 font-medium">Tiến độ</th>
                        <th className="w-44 px-3 py-2 font-medium">Trạng thái</th>
                        {editable && <th className="w-14 pr-4" />}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                  {list.map((task) => {
                    const lead = task.lead_id ?? task.assignee_ids[0]
                    const others = task.assignee_ids.filter((id) => id !== lead)
                    const sub = task.checklist_total ?? 0
                    const comments = task.comment_count ?? task.comments.length
                    return (
                      <tr key={task.id} onClick={() => setOpenTask(task.id)} {...rowKeyProps(() => setOpenTask(task.id))} className={cn('cursor-pointer transition', DUE_ROW[dueState(task)])}>
                        <td className="py-3 pl-5 pr-2 align-top text-xs font-medium tabular-nums text-slate-500">{groupIndex + 1}.{all.indexOf(task) + 1}</td>
                        <td className="stack-main px-3 py-3 align-top">
                          <span className={cn('flex items-center gap-1.5 font-medium', task.status === 'DONE' ? 'text-slate-500 line-through decoration-slate-300' : 'text-slate-900')}>
                            <span className={cn('size-2 shrink-0 rounded-full', task.priority === 'HIGH' ? 'bg-red-500' : task.priority === 'MEDIUM' ? 'bg-amber-500' : 'bg-slate-300')} title={`Ưu tiên ${PRIORITY[task.priority].label}`} />
                            {task.flagged && <Flag className="size-3.5 shrink-0 fill-red-500 text-red-500" />}{task.title}
                          </span>
                          {apiMode && showStaff && <span className="block pl-3.5 text-xs text-slate-500">{task.requires_evidence ? 'Cần minh chứng' : 'Không cần minh chứng'}</span>}
                          {(!!task.evidences.length || comments > 0) && (
                            <span className="mt-0.5 flex items-center gap-3 pl-3.5 text-xs text-slate-500">
                              {!!task.evidences.length && <span className="inline-flex items-center gap-1"><Paperclip className="size-3" />{task.evidences.length}</span>}
                              {comments > 0 && <span className="inline-flex items-center gap-1"><MessageSquare className="size-3" />{comments} góp ý của khách</span>}
                            </span>
                          )}
                        </td>
                        <td data-label="Thời gian" className="whitespace-nowrap px-3 py-3 align-top text-xs text-slate-600">
                          <span className="flex flex-col gap-1"><span className="text-slate-500">Từ {date(task.start_date)}</span><DueTag task={task} />
                          </span>
                        </td>
                        <td data-label="Phụ trách" className="px-3 py-3 align-top">
                          {lead ? (
                            <span className="flex items-center gap-2">
                              <Avatar name={userName(data, lead)} size="sm" />
                              <span className="min-w-0 text-xs"><span className="block truncate font-medium text-slate-800">{userName(data, lead)}</span>{!!others.length && <span className="text-slate-500">+{others.length} phối hợp</span>}</span>
                            </span>
                          ) : <span className="text-xs text-slate-500">Chưa giao</span>}
                        </td>
                        <td data-label="Tiến độ" className="px-3 py-3 align-top"><div className="w-24"><Progress value={task.progress} size="sm" showLabel tone={task.status === 'DONE' ? 'green' : task.status === 'ISSUE' ? 'red' : 'indigo'} /></div></td>
                        <td data-label="Trạng thái" className="px-3 py-3 align-top">
                          <div><StatusBadge map={TASK_STATUS} value={task.status} />
                          <span className={cn('mt-1 block text-xs', sub && task.checklist_done === sub ? 'text-emerald-700' : 'text-slate-500')}>{sub ? `${task.checklist_done ?? 0}/${sub} việc con xong` : 'Chưa có việc con'}</span>
                          {apiMode && canReview && task.status === 'REVIEW' && <Button size="sm" className="mt-1.5" onClick={(e) => { e.stopPropagation(); setOpenTask(task.id) }}>Đánh giá</Button>}</div>
                        </td>
                        {editable && (
                          <td className="pr-4 align-top" onClick={(e) => e.stopPropagation()}>
                          {apiMode ? (
                            // Nội dung công việc sửa ở tab Kế hoạch – ở đây chỉ còn thao tác phân công, hiện thẳng thành nút
                            task.status !== 'DONE' && assignable && <IconButton label="Phân công" onClick={() => setForm({ task, assignOnly: true })}><UserPlus className="size-4" /></IconButton>
                          ) : (
                          <Dropdown
                            width="w-48"
                            trigger={({ toggle }) => <button onClick={toggle} className="mt-2 rounded-md p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-700" aria-label="Thao tác"><MoreHorizontal className="size-4" /></button>}
                            items={[
                              { label: 'Phân công', icon: <UserPlus />, onClick: () => setForm({ task, assignOnly: true }), disabled: task.status === 'DONE' || !assignable },
                              { label: 'Chỉnh sửa', icon: <Pencil />, onClick: () => setForm({ task }), disabled: task.status === 'DONE' },
                              'divider',
                              { label: 'Xóa', icon: <Trash2 />, danger: true, onClick: () => setDeleting(task), disabled: (task.status !== 'TODO' && task.status !== 'ASSIGNED') },
                            ]}
                          />
                          )}
                          </td>
                        )}
                      </tr>
                    )
                  })}
                    </tbody>
                  </table>
                </div>
              )
            )}
          </Card>
        )
      })}

      {/* Thống kê nhân viên tham gia sự kiện (nội bộ) – sau danh sách công việc để việc cần xem nằm trên cùng */}
      {showStaff && <EventStaffStats event={event} />}
      {form && <TaskFormModal key={form.task?.id ?? 'new'} event={event} task={form.task} assignOnly={form.assignOnly} open onClose={() => setForm(null)} />}
      <TaskDrawer key={openTask ?? 'none'} taskId={openTask} onClose={() => setOpenTask(null)} />
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={() => deleting && remove(deleting)} tone="danger" title="Xóa công việc?" message={<>Công việc <b>{deleting?.title}</b> sẽ bị xóa khỏi kế hoạch.</>} confirmLabel="Xóa" />
    </div>
  )
}

/** Chế độ API, chưa có công việc: hướng dẫn luồng UC-08 → UC-09 → UC-10 và lối vào tab Kế hoạch */
function PlanFlowEmpty({ event, ownerName, isOwner, onOpenPlan }: { event: EventRecord; ownerName: string; isOwner: boolean; onOpenPlan?: () => void }) {
  const steps = [
    { title: 'Lập kế hoạch & phân công', body: 'Quản lý sự kiện phụ trách lập Team dự án, chia giai đoạn, công việc, thời hạn, phụ thuộc và giao người phụ trách chính / phối hợp ở tab Kế hoạch.', active: event.status === 'WAITING_PLAN' },
    { title: 'Gửi kế hoạch', body: 'Hệ thống kiểm tra đủ giai đoạn, thời gian, người phụ trách và phụ thuộc hợp lệ rồi gửi Quản lý.', active: event.status === 'PLAN_REVIEW' },
    { title: 'Quản lý xác nhận', body: 'Quản lý xác nhận cả kế hoạch lẫn phân công (nhân viên được thông báo) hoặc yêu cầu chỉnh sửa.', active: event.status === 'ASSIGNED' || event.status === 'STAFFED' },
  ]
  const canPlan = isOwner && event.status === 'WAITING_PLAN'
  return (
    <Card className="p-6">
      <p className="font-semibold text-slate-900">Chưa có công việc nào</p>
      <p className="mt-1 text-sm text-slate-500">Công việc được tạo từ kế hoạch tổ chức theo 3 bước:</p>
      <ol className="mt-4 grid gap-3 sm:grid-cols-3">
        {steps.map((step, i) => (
          <li key={step.title} className={cn('rounded-lg p-4 ring-1', step.active ? 'bg-brand-50 ring-brand-300' : 'bg-slate-50 ring-slate-200')}>
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-900"><span className={cn('flex size-6 items-center justify-center rounded-full text-xs text-white', step.active ? 'bg-brand-600' : 'bg-slate-400')}>{i + 1}</span>{step.title}{step.active && <Badge tone="indigo" dot={false}>Hiện tại</Badge>}</p>
            <p className="mt-1.5 text-xs text-slate-600">{step.body}</p>
          </li>
        ))}
      </ol>
      <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-4 text-sm sm:flex-row sm:items-center sm:justify-between">
        <p className="text-slate-600">Quản lý sự kiện phụ trách: <b className="text-slate-900">{ownerName}</b> · Trạng thái: <StatusBadge map={EVENT_STATUS} value={event.status} /></p>
        {canPlan && onOpenPlan ? <Button icon={<Plus className="size-4" />} onClick={onOpenPlan}>Lập kế hoạch & chia công việc</Button>
          : onOpenPlan ? <Button variant="secondary" onClick={onOpenPlan}>Xem tab Kế hoạch</Button>
          : !isOwner && <span className="text-xs text-slate-500">Chỉ Quản lý sự kiện phụ trách lập kế hoạch.</span>}
      </div>
    </Card>
  )
}
