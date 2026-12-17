// Góp ý GVHD 17/12/2026: quản lý nhìn khối lượng công việc – ai đang quá tải, tuần nào dồn việc.
import { useMemo } from 'react'
import { Avatar, Card, EmptyState } from '../../components/ui/Card'
import { dueState } from '../../components/ui/DueTag'
import type { EventTask, User } from '../../types/models'
import { cn } from '../../utils/format'

const DAY = 86_400_000
const WEEKS = 5
const monday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime() }
const short = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })

/** Số việc đến hạn trong một tuần của một người: màu đậm dần theo khối lượng */
const heat = (n: number) => (n === 0 ? 'bg-slate-50 text-slate-400' : n <= 2 ? 'bg-brand-100 text-brand-900' : n <= 5 ? 'bg-brand-300 text-brand-950' : 'bg-brand-700 text-white')

export function WorkloadView({ tasks, staff, onPick }: { tasks: EventTask[]; staff: User[]; onPick: (userId: string) => void }) {
  const start = monday()
  const weeks = Array.from({ length: WEEKS }, (_, i) => ({ from: start + i * 7 * DAY, to: start + (i + 1) * 7 * DAY }))
  const rows = useMemo(() => staff.map((person) => {
    const open = tasks.filter((t) => t.status !== 'DONE' && t.assignee_ids.includes(person.id))
    const count = (from: number, to: number) => open.filter((t) => { const d = new Date(t.due_date).getTime(); return d >= from && d < to }).length
    return {
      person, open: open.length, overdue: open.filter((t) => dueState(t) === 'overdue').length, soon: open.filter((t) => dueState(t) === 'soon').length,
      weeks: weeks.map((w) => count(w.from, w.to)), later: count(start + WEEKS * 7 * DAY, Infinity),
    }
  }).filter((r) => r.open > 0).sort((a, b) => b.open - a.open), [tasks, staff]) // eslint-disable-line react-hooks/exhaustive-deps
  const unassigned = tasks.filter((t) => t.status !== 'DONE' && !t.assignee_ids.length).length
  if (!rows.length) return <Card><EmptyState title="Chưa có ai đang giữ việc" description="Khối lượng hiện ra khi công việc được giao cho nhân viên." /></Card>
  const max = Math.max(...rows.map((r) => r.open))
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div><h3 className="text-sm font-semibold text-slate-900">Khối lượng theo người và tuần</h3><p className="text-xs text-slate-500">Số việc chưa xong, xếp theo tuần đến hạn. Bấm vào một người để xem các việc đó.{unassigned > 0 && ` Còn ${unassigned} việc chưa giao ai.`}</p></div>
        <ul className="flex flex-wrap gap-2 text-xs text-slate-600">{[['1–2', heat(1)], ['3–5', heat(3)], ['Trên 5', heat(6)]].map(([label, tone]) => <li key={label} className="inline-flex items-center gap-1.5"><span className={cn('size-3.5 rounded', tone)} />{label} việc</li>)}</ul>
      </div>
      <div className="scrollbar-thin overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead><tr className="text-xs text-slate-500">
            <th className="px-5 py-2.5 text-left font-medium">Nhân viên</th><th className="w-52 px-3 py-2.5 text-left font-medium">Đang giữ</th>
            {weeks.map((w, i) => <th key={w.from} className={cn('w-20 px-1 py-2.5 text-center font-medium', i === 0 && 'text-brand-700')}>{i === 0 ? 'Tuần này' : `${short(w.from)}`}</th>)}
            <th className="w-20 px-1 py-2.5 pr-5 text-center font-medium">Sau đó</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.person.id} className="hover:bg-slate-50">
                <td className="px-5 py-2.5"><button type="button" onClick={() => onPick(r.person.id)} className="flex items-center gap-2.5 text-left font-medium text-slate-900 hover:text-brand-700 hover:underline"><Avatar name={r.person.full_name} size="sm" />{r.person.full_name}</button></td>
                <td className="px-3 py-2.5">
                  <div className="flex items-center gap-2"><div className="h-2 w-24 shrink-0 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-600" style={{ width: `${(r.open / max) * 100}%` }} /></div><b className="tabular-nums">{r.open}</b></div>
                  {(r.overdue > 0 || r.soon > 0) && <p className="mt-1 flex gap-1.5 text-[11px] font-semibold">{r.overdue > 0 && <span className="rounded bg-red-600 px-1.5 text-white">{r.overdue} quá hạn</span>}{r.soon > 0 && <span className="rounded bg-amber-400 px-1.5 text-amber-950">{r.soon} sắp hạn</span>}</p>}
                </td>
                {[...r.weeks, r.later].map((n, i) => <td key={i} className={cn('px-1 py-2', i === WEEKS && 'pr-5')}><span className={cn('flex h-9 items-center justify-center rounded-md font-semibold tabular-nums', heat(n))}>{n || '·'}</span></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
