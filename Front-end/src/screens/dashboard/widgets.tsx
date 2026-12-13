import { Link } from 'react-router'
import { ArrowRight, CalendarDays, MapPin } from 'lucide-react'
import { StatusBadge } from '../../components/ui/Badge'
import { Avatar, Card, CardHeader, EmptyState, Progress } from '../../components/ui/Card'
import { EVENT_STATUS, PRIORITY, TASK_STATUS } from '../../constants/status'
import { eventProgress, isOverdue, userName } from '../../data/selectors'
import { useStore } from '../../data/store'
import type { ActivityLog, AppData, EventRecord, EventTask } from '../../types/models'
import { cn, date, daysUntil, relative } from '../../utils/format'

const ENTITY_LINK: Record<ActivityLog['entity_type'], (id: string, data: AppData) => string> = {
  EVENT_REQUEST: (id) => `/app/requests/${id}`,
  QUOTATION: (id) => `/app/quotations/${id}`,
  EVENT: (id) => `/app/events/${id}`,
  TASK: (id, data) => `/app/events/${data.tasks.find((t) => t.id === id)?.event_id ?? ''}?tab=tasks`,
  USER: () => '/app/admin/users',
}

export function ActivityFeed({ items, title = 'Hoạt động gần đây', limit = 6 }: { items: ActivityLog[]; title?: string; limit?: number }) {
  const { data } = useStore()
  return (
    <Card>
      <CardHeader title={title} />
      {!items.length ? <EmptyState title="Chưa có hoạt động" /> : (
        <ul className="px-5 py-4">
          {items.slice(0, limit).map((item, index) => (
            <li key={item.id} className="relative flex gap-3 pb-5 last:pb-0">
              {index < Math.min(items.length, limit) - 1 && <span className="absolute top-8 bottom-0 left-[13px] w-px bg-slate-200" />}
              <Avatar name={userName(data, item.actor_id)} size="xs" className="mt-0.5 size-7" />
              <div className="min-w-0 text-sm">
                <p className="text-slate-700">
                  <b className="font-medium text-slate-900">{userName(data, item.actor_id)}</b> {item.action.toLowerCase()}
                </p>
                <Link to={ENTITY_LINK[item.entity_type](item.entity_id, data)} className="mt-0.5 block truncate text-xs text-brand-600 hover:underline">
                  {describeEntity(data, item)}
                </Link>
                <p className="mt-0.5 text-xs text-slate-500">{relative(item.created_at)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function describeEntity(data: AppData, item: ActivityLog) {
  switch (item.entity_type) {
    case 'EVENT_REQUEST': return data.requests.find((r) => r.id === item.entity_id)?.code ?? 'Yêu cầu'
    case 'QUOTATION': return data.quotations.find((q) => q.id === item.entity_id)?.quotation_code ?? 'Báo giá'
    case 'EVENT': return data.events.find((e) => e.id === item.entity_id)?.name ?? 'Sự kiện'
    case 'TASK': return data.tasks.find((t) => t.id === item.entity_id)?.title ?? 'Công việc'
    case 'USER': return data.users.find((u) => u.id === item.entity_id)?.email ?? 'Tài khoản'
  }
}

export function EventProgressList({ events, title = 'Sự kiện đang triển khai', limit = 6 }: { events: EventRecord[]; title?: string; limit?: number }) {
  const { data } = useStore()
  // Sự kiện gần ngày tổ chức nhất lên trước; Dashboard chỉ hiện vài mục, còn lại xem ở danh sách sự kiện
  const shown = [...events].sort((a, b) => a.start_time.localeCompare(b.start_time)).slice(0, limit)
  return (
    <Card>
      <CardHeader title={title} description={events.length > shown.length ? `${shown.length} / ${events.length} sự kiện gần nhất` : undefined} action={<Link to="/app/events" className="text-xs font-medium text-brand-600 hover:text-brand-700">Xem tất cả{events.length > shown.length ? ` (${events.length})` : ''}</Link>} />
      {!events.length ? <EmptyState title="Không có sự kiện" description="Các sự kiện bạn tham gia sẽ hiển thị tại đây." /> : (
        <ul className="divide-y divide-slate-100">
          {shown.map((event) => {
            const tasks = data.tasks.filter((task) => task.event_id === event.id)
            const remain = daysUntil(event.start_time)
            return (
              <li key={event.id}>
                <Link to={`/app/events/${event.id}`} className="flex items-center gap-4 px-5 py-4 transition hover:bg-slate-50">
                  <img src={event.cover} alt="" className="size-14 shrink-0 rounded-lg object-cover" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="max-w-full min-w-0 truncate text-sm font-semibold text-slate-900">{event.name}</p>
                      <StatusBadge map={EVENT_STATUS} value={event.status} />
                    </div>
                    <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1"><CalendarDays className="size-3.5" />{date(event.start_time)}{remain >= 0 && event.status !== 'COMPLETED' && <b className="ml-1 text-slate-700">· còn {remain} ngày</b>}</span>
                      <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{event.location}</span>
                    </p>
                    <div className="mt-2.5 max-w-sm"><Progress value={eventProgress(tasks)} size="sm" showLabel tone={event.status === 'COMPLETED' ? 'green' : 'indigo'} /></div>
                  </div>
                  <ArrowRight className="hidden size-4 text-slate-300 sm:block" />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

export function TaskQueue({ tasks, title, emptyText, linkFor }: { tasks: EventTask[]; title: string; emptyText: string; linkFor?: (task: EventTask) => string }) {
  const { data } = useStore()
  return (
    <Card>
      <CardHeader title={title} description={`${tasks.length} công việc`} />
      {!tasks.length ? <EmptyState title={emptyText} /> : (
        <ul className="divide-y divide-slate-100">
          {tasks.slice(0, 6).map((task) => {
            const event = data.events.find((item) => item.id === task.event_id)
            const overdue = isOverdue(task)
            return (
              <li key={task.id}>
                <Link to={linkFor ? linkFor(task) : `/app/events/${task.event_id}?tab=tasks`} className="flex items-center gap-3 px-5 py-3 transition hover:bg-slate-50">
                  <span className={cn('size-2 shrink-0 rounded-full', task.priority === 'HIGH' ? 'bg-red-500' : task.priority === 'MEDIUM' ? 'bg-amber-500' : 'bg-slate-300')} title={`Ưu tiên ${PRIORITY[task.priority].label}`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{task.title}</p>
                    <p className="mt-0.5 truncate text-xs text-slate-500">{event?.name} · <span className={cn(overdue && 'font-semibold text-red-600')}>Hạn {date(task.due_date)}{overdue && ' (trễ hạn)'}</span></p>
                  </div>
                  <StatusBadge map={TASK_STATUS} value={task.status} />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

/** Gom số liệu 6 tháng gần nhất cho biểu đồ cột */
export function monthlySeries(data: AppData) {
  const now = new Date()
  return Array.from({ length: 6 }, (_, index) => {
    const month = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1)
    const same = (value: string) => {
      const d = new Date(value)
      return d.getMonth() === month.getMonth() && d.getFullYear() === month.getFullYear()
    }
    return {
      label: `T${month.getMonth() + 1}`,
      values: [
        data.requests.filter((item) => same(item.created_at)).length,
        data.quotations.filter((item) => same(item.created_at)).length,
        data.events.filter((item) => same(item.created_at)).length,
      ],
    }
  })
}

export function Greeting({ name }: { name: string }) {
  const hour = new Date().getHours()
  const text = hour < 11 ? 'Chào buổi sáng' : hour < 14 ? 'Chào buổi trưa' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'
  return <>{text}, {name.split(' ').at(-1)}</>
}
