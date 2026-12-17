import { useMemo, useState } from 'react'
import { AlertTriangle, ClipboardCheck, Clock, Flag, KanbanSquare, List, UsersRound, UserX, X } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Badge, StatusBadge, toneClasses } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { AvatarGroup, Card, EmptyState, Progress } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { DUE_ROW, dueState, DueTag } from '../../components/ui/DueTag'
import { SearchInput, Segmented, Select } from '../../components/ui/Form'
import { canBeAssigned } from '../../constants/roles'
import { PRIORITY, TASK_STATUS } from '../../constants/status'
import { userName, visibleEvents } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { EventTask, TaskStatus } from '../../types/models'
import { cn, normalize } from '../../utils/format'
import { EventTaskOverview, eventTaskStats } from './EventTaskOverview'
import { TaskDrawer } from './TaskDrawer'
import { WorkloadView } from './WorkloadView'

type View = 'list' | 'board' | 'workload'
type Quick = '' | 'overdue' | 'soon' | 'review' | 'unassigned'
const COLUMNS: TaskStatus[] = ['TODO', 'ASSIGNED', 'IN_PROGRESS', 'REVIEW', 'DONE']
const QUICK: Record<Exclude<Quick, ''>, (t: EventTask) => boolean> = {
  overdue: (t) => dueState(t) === 'overdue', soon: (t) => dueState(t) === 'soon',
  review: (t) => t.status === 'REVIEW', unassigned: (t) => t.status !== 'DONE' && !t.assignee_ids.length,
}
const EMPTY = { eventId: '', person: '', priority: '', status: 'open', phase: '', query: '' }

