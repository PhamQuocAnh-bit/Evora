import { useEffect, useState } from 'react'
import { Avatar, Card, CardHeader, Progress } from '../../../components/ui/Card'
import { eventApi } from '../../../data/api/endpoints'
import { isOverdue, userName } from '../../../data/selectors'
import { useStore } from '../../../data/store'
import type { EventRecord } from '../../../types/models'
import { cn } from '../../../utils/format'

/** Thống kê nhân viên tham gia sự kiện: số việc được giao, đang làm, chờ xác nhận, xong, trễ hạn, tiến độ trung bình */
export function EventStaffStats({ event }: { event: EventRecord }) {
  const { data, apiMode } = useStore()
  // Đội ngũ thật (event_members) – gồm cả người được Quản lý thêm vào nhưng chưa nhận việc
  const [roster, setRoster] = useState<{ user_id: string; project_role: string | null }[]>([])
  useEffect(() => {
    if (!apiMode) return
    let alive = true
    eventApi.team(event.id).then((list) => { if (alive) setRoster(list) }).catch(() => undefined)
    return () => { alive = false }
  }, [apiMode, event.id])

  const tasks = data.tasks.filter((t) => t.event_id === event.id)
  const ids = [...new Set([...roster.map((m) => m.user_id), ...tasks.flatMap((t) => t.assignee_ids)])]
    .filter((id) => id !== event.event_manager_id && id !== event.manager_id)
  const rows = ids.map((id) => {
    const mine = tasks.filter((t) => t.assignee_ids.includes(id))
    return {
      id,
      role: roster.find((m) => m.user_id === id)?.project_role ?? data.users.find((u) => u.id === id)?.title ?? 'Nhân viên thực hiện',
      total: mine.length,
      doing: mine.filter((t) => ['ASSIGNED', 'IN_PROGRESS', 'ISSUE'].includes(t.status)).length,
      review: mine.filter((t) => t.status === 'REVIEW').length,
      done: mine.filter((t) => t.status === 'DONE').length,
      overdue: mine.filter(isOverdue).length,
      progress: mine.length ? Math.round(mine.reduce((s, t) => s + t.progress, 0) / mine.length) : 0,
    }
  }).sort((a, b) => b.overdue - a.overdue || b.total - a.total)

  if (!rows.length) return null
  const totals = rows.reduce((s, r) => ({ total: s.total + r.total, done: s.done + r.done, overdue: s.overdue + r.overdue }), { total: 0, done: 0, overdue: 0 })
  return (
    <Card>
      <CardHeader title="Nhân viên tham gia" description={`${rows.length} người · ${totals.done}/${totals.total} lượt việc hoàn thành${totals.overdue ? ` · ${totals.overdue} trễ hạn` : ''}`} />
      <div className="overflow-x-auto">
        <table className="stack-table w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-y border-slate-100 text-left text-xs text-slate-500">
              <th className="px-5 py-2 font-medium">Nhân viên</th>
              <th className="px-3 py-2 text-center font-medium">Được giao</th>
              <th className="px-3 py-2 text-center font-medium">Đang làm</th>
              <th className="px-3 py-2 text-center font-medium">Chờ xác nhận</th>
              <th className="px-3 py-2 text-center font-medium">Hoàn thành</th>
              <th className="px-3 py-2 text-center font-medium">Trễ hạn</th>
              <th className="px-5 py-2 font-medium">Tiến độ TB</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="stack-main px-5 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <Avatar name={userName(data, r.id)} size="sm" />
                    <div className="min-w-0"><p className="truncate font-medium text-slate-900">{userName(data, r.id)}</p><p className="truncate text-xs text-slate-500">{r.role}</p></div>
                  </div>
                </td>
                <td className="px-3 py-2.5 text-center tabular-nums" data-label="Được giao">{r.total || <span className="text-slate-500">Chưa giao</span>}</td>
                <td className={cn('px-3 py-2.5 text-center tabular-nums', !r.doing && 'stack-hide')} data-label="Đang làm">{r.doing || '–'}</td>
                <td className={cn('px-3 py-2.5 text-center tabular-nums', !r.review && 'stack-hide')} data-label="Chờ xác nhận">{r.review ? <span className="font-semibold text-amber-700">{r.review}</span> : '–'}</td>
                <td className="px-3 py-2.5 text-center tabular-nums" data-label="Hoàn thành">{r.done ? <span className="font-semibold text-emerald-700">{r.done}</span> : '–'}</td>
                <td data-label="Trễ hạn" className={cn('px-3 py-2.5 text-center tabular-nums', r.overdue > 0 ? 'font-semibold text-red-600' : 'stack-hide')}>{r.overdue || '–'}</td>
                <td data-label="Tiến độ TB" className="px-5 py-2.5"><div className="w-28"><Progress value={r.progress} size="sm" showLabel tone={r.overdue ? 'red' : r.progress === 100 ? 'green' : 'indigo'} /></div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
