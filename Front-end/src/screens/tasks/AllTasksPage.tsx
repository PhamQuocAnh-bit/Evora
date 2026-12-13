import { useMemo, useState } from 'react'
import { Flag } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Badge, StatusBadge } from '../../components/ui/Badge'
import { AvatarGroup, Card, Progress } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { SearchInput, Segmented, Select } from '../../components/ui/Form'
import { PRIORITY, TASK_STATUS } from '../../constants/status'
import { isOverdue, userName, visibleEvents } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { EventTask } from '../../types/models'
import { cn, date, normalize } from '../../utils/format'
import { TaskDrawer } from './TaskDrawer'
import { EventTaskOverview, eventTaskStats } from './EventTaskOverview'
import { canBeAssigned } from '../../constants/roles'

type Filter = 'open' | 'review' | 'issue' | 'overdue' | 'all'
const FILTER: Record<Filter, { label: string; match: (t: EventTask) => boolean }> = {
  open: { label: 'Đang mở', match: (t) => t.status !== 'DONE' },
  review: { label: 'Chờ xác nhận', match: (t) => t.status === 'REVIEW' },
  issue: { label: 'Gặp vấn đề', match: (t) => t.status === 'ISSUE' },
  overdue: { label: 'Trễ hạn', match: isOverdue },
  all: { label: 'Tất cả', match: () => true },
}

/** FR-26: theo dõi tiến độ, công việc trễ hạn và tình trạng nhân viên trên mọi sự kiện */
export function AllTasksPage() {
  const { data } = useStore()
  const user = useCurrentUser()
  const [filter, setFilter] = useState<Filter>('open')
  const [eventId, setEventId] = useState('')
  const [query, setQuery] = useState('')
  const [openTask, setOpenTask] = useState<string | null>(null)

  const events = visibleEvents(data, user)
  const allTasks = data.tasks.filter((task) => events.some((event) => event.id === task.event_id))
  const stats = useMemo(() => eventTaskStats(events, allTasks), [events, allTasks])
  // Chọn một sự kiện ⇒ danh sách công việc, bộ đếm và khối lượng nhân viên đều theo sự kiện đó
  const scoped = eventId ? allTasks.filter((t) => t.event_id === eventId) : allTasks
  const selectedEvent = events.find((e) => e.id === eventId)
  const rows = useMemo(() => {
    const q = normalize(query)
    return scoped.filter(FILTER[filter].match).filter((t) => !q || normalize(t.title).includes(q))
      .sort((a, b) => a.due_date.localeCompare(b.due_date))
  }, [scoped, filter, query])

  const workload = data.users.filter(canBeAssigned).map((staff) => {
    const list = scoped.filter((t) => t.assignee_ids.includes(staff.id))
    return { staff, open: list.filter((t) => t.status !== 'DONE').length, overdue: list.filter(isOverdue).length, done: list.filter((t) => t.status === 'DONE').length }
  }).filter((item) => item.open + item.done > 0)

  return (
    <>
      <PageHeader title="Công việc" description="Theo dõi công việc của từng sự kiện: tiến độ, việc chờ xác nhận, vấn đề, trễ hạn và khối lượng nhân viên." breadcrumbs={[{ label: 'Dashboard', to: '/app' }, { label: 'Công việc' }]} />

      <div className="mb-6"><EventTaskOverview stats={stats} selected={eventId} onSelect={setEventId} /></div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="min-w-0">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
            <Segmented value={filter} onChange={setFilter} options={(Object.keys(FILTER) as Filter[]).map((key) => ({ value: key, label: FILTER[key].label, count: scoped.filter(FILTER[key].match).length }))} />
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="sm:w-56"><Select value={eventId} onChange={(e) => setEventId(e.target.value)} placeholder="Tất cả sự kiện" aria-label="Lọc: tất cả sự kiện" options={stats.map((s) => ({ value: s.event.id, label: `${s.event.event_code} · ${s.event.name}` }))} /></div>
              <SearchInput value={query} onChange={setQuery} className="sm:w-56" />
            </div>
          </div>
          <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => setOpenTask(r.id)} empty={{ title: 'Không có công việc phù hợp' }} columns={[
            { key: 'title', header: 'Công việc', sort: (r) => r.title, cell: (r) => (
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-medium text-slate-900">{r.flagged && <Flag className="size-3.5 fill-red-500 text-red-500" />}{r.title}</p>
                {!eventId && <p className="text-xs text-slate-500">{data.events.find((e) => e.id === r.event_id)?.name}</p>}
              </div>
            ) },
            { key: 'who', header: 'Thực hiện', cell: (r) => <AvatarGroup names={r.assignee_ids.map((id) => userName(data, id))} />, hideOnMobile: true },
            { key: 'priority', header: 'Ưu tiên', cell: (r) => <Badge tone={PRIORITY[r.priority].tone} dot={false}>{PRIORITY[r.priority].label}</Badge>, hideOnMobile: true },
            { key: 'due', header: 'Hạn', sort: (r) => r.due_date, cell: (r) => <span className={cn(isOverdue(r) && 'font-semibold text-red-600')}>{date(r.due_date)}</span> },
            { key: 'progress', header: 'Tiến độ', sort: (r) => r.progress, cell: (r) => <div className="w-24"><Progress value={r.progress} size="sm" showLabel /></div>, hideOnMobile: true },
            { key: 'status', header: 'Trạng thái', cell: (r) => <StatusBadge map={TASK_STATUS} value={r.status} /> },
          ]} />
        </Card>

        <Card className="self-start">
          <div className="border-b border-slate-100 px-5 py-4"><h3 className="text-sm font-semibold text-slate-900">Khối lượng nhân viên</h3>{selectedEvent && <p className="mt-0.5 truncate text-xs text-slate-500">{selectedEvent.name}</p>}</div>
          <ul className="divide-y divide-slate-100">
            {workload.map(({ staff, open, overdue, done }) => (
              <li key={staff.id} className="px-5 py-3">
                <div className="flex items-center justify-between text-sm"><span className="font-medium text-slate-900">{staff.full_name}</span><span className="text-xs text-slate-500">{open} đang mở</span></div>
                <div className="mt-2"><Progress value={(done / Math.max(1, open + done)) * 100} size="sm" tone={overdue ? 'red' : 'green'} /></div>
                <p className="mt-1 text-xs text-slate-500">{done} hoàn thành{overdue > 0 && <span className="font-semibold text-red-600"> · {overdue} trễ hạn</span>}</p>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <TaskDrawer key={openTask ?? 'none'} taskId={openTask} onClose={() => setOpenTask(null)} />
    </>
  )
}
