// GĐ6 – góp ý GVHD 16/11/2026: người quản lý tổng quát theo dõi trên LỊCH các sự kiện đang tiếp nhận / thực hiện để sắp xếp thời gian,
// nhân sự (cảnh báo ngày dày lịch, một QLSK phụ trách 2 sự kiện cùng ngày); các sự kiện đã lên kế hoạch hiển thị dạng GANTT
// (giai đoạn kế hoạch, tiến độ, hôm nay). Quản lý thấy toàn bộ, QLSK thấy sự kiện mình phụ trách (máy chủ lọc).
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, GanttChartSquare, Inbox } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Badge, StatusBadge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card, CardHeader, EmptyState } from '../../components/ui/Card'
import { Checkbox, Segmented, Select } from '../../components/ui/Form'
import { EVENT_STATUS, REQUEST_STATUS } from '../../constants/status'
import { mapEventStatus, mapRequestStatus } from '../../data/api/mapping'
import { opsApi } from '../../data/api/operations'
import { userName } from '../../data/selectors'
import { useStore } from '../../data/store'
import type { EventStatus, RequestStatus } from '../../types/models'
import { cn, date } from '../../utils/format'

interface Row {
  id: string; code: string; name: string; type: string; status: EventStatus; start: Date; end: Date; created: Date
  manager: string; guests: number; location: string; progress: number; tasks: [number, number]
  phases: { name: string; start: Date | null; end: Date | null }[]
}
interface Pending { id: string; type: string; name: string; date: Date; guests: number; status: RequestStatus; manager?: string }

const DAY = 86400000
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const sameDay = (a: Date, b: Date) => startOfDay(a).getTime() === startOfDay(b).getTime()
const OPEN_REQUESTS: RequestStatus[] = ['NEW', 'RECEIVED', 'CONSULTING', 'QUALIFIED', 'EVALUATING', 'AWAITING_CUSTOMER_UPDATE', 'EVALUATED', 'QUOTED', 'AWAITING_APPROVAL', 'APPROVED']
const COLORS = ['bg-brand-700', 'bg-emerald-700', 'bg-amber-700', 'bg-rose-700', 'bg-sky-700', 'bg-violet-700', 'bg-teal-700', 'bg-orange-700']
const colorOf = (id: string) => COLORS[[...id].reduce((s, c) => s + c.charCodeAt(0), 0) % COLORS.length]