/** FR-26: theo dõi công việc mọi sự kiện – lọc nhiều chiều, xem dạng danh sách / bảng / khối lượng theo người */
export function AllTasksPage() {
  const { data } = useStore()
  const user = useCurrentUser()
  const [view, setView] = useState<View>('list')
  const [quick, setQuick] = useState<Quick>('')
  const [filter, setFilter] = useState(EMPTY)
  const [openTask, setOpenTask] = useState<string | null>(null)
  const set = (patch: Partial<typeof EMPTY>) => setFilter((f) => ({ ...f, ...patch }))

  const events = visibleEvents(data, user)
  const allTasks = data.tasks.filter((task) => events.some((event) => event.id === task.event_id))
  const stats = useMemo(() => eventTaskStats(events, allTasks), [events, allTasks])
  const staff = data.users.filter(canBeAssigned)
  const phases = [...new Set(allTasks.filter((t) => !filter.eventId || t.event_id === filter.eventId).map((t) => t.phase_name).filter(Boolean))] as string[]

  // Bộ lọc chung cho cả ba cách xem; ô số liệu phía trên đếm theo bộ lọc này
  const scoped = useMemo(() => {
    const q = normalize(filter.query)
    return allTasks.filter((t) => (!filter.eventId || t.event_id === filter.eventId) && (!filter.person || t.assignee_ids.includes(filter.person))
      && (!filter.priority || t.priority === filter.priority) && (!filter.phase || t.phase_name === filter.phase) && (!q || normalize(t.title).includes(q)))
      .sort((a, b) => a.due_date.localeCompare(b.due_date))
  }, [allTasks, filter])
  const byStatus = (t: EventTask) => filter.status === 'all' || (filter.status === 'open' ? t.status !== 'DONE' : t.status === filter.status)
  const rows = scoped.filter(quick ? QUICK[quick] : byStatus)
  const dirty = quick || JSON.stringify(filter) !== JSON.stringify(EMPTY)
  const eventName = (t: EventTask) => data.events.find((e) => e.id === t.event_id)?.name

  const tiles: { key: Exclude<Quick, ''>; label: string; icon: React.ReactNode; on: string; tone: string }[] = [
    { key: 'overdue', label: 'Quá hạn', icon: <AlertTriangle className="size-5" />, on: 'bg-red-600 text-white ring-red-700', tone: 'bg-red-50 text-red-800 ring-red-300' },
    { key: 'soon', label: 'Sắp đến hạn (3 ngày)', icon: <Clock className="size-5" />, on: 'bg-amber-400 text-amber-950 ring-amber-600', tone: 'bg-amber-50 text-amber-900 ring-amber-300' },
    { key: 'review', label: 'Chờ bạn đánh giá', icon: <ClipboardCheck className="size-5" />, on: 'bg-brand-700 text-white ring-brand-800', tone: 'bg-brand-50 text-brand-800 ring-brand-200' },
    { key: 'unassigned', label: 'Chưa giao ai', icon: <UserX className="size-5" />, on: 'bg-slate-800 text-white ring-slate-900', tone: 'bg-white text-slate-700 ring-slate-300' },
  ]

  return (
    <>
      <PageHeader title="Công việc" description="Việc quá hạn, sắp đến hạn và khối lượng của từng người trên mọi sự kiện." breadcrumbs={[{ label: 'Dashboard', to: '/app' }, { label: 'Công việc' }]} />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => {
          const count = scoped.filter(QUICK[t.key]).length
          const active = quick === t.key
          return (
            <button key={t.key} type="button" aria-pressed={active} onClick={() => { setQuick(active ? '' : t.key); if (view === 'workload') setView('list') }}
              className={cn('flex items-center gap-3 rounded-xl p-4 text-left ring-1 transition ring-inset', active ? t.on : count ? t.tone : 'bg-white text-slate-500 ring-slate-200')}>
              {t.icon}<span><span className="block text-2xl leading-none font-bold tabular-nums">{count}</span><span className="mt-1 block text-xs font-medium">{t.label}</span></span>
            </button>
          )
        })}
      </div>

      <Card className="mb-5">
        <div className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented value={view} onChange={setView} options={[{ value: 'list', label: 'Danh sách' }, { value: 'board', label: 'Bảng' }, { value: 'workload', label: 'Khối lượng' }]} />
            <div className="flex items-center gap-2">
              {dirty && <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={() => { setFilter(EMPTY); setQuick('') }}>Xóa bộ lọc</Button>}
              <span className="inline-flex items-center gap-1.5 text-sm text-slate-600">{view === 'board' ? <KanbanSquare className="size-4" /> : view === 'workload' ? <UsersRound className="size-4" /> : <List className="size-4" />}{view === 'workload' ? scoped.filter((t) => t.status !== 'DONE').length : rows.length} việc</span>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <Select value={filter.eventId} onChange={(e) => set({ eventId: e.target.value, phase: '' })} placeholder="Mọi sự kiện" aria-label="Sự kiện" options={stats.map((s) => ({ value: s.event.id, label: s.event.name }))} />
            <Select value={filter.person} onChange={(e) => set({ person: e.target.value })} placeholder="Mọi nhân viên" aria-label="Nhân viên" options={staff.map((u) => ({ value: u.id, label: u.full_name }))} />
            <Select value={filter.status} disabled={!!quick || view !== 'list'} onChange={(e) => set({ status: e.target.value })} aria-label="Trạng thái" options={[{ value: 'open', label: 'Chưa xong' }, ...COLUMNS.map((s) => ({ value: s, label: TASK_STATUS[s].label })), { value: 'all', label: 'Mọi trạng thái' }]} />
            <Select value={filter.priority} onChange={(e) => set({ priority: e.target.value })} placeholder="Mọi mức ưu tiên" aria-label="Ưu tiên" options={Object.entries(PRIORITY).map(([value, m]) => ({ value, label: `Ưu tiên: ${m.label}` }))} />
            <Select value={filter.phase} onChange={(e) => set({ phase: e.target.value })} placeholder="Mọi giai đoạn" aria-label="Giai đoạn" options={phases.map((p) => ({ value: p, label: p }))} />
            <SearchInput value={filter.query} onChange={(query) => set({ query })} placeholder="Tìm công việc…" className="sm:w-full" />
          </div>
        </div>
      </Card>

      {view === 'workload' ? (
        <WorkloadView tasks={scoped} staff={staff} onPick={(person) => { set({ person }); setQuick(''); setView('list') }} />
      ) : view === 'board' ? (
        <Board tasks={quick ? rows : scoped} eventName={eventName} names={(t) => t.assignee_ids.map((id) => userName(data, id))} onOpen={setOpenTask} />
      ) : (
        <Card>
          <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => setOpenTask(r.id)} rowClass={(r) => DUE_ROW[dueState(r)]} empty={{ title: 'Không có công việc phù hợp', description: 'Thử bỏ bớt điều kiện lọc.' }} columns={[
            { key: 'title', header: 'Công việc', sort: (r) => r.title, cell: (r) => (
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-medium text-slate-900">{r.flagged && <Flag className="size-3.5 fill-red-500 text-red-500" />}{r.title}</p>
                <p className="text-xs text-slate-500">{[!filter.eventId && eventName(r), r.phase_name].filter(Boolean).join(' · ')}</p>
              </div>
            ) },
            { key: 'due', header: 'Hạn', sort: (r) => r.due_date, cell: (r) => <DueTag task={r} /> },
            { key: 'who', header: 'Thực hiện', cell: (r) => <AvatarGroup names={r.assignee_ids.map((id) => userName(data, id))} />, hideOnMobile: true },
            { key: 'progress', header: 'Tiến độ', sort: (r) => r.progress, cell: (r) => <div className="w-24"><Progress value={r.progress} size="sm" showLabel tone={dueState(r) === 'overdue' ? 'red' : 'indigo'} /></div>, hideOnMobile: true },
            { key: 'priority', header: 'Ưu tiên', cell: (r) => <Badge tone={PRIORITY[r.priority].tone} dot={false}>{PRIORITY[r.priority].label}</Badge>, hideOnMobile: true },
            { key: 'status', header: 'Trạng thái', cell: (r) => <StatusBadge map={TASK_STATUS} value={r.status} /> },
          ]} />
        </Card>
      )}

      {view !== 'workload' && <details className="mt-6"><summary className="cursor-pointer text-sm font-semibold text-slate-700">Tổng hợp theo từng sự kiện</summary><div className="mt-4"><EventTaskOverview stats={stats} selected={filter.eventId} onSelect={(eventId) => set({ eventId, phase: '' })} /></div></details>}

      <TaskDrawer key={openTask ?? 'none'} taskId={openTask} onClose={() => setOpenTask(null)} />
    </>
  )
}

