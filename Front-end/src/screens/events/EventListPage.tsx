import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { CalendarDays, ChevronRight, LayoutGrid, List, MapPin, Users } from 'lucide-react'
import { can, PERM } from '../../app/permissions'
import { PageHeader } from '../../components/layout/PageHeader'
import { StatusBadge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Avatar, Card, EmptyState, Progress } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { SearchInput, Segmented } from '../../components/ui/Form'
import { EVENT_STATUS } from '../../constants/status'
import { eventProgress, userName, visibleEvents } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { EventRecord } from '../../types/models'
import { cn, compactMoney, date, daysUntil, normalize } from '../../utils/format'
import { EventHubPage } from './EventHubPage'

const CARD_STEP = 12
type Filter = 'active' | 'upcoming' | 'completed' | 'all'
const FILTERS: Record<Filter, { label: string; match: (e: EventRecord) => boolean }> = {
  active: { label: 'Đang triển khai', match: (e) => ['PLANNING', 'PLAN_REVIEW', 'ASSIGNED', 'STAFFED', 'IN_PROGRESS', 'PAUSED'].includes(e.status) },
  upcoming: { label: 'Chờ lập kế hoạch', match: (e) => e.status === 'WAITING_PLAN' },
  completed: { label: 'Đã kết thúc', match: (e) => ['COMPLETED', 'CANCELLED'].includes(e.status) },
  all: { label: 'Tất cả', match: () => true },
}

/** Người xem được hồ sơ yêu cầu thấy cả vòng đời sự kiện; nhân viên chỉ thấy sự kiện mình tham gia */
export function EventListPage() {
  return can(useCurrentUser(), PERM.REQUEST_VIEW_ALL) ? <EventHubPage /> : <JoinedEventsPage />
}