function useSchedule(from: Date, to: Date) {
  const { data, apiMode } = useStore()
  const [api, setApi] = useState<{ rows: Row[]; pending: Pending[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const key = `${from.toISOString()}|${to.toISOString()}`
  useEffect(() => {
    if (!apiMode) return
    opsApi.schedule(from.toISOString(), to.toISOString()).then((s) => {
      setError(null)
      setApi({
        rows: s.events.map((e) => ({
          id: e.id, code: e.event_code, name: e.name, type: e.event_type, status: mapEventStatus(e.status),
          start: new Date(e.start_time ?? e.created_at), end: new Date(e.end_time ?? e.start_time ?? e.created_at), created: new Date(e.created_at),
          manager: e.event_manager_id, guests: e.guest_count ?? 0, location: e.location ?? '', progress: e.progress, tasks: [e.task_done, e.task_total],
          phases: e.phases.map((p) => ({ name: p.name, start: p.planned_start_at ? new Date(p.planned_start_at) : null, end: p.planned_end_at ? new Date(p.planned_end_at) : null })),
        })),
        pending: s.requests.filter((r) => r.expected_start_time).map((r) => ({ id: r.id, type: r.event_type, name: r.requester_name, date: new Date(r.expected_start_time!), guests: r.guest_count ?? 0, status: mapRequestStatus(r.status), manager: r.assigned_manager_id ?? undefined })),
      })
    }).catch((e) => setError((e as Error).message))
  }, [apiMode, key]) // eslint-disable-line react-hooks/exhaustive-deps
  // Chế độ demo: dựng từ dữ liệu trong trình duyệt
  const demo = useMemo(() => apiMode ? null : {
    rows: data.events.filter((e) => e.status !== 'CANCELLED').map((e) => {
      const tasks = data.tasks.filter((t) => t.event_id === e.id)
      return {
        id: e.id, code: e.event_code, name: e.name, type: e.event_type, status: e.status, start: new Date(e.start_time), end: new Date(e.end_time ?? e.start_time),
        created: new Date(e.created_at ?? new Date(new Date(e.start_time).getTime() - 30 * DAY).toISOString()), manager: e.event_manager_id, guests: e.guest_count, location: e.location,
        progress: tasks.length ? Math.round(tasks.reduce((s, t) => s + t.progress, 0) / tasks.length) : 0, tasks: [tasks.filter((t) => t.status === 'DONE').length, tasks.length] as [number, number], phases: [],
      }
    }),
    pending: data.requests.filter((r) => OPEN_REQUESTS.includes(r.status)).map((r) => ({ id: r.id, type: r.event_type, name: r.requester_name, date: new Date(r.expected_start_time), guests: r.guest_count, status: r.status, manager: r.assigned_manager_id })),
  }, [apiMode, data])
  return { ...(apiMode ? api : demo) ?? { rows: null as Row[] | null, pending: [] as Pending[] }, error }
}

export function SchedulePage() {
  const { data } = useStore()
  const [view, setView] = useState<'calendar' | 'gantt'>('calendar')
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [weeks, setWeeks] = useState('12')
  const [manager, setManager] = useState('')
  const [showPending, setShowPending] = useState(true)
  // Lịch tháng: lấy rộng 1 tháng trước / sau để thấy sự kiện dài ngày; Gantt: từ 2 tuần trước tới N tuần sau
  const today = startOfDay(new Date())
  const ganttFrom = new Date(today.getTime() - 14 * DAY - ((today.getDay() + 6) % 7) * DAY)
  const ganttTo = new Date(ganttFrom.getTime() + Number(weeks) * 7 * DAY)
  const from = view === 'calendar' ? new Date(month.getFullYear(), month.getMonth() - 1, 1) : ganttFrom
  const to = view === 'calendar' ? new Date(month.getFullYear(), month.getMonth() + 2, 1) : ganttTo
  const { rows, pending, error } = useSchedule(from, to)

  const managers = [...new Set((rows ?? []).map((r) => r.manager))]
  const shown = (rows ?? []).filter((r) => !manager || r.manager === manager)
  const shownPending = showPending ? pending.filter((p) => !manager || p.manager === manager) : []

  return (
    <>
      <PageHeader title="Lịch & Gantt sự kiện" description="Theo dõi các sự kiện đang tiếp nhận / thực hiện trên lịch để sắp xếp thời gian, nhân sự; xem tiến độ kế hoạch dạng Gantt."
        actions={<Segmented value={view} onChange={setView} options={[{ value: 'calendar', label: 'Lịch tháng' }, { value: 'gantt', label: 'Gantt kế hoạch' }]} />} />
      <Card className="mb-4 flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
        {view === 'calendar' ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" aria-label="Tháng trước" icon={<ChevronLeft className="size-4" />} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><span className="hidden sm:inline">Trước</span></Button>
            <span className="min-w-28 text-center sm:min-w-36 text-sm font-semibold text-slate-900">Tháng {month.getMonth() + 1}/{month.getFullYear()}</span>
            <Button size="sm" variant="secondary" aria-label="Tháng sau" iconRight={<ChevronRight className="size-4" />} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><span className="hidden sm:inline">Sau</span></Button>
            <Button size="sm" variant="ghost" onClick={() => setMonth(new Date(today.getFullYear(), today.getMonth(), 1))}>Hôm nay</Button>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-sm"><span className="text-slate-600">Khung thời gian</span><div className="w-36"><Select value={weeks} onChange={(e) => setWeeks(e.target.value)} options={[{ value: '8', label: '8 tuần' }, { value: '12', label: '12 tuần' }, { value: '20', label: '20 tuần' }]} /></div></div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Checkbox label="Hiện hồ sơ đang tiếp nhận" checked={showPending} onChange={setShowPending} />
          <div className="w-full sm:w-52"><Select value={manager} onChange={(e) => setManager(e.target.value)} placeholder="Mọi Quản lý sự kiện" aria-label="Lọc: mọi quản lý sự kiện" options={managers.map((id) => ({ value: id, label: userName(data, id) }))} /></div>
        </div>
      </Card>
      {error && <Card className="mb-4 p-4 text-sm text-red-600">{error}</Card>}
      {!rows ? <p className="py-16 text-center text-sm text-slate-500">Đang tải lịch…</p>
        : view === 'calendar' ? <MonthCalendar month={month} rows={shown} pending={shownPending} />
        : <Gantt from={ganttFrom} to={ganttTo} rows={shown} pending={shownPending} />}
    </>
  )
}

// ------------------------------------------------------------------ Lịch tháng
function MonthCalendar({ month, rows, pending }: { month: Date; rows: Row[]; pending: Pending[] }) {
  const { data } = useStore()
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const gridStart = new Date(first.getTime() - ((first.getDay() + 6) % 7) * DAY)
  const days = Array.from({ length: 42 }, (_, i) => new Date(gridStart.getTime() + i * DAY))
  const covers = (r: Row, d: Date) => startOfDay(r.start) <= d && d <= startOfDay(r.end)
  const today = startOfDay(new Date())
  const [allUpcoming, setAllUpcoming] = useState(false)
  const upcoming = rows.filter((r) => r.end >= today && r.start.getTime() - today.getTime() <= 45 * DAY).sort((a, b) => a.start.getTime() - b.start.getTime())
  const conflicts = days.filter((d) => {
    const list = rows.filter((r) => covers(r, d))
    return list.length !== new Set(list.map((r) => r.manager)).size
  })

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      <Card className="overflow-hidden">
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-semibold text-slate-500">
          {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d) => <div key={d} className="py-2">{d}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const events = rows.filter((r) => covers(r, d))
            const reqs = pending.filter((p) => sameDay(p.date, d))
            const clash = conflicts.some((c) => sameDay(c, d))
            const inMonth = d.getMonth() === month.getMonth()
            return (
              <div key={d.toISOString()} className={cn('min-h-28 border-r border-b border-slate-100 p-1.5 text-xs', !inMonth && 'bg-slate-50/70 text-slate-500', events.length >= 2 && 'bg-amber-50/70', clash && 'ring-2 ring-red-300 ring-inset')}>
                <div className="mb-1 flex items-center justify-between">
                  <span className={cn('inline-flex size-6 items-center justify-center rounded-full font-medium', sameDay(d, today) && 'bg-brand-600 text-white')}>{d.getDate()}</span>
                  {clash && <span title="Một Quản lý sự kiện phụ trách nhiều sự kiện trong ngày"><AlertTriangle className="size-3.5 text-red-500" /></span>}
                </div>
                <div className="space-y-1">
                  {events.slice(0, 3).map((r) => (
                    <Link key={r.id} to={`/app/events/${r.id}`} title={`${r.name} – ${userName(data, r.manager)}`} className={cn('block truncate rounded px-1.5 py-0.5 text-[11px] font-medium text-white', colorOf(r.id), !sameDay(r.start, d) && 'opacity-90')}>{r.name}</Link>
                  ))}
                  {events.length > 3 && <p className="text-[11px] text-slate-500">+{events.length - 3} sự kiện</p>}
                  {reqs.map((p) => (
                    <Link key={p.id} to={`/app/requests/${p.id}`} title={`Hồ sơ đang tiếp nhận: ${p.type} – ${p.name}`} className="block truncate rounded border border-dashed border-slate-400 px-1.5 py-0.5 text-[11px] text-slate-600">{p.type}</Link>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-4 border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1"><span className="h-3 w-5 rounded bg-brand-500" />Sự kiện</span>
          <span className="inline-flex items-center gap-1"><span className="h-3 w-5 rounded border border-dashed border-slate-400" />Hồ sơ đang tiếp nhận (ngày dự kiến)</span>
          <span className="inline-flex items-center gap-1"><span className="h-3 w-5 rounded bg-amber-100" />Ngày có ≥ 2 sự kiện</span>
          <span className="inline-flex items-center gap-1"><span className="h-3 w-5 rounded ring-2 ring-red-300" />Trùng lịch Quản lý sự kiện</span>
        </div>
      </Card>
      <div className="space-y-4">
        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><CalendarDays className="size-4 text-brand-600" />Sắp diễn ra (45 ngày)</span>} />
          {!upcoming.length ? <EmptyState title="Không có sự kiện" /> : (
            <ul className="divide-y divide-slate-100">
              {(allUpcoming ? upcoming : upcoming.slice(0, 6)).map((r) => (
                <li key={r.id} className="px-4 py-3 text-sm">
                  <Link to={`/app/events/${r.id}`} className="font-medium text-slate-900 hover:text-brand-700">{r.name}</Link>
                  <p className="text-xs text-slate-500">{date(r.start.toISOString())} · {userName(data, r.manager)} · {r.guests} khách</p>
                  <div className="mt-1 flex items-center gap-2"><StatusBadge map={EVENT_STATUS} value={r.status} /><span className="text-xs text-slate-500">{r.tasks[0]}/{r.tasks[1]} việc · {r.progress}%</span></div>
                </li>
              ))}
            </ul>
          )}
          {upcoming.length > 6 && <button type="button" onClick={() => setAllUpcoming(!allUpcoming)} className="w-full border-t border-slate-100 px-4 py-3 text-sm font-medium text-brand-600 hover:bg-slate-50">{allUpcoming ? 'Thu gọn' : `Xem tất cả ${upcoming.length} sự kiện`}</button>}
        </Card>
        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><Inbox className="size-4 text-brand-600" />Hồ sơ đang tiếp nhận</span>} description="Chưa thành sự kiện – dự kiến chiếm lịch" />
          {!pending.length ? <EmptyState title="Không có hồ sơ" /> : (
            <ul className="divide-y divide-slate-100">
              {[...pending].sort((a, b) => a.date.getTime() - b.date.getTime()).map((p) => {
                const busy = rows.filter((r) => startOfDay(r.start) <= startOfDay(p.date) && startOfDay(p.date) <= startOfDay(r.end)).length
                return (
                  <li key={p.id} className="px-4 py-3 text-sm">
                    <Link to={`/app/requests/${p.id}`} className="font-medium text-slate-900 hover:text-brand-700">{p.type} – {p.name}</Link>
                    <p className="text-xs text-slate-500">{date(p.date.toISOString())} · {p.guests} khách</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2"><StatusBadge map={REQUEST_STATUS} value={p.status} />{busy > 0 && <Badge tone="amber" dot={false}>Trùng ngày {busy} sự kiện</Badge>}</div>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ Gantt
function Gantt({ from, to, rows, pending }: { from: Date; to: Date; rows: Row[]; pending: Pending[] }) {
  const { data } = useStore()
  const span = to.getTime() - from.getTime()
  const x = (d: Date) => Math.max(0, Math.min(100, ((d.getTime() - from.getTime()) / span) * 100))
  const weeks = Math.round(span / (7 * DAY))
  const today = new Date()
  const planned = rows.filter((r) => r.status !== 'WAITING_PLAN' || r.phases.length).sort((a, b) => a.start.getTime() - b.start.getTime())
  const waiting = rows.filter((r) => r.status === 'WAITING_PLAN' && !r.phases.length)
  if (!planned.length && !pending.length) return <Card><EmptyState icon={<GanttChartSquare className="size-6" />} title="Chưa có sự kiện đã lên kế hoạch trong khoảng này" /></Card>
  const bar = (start: Date, end: Date) => ({ left: `${x(start)}%`, width: `${Math.max(0.6, x(end) - x(start))}%` })

  return (
    <Card className="overflow-hidden">
      <div className="scrollbar-thin overflow-x-auto">
        <div className="min-w-[700px] sm:min-w-[960px]">
          <div className="grid grid-cols-[150px_minmax(0,1fr)] sm:grid-cols-[260px_minmax(0,1fr)] [&>:first-child]:sticky [&>:first-child]:left-0 [&>:first-child]:z-10 [&>:first-child]:bg-white border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
            <div className="px-4 py-2 font-semibold">Sự kiện · QLSK</div>
            <div className="relative h-8">
              {Array.from({ length: weeks }, (_, i) => new Date(from.getTime() + i * 7 * DAY)).map((w) => (
                <span key={w.toISOString()} className="absolute top-0 h-full border-l border-slate-200 pt-2 pl-1" style={{ left: `${x(w)}%` }}>{w.getDate()}/{w.getMonth() + 1}</span>
              ))}
            </div>
          </div>
          {planned.map((r) => {
            const phases = r.phases.filter((p) => p.start && p.end)
            const prepStart = phases.length ? new Date(Math.min(...phases.map((p) => p.start!.getTime()))) : r.created
            const lastEnd = phases.length ? new Date(Math.max(...phases.map((p) => p.end!.getTime()), r.end.getTime())) : new Date(r.end.getTime() + DAY)
            return (
              <div key={r.id} className="grid grid-cols-[150px_minmax(0,1fr)] sm:grid-cols-[260px_minmax(0,1fr)] [&>:first-child]:sticky [&>:first-child]:left-0 [&>:first-child]:z-10 [&>:first-child]:bg-white border-b border-slate-100 text-xs hover:bg-slate-50/60">
                <div className="px-4 py-2.5">
                  <Link to={`/app/events/${r.id}?tab=tasks`} className="block truncate font-medium text-slate-900 hover:text-brand-700">{r.name}</Link>
                  <p className="truncate text-[11px] text-slate-500">{userName(data, r.manager)} · {r.progress}% · {r.tasks[0]}/{r.tasks[1]} việc</p>
                  <div className="mt-1 flex gap-1"><StatusBadge map={EVENT_STATUS} value={r.status} /></div>
                </div>
                <div className="relative h-16">
                  {Array.from({ length: weeks }, (_, i) => <span key={i} className="absolute inset-y-0 border-l border-slate-100" style={{ left: `${(i / weeks) * 100}%` }} />)}
                  {/* Chuẩn bị (từ khi nhận / bắt đầu giai đoạn đầu) → ngày tổ chức; phần đã làm theo tiến độ */}
                  <div className="absolute top-3 h-3 overflow-hidden rounded-full bg-slate-200" style={bar(prepStart, r.start)} title={`Chuẩn bị: ${date(prepStart.toISOString())} → ${date(r.start.toISOString())}`}>
                    <div className={cn('h-full', colorOf(r.id))} style={{ width: `${r.progress}%` }} />
                  </div>
                  <div className={cn('absolute top-2 h-5 rounded', colorOf(r.id))} style={bar(r.start, new Date(Math.max(r.end.getTime(), r.start.getTime() + DAY / 2)))} title={`Tổ chức: ${date(r.start.toISOString())}`} />
                  {lastEnd > r.end && <div className="absolute top-3 h-3 rounded-full bg-slate-300/70" style={bar(r.end, lastEnd)} title="Sau sự kiện: nghiệm thu, quyết toán" />}
                  {/* Giai đoạn kế hoạch */}
                  {phases.map((p, i) => <div key={i} className="absolute top-8 h-2 rounded bg-brand-200 ring-1 ring-white" style={bar(p.start!, p.end!)} title={`${p.name}: ${date(p.start!.toISOString())} → ${date(p.end!.toISOString())}`} />)}
                  <span className="absolute inset-y-0 w-0.5 bg-red-500/70" style={{ left: `${x(today)}%` }} title="Hôm nay" />
                </div>
              </div>
            )
          })}
          {pending.length > 0 && (
            <div className="grid grid-cols-[150px_minmax(0,1fr)] sm:grid-cols-[260px_minmax(0,1fr)] [&>:first-child]:sticky [&>:first-child]:left-0 [&>:first-child]:z-10 [&>:first-child]:bg-white border-b border-slate-100 bg-slate-50/40 text-xs">
              <div className="px-4 py-2.5"><p className="font-medium text-slate-700">Hồ sơ đang tiếp nhận</p><p className="text-[11px] text-slate-500">{pending.length} hồ sơ – ngày dự kiến</p></div>
              <div className="relative h-12">
                {pending.map((p) => <Link key={p.id} to={`/app/requests/${p.id}`} className="absolute top-3 size-4 -translate-x-1/2 rounded-full border-2 border-dashed border-slate-500 bg-white" style={{ left: `${x(p.date)}%` }} title={`${p.type} – ${p.name} (${date(p.date.toISOString())})`} />)}
                <span className="absolute inset-y-0 w-0.5 bg-red-500/70" style={{ left: `${x(today)}%` }} />
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-4 border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500">
        <span>▬ mảnh = chuẩn bị (phần màu = tiến độ)</span><span>█ = ngày tổ chức</span><span className="text-brand-600">▬ = giai đoạn kế hoạch</span><span className="text-red-600">| hôm nay</span>
        {waiting.length > 0 && <span>{waiting.length} sự kiện chưa lập kế hoạch (xem ở Lịch tháng)</span>}
      </div>
    </Card>
  )
}
