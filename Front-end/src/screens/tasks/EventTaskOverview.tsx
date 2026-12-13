import { Link } from 'react-router'
import { rowKeyProps } from '../../utils/rowKeyProps'
import { AlertTriangle, ArrowUpRight, Clock, Eye } from 'lucide-react'
import { StatusBadge } from '../../components/ui/Badge'
import { Card, Progress } from '../../components/ui/Card'
import { EVENT_STATUS } from '../../constants/status'
import { isOverdue, userName } from '../../data/selectors'
import { useStore } from '../../data/store'
import type { EventRecord, EventTask } from '../../types/models'
import { cn, date } from '../../utils/format'

export interface EventTaskStat {
  event: EventRecord
  total: number
  done: number
  doing: number
  review: number
  issue: number
  overdue: number
  progress: number
}

/** Thống kê công việc theo từng sự kiện (sự kiện có vấn đề / trễ hạn lên đầu) */
export function eventTaskStats(events: EventRecord[], tasks: EventTask[]): EventTaskStat[] {
  return events
    .map((event) => {
      const list = tasks.filter((t) => t.event_id === event.id)
      return {
        event,
        total: list.length,
        done: list.filter((t) => t.status === 'DONE').length,
        doing: list.filter((t) => ['ASSIGNED', 'IN_PROGRESS'].includes(t.status)).length,
        review: list.filter((t) => t.status === 'REVIEW').length,
        issue: list.filter((t) => t.status === 'ISSUE').length,
        overdue: list.filter(isOverdue).length,
        progress: list.length ? Math.round(list.reduce((s, t) => s + t.progress, 0) / list.length) : 0,
      }
    })
    .filter((s) => s.total > 0)
    .sort((a, b) => b.issue + b.overdue - (a.issue + a.overdue) || a.event.start_time.localeCompare(b.event.start_time))
}

/** Admin / Quản lý: theo dõi công việc theo từng sự kiện – bấm một sự kiện để lọc danh sách công việc bên dưới */
export function EventTaskOverview({ stats, selected, onSelect }: { stats: EventTaskStat[]; selected: string; onSelect: (eventId: string) => void }) {
  const { data } = useStore()
  if (!stats.length) return null
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
        <h3 className="text-sm font-semibold text-slate-900">Theo dõi theo sự kiện</h3>
        {selected && <button type="button" onClick={() => onSelect('')} className="text-xs font-medium text-brand-600 hover:underline">Xem tất cả sự kiện</button>}
      </div>
      <div className="overflow-x-auto">
        <table className="stack-table w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
              <th className="px-5 py-2 font-medium">Sự kiện</th>
              <th className="px-3 py-2 font-medium">QLSK phụ trách</th>
              <th className="px-3 py-2 font-medium">Tiến độ</th>
              <th className="px-3 py-2 text-center font-medium">Xong</th>
              <th className="px-3 py-2 text-center font-medium">Đang làm</th>
              <th className="px-3 py-2 text-center font-medium">Chờ xác nhận</th>
              <th className="px-3 py-2 text-center font-medium">Vấn đề / trễ</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {stats.map((s) => {
              const on = selected === s.event.id
              return (
                <tr key={s.event.id} onClick={() => onSelect(on ? '' : s.event.id)} {...rowKeyProps(() => onSelect(on ? '' : s.event.id))} className={cn('cursor-pointer transition hover:bg-slate-50', on && 'bg-brand-50/60 hover:bg-brand-50')}>
                  <td className="stack-main px-5 py-2.5">
                    <p className="flex items-center gap-2 font-medium text-slate-900">{on && <Eye className="size-3.5 text-brand-600" />}{s.event.name}</p>
                    <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">{s.event.event_code} · {date(s.event.start_time)} <StatusBadge map={EVENT_STATUS} value={s.event.status} /></p>
                  </td>
                  <td data-label="QLSK phụ trách" className="px-3 py-2.5 text-slate-700">{userName(data, s.event.event_manager_id)}</td>
                  <td data-label="Tiến độ" className="px-3 py-2.5"><div className="w-28"><Progress value={s.progress} size="sm" showLabel tone={s.issue || s.overdue ? 'amber' : 'green'} /></div></td>
                  <td className="px-3 py-2.5 text-center tabular-nums text-slate-700" data-label="Xong">{s.done}/{s.total}</td>
                  <td className={cn('px-3 py-2.5 text-center tabular-nums text-slate-700', !s.doing && 'stack-hide')} data-label="Đang làm">{s.doing || '–'}</td>
                  <td className={cn('px-3 py-2.5 text-center tabular-nums', !s.review && 'stack-hide')} data-label="Chờ xác nhận">{s.review ? <span className="font-semibold text-amber-700">{s.review}</span> : '–'}</td>
                  <td data-label="Vấn đề / trễ" className={cn('px-3 py-2.5 text-center', !(s.issue + s.overdue) && 'stack-hide')}>
                    {s.issue + s.overdue ? (
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-red-600">
                        {!!s.issue && <span className="inline-flex items-center gap-0.5"><AlertTriangle className="size-3.5" />{s.issue}</span>}
                        {!!s.overdue && <span className="inline-flex items-center gap-0.5"><Clock className="size-3.5" />{s.overdue}</span>}
                      </span>
                    ) : <span className="text-slate-500">–</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <Link to={`/app/events/${s.event.id}?tab=tasks`} onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline">Mở sự kiện<ArrowUpRight className="size-3.5" /></Link>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