function JoinedEventsPage() {
  const { data, apiMode } = useStore()
  const user = useCurrentUser()
  const navigate = useNavigate()
  // UC-08: QLSK phụ trách sự kiện Mới → vào thẳng tab Kế hoạch
  const needsPlan = (e: EventRecord) => apiMode && e.status === 'WAITING_PLAN' && e.event_manager_id === user.id && can(user, PERM.EVENT_MANAGE)
  const eventLink = (e: EventRecord) => `/app/events/${e.id}${needsPlan(e) ? '?tab=plan' : ''}`
  const [view, setView] = useState<'grid' | 'table'>('grid')
  const [query, setQuery] = useState('')

  const scoped = visibleEvents(data, user)
  // Mở vào việc đang chạy; sự kiện đã kết thúc xem ở nhóm khác
  const [filter, setFilter] = useState<Filter>(() => (scoped.some(FILTERS.active.match) ? 'active' : 'all'))
  const progress = (event: EventRecord) => eventProgress(data.tasks.filter((task) => task.event_id === event.id))
  const rows = useMemo(() => {
    const q = normalize(query)
    return scoped.filter(FILTERS[filter].match).filter((e) => !q || normalize(`${e.name} ${e.event_code} ${e.location}`).includes(q))
      .sort((a, b) => a.start_time.localeCompare(b.start_time))
  }, [scoped, filter, query])

  // Dạng thẻ chỉ hiện dần từng đợt để trang không dài vô tận (nhất là trên điện thoại)
  const [shown, setShown] = useState(CARD_STEP)
  useEffect(() => { setShown(CARD_STEP) }, [filter, query])

  const titles: Partial<Record<typeof user.role, string>> = { CUSTOMER: 'Sự kiện của tôi', STAFF: 'Sự kiện tham gia' }

  return (
    <>
      <PageHeader
        title={titles[user.role] ?? 'Sự kiện'}
        description="Theo dõi trạng thái, tiến độ và ngân sách của từng sự kiện."
        breadcrumbs={[{ label: 'Dashboard', to: '/app' }, { label: 'Sự kiện' }]}
      />

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Segmented value={filter} onChange={setFilter} options={(Object.keys(FILTERS) as Filter[]).map((key) => ({ value: key, label: FILTERS[key].label, count: scoped.filter(FILTERS[key].match).length }))} />
        <div className="flex gap-2">
          <SearchInput value={query} onChange={setQuery} placeholder="Tìm sự kiện, địa điểm..." />
          <div className="flex rounded-lg bg-slate-100 p-1">
            {([['grid', <LayoutGrid key="g" className="size-4" />], ['table', <List key="t" className="size-4" />]] as const).map(([mode, icon]) => (
              <button key={mode} onClick={() => setView(mode)} aria-label={mode === 'grid' ? 'Dạng thẻ' : 'Dạng bảng'} className={cn('rounded-md px-2.5 py-1.5', view === mode ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}>{icon}</button>
            ))}
          </div>
        </div>
      </div>

      {!rows.length ? <Card><EmptyState title="Không có sự kiện" description="Thử đổi bộ lọc hoặc từ khóa tìm kiếm." /></Card> : view === 'grid' ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {rows.slice(0, shown).map((event) => {
            const remain = daysUntil(event.start_time)
            const value = progress(event)
            return (
              <Link key={event.id} to={eventLink(event)} className="group overflow-hidden rounded-xl border border-slate-200 bg-white shadow-card transition hover:-translate-y-0.5 hover:shadow-pop">
                <div className="relative h-40 overflow-hidden">
                  <img src={event.cover} alt="" loading="lazy" className="size-full object-cover transition duration-500 group-hover:scale-105" />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-900/70 to-transparent" />
                  <div className="absolute top-3 left-3"><StatusBadge map={EVENT_STATUS} value={event.status} /></div>
                  {remain >= 0 && !['COMPLETED', 'CANCELLED'].includes(event.status) && (
                    <span className="absolute top-3 right-3 rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-semibold text-slate-900">Còn {remain} ngày</span>
                  )}
                  <p className="absolute bottom-3 left-4 text-xs font-medium text-white/80">{event.event_code}</p>
                </div>
                <div className="p-5">
                  <h3 className="line-clamp-2 min-h-10 font-semibold text-slate-900 group-hover:text-brand-700">{event.name}</h3>
                  {needsPlan(event) && <p className="mt-2 flex items-center justify-between rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white">Lập kế hoạch & chia công việc<ChevronRight className="size-4" /></p>}
                  <div className="mt-3 space-y-1.5 text-xs text-slate-500">
                    <p className="flex items-center gap-2"><CalendarDays className="size-3.5" />{date(event.start_time)}</p>
                    <p className="flex items-center gap-2 truncate"><MapPin className="size-3.5 shrink-0" />{event.location}</p>
                    <p className="flex items-center gap-2"><Users className="size-3.5" />{event.guest_count} khách</p>
                  </div>
                  <div className="mt-4"><Progress value={value} showLabel size="sm" tone={event.status === 'COMPLETED' ? 'green' : 'indigo'} /></div>
                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
                    <span className="flex items-center gap-2 text-xs text-slate-600"><Avatar name={userName(data, event.event_manager_id)} size="xs" />{userName(data, event.event_manager_id)}</span>
                    {user.role !== 'CUSTOMER' && user.role !== 'STAFF' && <span className="text-xs font-semibold text-slate-900">{compactMoney(event.contract_value)}</span>}
                  </div>
                </div>
              </Link>
            )
          })}
          {rows.length > shown && (
            <div className="col-span-full flex flex-col items-center gap-2 pt-2 text-xs text-slate-500">
              <span>Đang hiện {shown} trên {rows.length} sự kiện</span>
              <Button variant="secondary" onClick={() => setShown(shown + CARD_STEP)}>Xem thêm</Button>
            </div>
          )}
        </div>
      ) : (
        <Card>
          <DataTable
            rows={rows}
            rowKey={(row) => row.id}
            onRowClick={(row) => navigate(eventLink(row))}
            columns={[
              { key: 'name', header: 'Sự kiện', sort: (r) => r.name, cell: (r) => (
                <div className="flex items-center gap-3"><img src={r.cover} alt="" className="size-10 rounded-lg object-cover" /><div className="min-w-0"><p className="truncate font-medium text-slate-900">{r.name}</p><p className="text-xs text-slate-500">{r.event_code}</p></div></div>
              ) },
              { key: 'date', header: 'Ngày', sort: (r) => r.start_time, cell: (r) => date(r.start_time) },
              { key: 'em', header: 'Phụ trách', cell: (r) => userName(data, r.event_manager_id), hideOnMobile: true },
              { key: 'progress', header: 'Tiến độ', sort: progress, cell: (r) => <div className="w-32"><Progress value={progress(r)} size="sm" showLabel /></div>, },
              { key: 'status', header: 'Trạng thái', sort: (r) => r.status, cell: (r) => <StatusBadge map={EVENT_STATUS} value={r.status} /> },
            ]}
          />
        </Card>
      )}
    </>
  )
}