const LIMIT = 12

/** Cột theo trạng thái; việc quá hạn luôn lên đầu cột */
function Board({ tasks, eventName, names, onOpen }: { tasks: EventTask[]; eventName: (t: EventTask) => string | undefined; names: (t: EventTask) => string[]; onOpen: (id: string) => void }) {
  const [full, setFull] = useState<TaskStatus[]>([])
  if (!tasks.length) return <Card><EmptyState title="Không có công việc phù hợp" description="Thử bỏ bớt điều kiện lọc." /></Card>
  const rank = (t: EventTask) => ({ overdue: 0, soon: 1, normal: 2, done: 3 })[dueState(t)]
  return (
    <div className="scrollbar-thin -mx-4 flex items-start gap-3 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
      {COLUMNS.map((status) => {
        const list = tasks.filter((t) => t.status === status).sort((a, b) => rank(a) - rank(b) || a.due_date.localeCompare(b.due_date))
        const late = list.filter((t) => dueState(t) === 'overdue').length
        const shown = full.includes(status) ? list : list.slice(0, LIMIT)
        return (
          <section key={status} className="w-72 shrink-0 rounded-xl bg-slate-100/70 xl:w-auto xl:min-w-0 xl:flex-1">
            <header className="flex items-center gap-2 px-3 py-3">
              <span className={cn('size-2 rounded-full', toneClasses[TASK_STATUS[status].tone].dot)} /><h2 className="text-sm font-semibold text-slate-700">{TASK_STATUS[status].label}</h2>
              {late > 0 && <span className="shrink-0 rounded bg-red-600 px-1.5 text-[11px] font-semibold whitespace-nowrap text-white">{late} quá hạn</span>}
              <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-xs font-medium text-slate-600">{list.length}</span>
            </header>
            <div className="space-y-2 px-2 pb-3">
              {!list.length && <p className="rounded-lg border border-dashed border-slate-300 px-3 py-6 text-center text-xs text-slate-500">Trống</p>}
              {shown.map((t) => (
                <button key={t.id} type="button" onClick={() => onOpen(t.id)} className={cn('block w-full rounded-lg border border-slate-200 p-3 text-left transition hover:border-brand-300', dueState(t) === 'overdue' || dueState(t) === 'soon' ? DUE_ROW[dueState(t)] : 'bg-white')}>
                  <p className="text-sm leading-snug font-medium text-slate-900">{t.title}</p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">{eventName(t)}</p>
                  <div className="mt-2 flex items-center justify-between gap-2 text-xs"><DueTag task={t} /><AvatarGroup names={names(t)} max={2} /></div>
                </button>
              ))}
              {list.length > LIMIT && <Button size="sm" variant="ghost" className="w-full" onClick={() => setFull((f) => (f.includes(status) ? f.filter((s) => s !== status) : [...f, status]))}>{full.includes(status) ? 'Thu gọn' : `Xem thêm ${list.length - LIMIT} việc`}</Button>}
            </div>
          </section>
        )
      })}
    </div>
  )
}
