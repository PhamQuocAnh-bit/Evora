import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CalendarDays, Flag, KanbanSquare, List, MessageSquare, Paperclip } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Badge, StatusBadge, toneClasses } from '../../components/ui/Badge'
import { Card, EmptyState, Progress } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { SearchInput, Select } from '../../components/ui/Form'
import { PRIORITY, TASK_PHASE, TASK_STATUS } from '../../constants/status'
import { toTask } from '../../data/api/mapping'
import { taskApi } from '../../data/api/tasks'
import { isOverdue } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { EventTask, TaskStatus } from '../../types/models'
import { cn, date, daysUntil, normalize } from '../../utils/format'
import { TaskDrawer } from './TaskDrawer'

const COLUMNS: TaskStatus[] = ['ASSIGNED', 'IN_PROGRESS', 'REVIEW', 'ISSUE', 'DONE']

/** UC-11: nhân viên xem và cập nhật công việc được giao (Kanban) */
export function MyTasksPage() {
  const { data, apiMode } = useStore()
  const user = useCurrentUser()
  // Chế độ API (T-306): danh sách từ GET /tasks/mine – tải lại khi dữ liệu chung thay đổi (sau mỗi thao tác)
  const [remote, setRemote] = useState<{ tasks: EventTask[]; names: Record<string, string> } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  useEffect(() => {
    if (!apiMode) return
    let alive = true
    taskApi.mine()
      .then((rows) => { if (alive) { setRemote({ tasks: rows.map(toTask), names: Object.fromEntries(rows.map((r) => [r.event_id, r.event_name])) }); setLoadError(null) } })
      .catch((e: Error) => { if (alive) setLoadError(e.message) })
    return () => { alive = false }
  }, [apiMode, data])
  const [view, setView] = useState<'board' | 'list'>(() => (window.matchMedia('(max-width: 639px)').matches ? 'list' : 'board'))
  const [eventId, setEventId] = useState('')
  const [query, setQuery] = useState('')
  // Công việc đang mở nằm trên đường dẫn (?task=…) để thông báo / dashboard mở thẳng đúng việc
  const [params, setParams] = useSearchParams()
  const openTask = params.get('task')
  const setOpenTask = (id: string | null) => setParams(id ? { task: id } : {}, { replace: true })

  const mine = apiMode && remote ? remote.tasks : data.tasks.filter((task) => task.assignee_ids.includes(user.id))
  const events = data.events.filter((event) => mine.some((task) => task.event_id === event.id))
  const tasks = useMemo(() => {
    const q = normalize(query)
    return mine.filter((task) => !eventId || task.event_id === eventId).filter((task) => !q || normalize(task.title).includes(q))
      .sort((a, b) => a.due_date.localeCompare(b.due_date))
  }, [mine, eventId, query])

  const eventName = (task: EventTask) => data.events.find((event) => event.id === task.event_id)?.name ?? remote?.names[task.event_id]

  return (
    <>
      <PageHeader
        title="Công việc của tôi"
        description="Cập nhật tiến độ, tải minh chứng, ghi chi phí và báo cáo vấn đề cho từng công việc."
        breadcrumbs={[{ label: 'Dashboard', to: '/app' }, { label: 'Công việc của tôi' }]}
      />

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="sm:w-64"><Select value={eventId} onChange={(e) => setEventId(e.target.value)} placeholder="Tất cả sự kiện" aria-label="Lọc: tất cả sự kiện" options={events.map((event) => ({ value: event.id, label: `${event.name} · ${event.event_code}` }))} /></div>
          <SearchInput value={query} onChange={setQuery} placeholder="Tìm công việc..." />
        </div>
        <div className="flex rounded-lg bg-slate-100 p-1">
          <button onClick={() => setView('board')} className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium', view === 'board' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}><KanbanSquare className="size-4" />Bảng</button>
          <button onClick={() => setView('list')} className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium', view === 'list' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}><List className="size-4" />Danh sách</button>
        </div>
      </div>

      {loadError && <Card className="mb-4"><EmptyState title="Không tải được danh sách công việc" description={`${loadError} – vui lòng thử lại.`} /></Card>}
      {!mine.length ? <Card><EmptyState title="Bạn chưa được giao công việc nào" description="Công việc được Quản lý sự kiện phân công sẽ xuất hiện tại đây." /></Card> : view === 'board' ? (
        <div className="scrollbar-thin -mx-4 flex gap-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
          {COLUMNS.map((status) => {
            const list = tasks.filter((task) => task.status === status)
            const tone = toneClasses[TASK_STATUS[status].tone]
            return (
              <section key={status} className="flex w-72 shrink-0 flex-col rounded-xl bg-slate-100/70 xl:w-auto xl:flex-1">
                <header className="flex items-center gap-2 px-3 py-3">
                  <span className={cn('size-2 rounded-full', tone.dot)} />
                  <h2 className="text-sm font-semibold text-slate-700">{TASK_STATUS[status].label}</h2>
                  <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-xs font-medium text-slate-600">{list.length}</span>
                </header>
                <div className="flex-1 space-y-2.5 px-2 pb-3">
                  {!list.length && <p className="rounded-lg border border-dashed border-slate-300 px-3 py-6 text-center text-xs text-slate-500">Trống</p>}
                  {list.map((task) => {
                    const overdue = isOverdue(task)
                    const left = daysUntil(task.due_date)
                    return (
                      <button key={task.id} onClick={() => setOpenTask(task.id)} className="block w-full rounded-lg border border-slate-200 bg-white p-3.5 text-left shadow-card transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-pop">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-slate-500">{eventName(task)} · {TASK_PHASE[task.phase]}</span>
                          <span className="flex items-center gap-1">{overdue && <Badge tone="red" dot={false} className="px-1.5 py-0 text-[11px]">Trễ hạn</Badge>}{task.flagged && <Flag className="size-3.5 fill-red-500 text-red-500" />}</span>
                        </div>
                        <p className="mt-1.5 text-sm leading-snug font-medium text-slate-900">{task.title}</p>
                        {status !== 'DONE' && <div className="mt-3"><Progress value={task.progress} size="sm" showLabel /></div>}
                        <div className="mt-3 flex items-center justify-between text-xs">
                          <span className={cn('inline-flex items-center gap-1', overdue ? 'font-semibold text-red-600' : left <= 2 && status !== 'DONE' ? 'text-amber-600' : 'text-slate-500')}>
                            <CalendarDays className="size-3.5" />{date(task.due_date)}
                          </span>
                          <span className="flex items-center gap-2 text-slate-500">
                            {!!task.evidences.length && <span className="inline-flex items-center gap-0.5"><Paperclip className="size-3" />{task.evidences.length}</span>}
                            {!!task.comments.length && <span className="inline-flex items-center gap-0.5"><MessageSquare className="size-3" />{task.comments.length}</span>}
                            <Badge tone={PRIORITY[task.priority].tone} dot={false} className="px-1.5 py-0 text-[11px]">{PRIORITY[task.priority].label}</Badge>
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      ) : (
        <Card>
          <DataTable rows={tasks} rowKey={(r) => r.id} onRowClick={(r) => setOpenTask(r.id)} columns={[
            { key: 'title', header: 'Công việc', sort: (r) => r.title, cell: (r) => <div><p className="font-medium text-slate-900">{r.title}</p><p className="text-xs text-slate-500">{eventName(r)} · {TASK_PHASE[r.phase]}</p></div> },
            { key: 'priority', header: 'Ưu tiên', cell: (r) => <Badge tone={PRIORITY[r.priority].tone} dot={false}>{PRIORITY[r.priority].label}</Badge>, hideOnMobile: true },
            { key: 'due', header: 'Hạn', sort: (r) => r.due_date, cell: (r) => <span className={cn(isOverdue(r) && 'font-semibold text-red-600')}>{date(r.due_date)}</span> },
            { key: 'progress', header: 'Tiến độ', sort: (r) => r.progress, cell: (r) => <div className="w-28"><Progress value={r.progress} size="sm" showLabel /></div>, hideOnMobile: true },
            { key: 'status', header: 'Trạng thái', sort: (r) => r.status, cell: (r) => <span className="flex flex-wrap items-center gap-1"><StatusBadge map={TASK_STATUS} value={r.status} />{isOverdue(r) && <Badge tone="red" dot={false}>Trễ hạn</Badge>}</span> },
          ]} />
        </Card>
      )}

      <TaskDrawer key={openTask ?? 'none'} taskId={openTask} onClose={() => setOpenTask(null)} />
    </>
  )
}
