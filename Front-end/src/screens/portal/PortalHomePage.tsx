import { Link } from 'react-router'
import { ArrowRight, ArrowUpRight, CalendarDays, CalendarHeart, CheckCircle2, FileText, Inbox, MapPin, PartyPopper, Plus, Users } from 'lucide-react'
import { AuroraBackground, Countdown, ProgressRing } from '../../components/portal/Visuals'
import { StatusBadge } from '../../components/ui/Badge'
import { ButtonLink } from '../../components/ui/Button'
import { Avatar } from '../../components/ui/Card'
import { BRAND } from '../../constants/brand'
import { EVENT_STATUS, REQUEST_STATUS } from '../../constants/status'
import { latestQuotations, quotationTotal, userName, visibleEvents, visibleQuotations, visibleRequests } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import { date, daysUntil, money, relative } from '../../utils/format'
import { JourneyTrack, STAGE_TEXT } from './journey'
import { useEventProgress } from './useEventProgress'

export function PortalHomePage() {
  const { data } = useStore()
  const user = useCurrentUser()
  const events = visibleEvents(data, user).sort((a, b) => a.start_time.localeCompare(b.start_time))
  const requests = visibleRequests(data, user)
  const quotes = latestQuotations(visibleQuotations(data, user))
  const pendingQuotes = quotes.filter((quote) => quote.status === 'SENT')
  const upcoming = events.find((event) => !['COMPLETED', 'CANCELLED'].includes(event.status) && daysUntil(event.start_time) >= 0)
  // Sự kiện sắp tới đã nằm ở khung đầu trang ⇒ danh sách bên dưới chỉ gồm các sự kiện khác
  const others = events.filter((event) => event.id !== upcoming?.id).slice(0, 4)
  const openRequests = requests.filter((r) => !['EVENT_CREATED', 'REJECTED', 'CANCELLED'].includes(r.status))
  const hasList = !events.length || !!others.length || !!openRequests.length
  const progressOf = useEventProgress([...(upcoming ? [upcoming] : []), ...others].map((event) => event.id))

  const eventTaskIds = new Set(data.tasks.filter((t) => events.some((e) => e.id === t.event_id)).map((t) => t.id))
  const updates = data.activities
    .filter((a) => (a.entity_type === 'TASK' && eventTaskIds.has(a.entity_id) && (a.to_status === 'DONE' || a.to_status === 'REVIEW')) || (a.entity_type === 'EVENT' && events.some((e) => e.id === a.entity_id)))
    .slice(0, 5)
  const doneTasks = data.tasks.filter((t) => eventTaskIds.has(t.id) && t.status === 'DONE').sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 3)

  return (
    <div className="space-y-8">
      <section className="relative overflow-hidden rounded-3xl bg-ink-950 text-white shadow-2xl shadow-brand-900/20">
        <AuroraBackground />
        <div className="relative grid gap-8 p-6 sm:p-10 lg:grid-cols-[1.1fr_1fr] lg:items-center">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/80 ring-1 ring-white/15"><PartyPopper className="size-3.5 text-amber-300" /> {BRAND.tagline}</p>
            <h1 className="mt-5 font-display text-3xl leading-tight font-semibold tracking-[-0.01em] sm:text-[44px]">Xin chào, {user.full_name.split(' ').at(-1)} 👋</h1>
            {upcoming ? (
              <>
                <p className="mt-3 max-w-md text-white/70">Sự kiện <b className="text-white">{upcoming.name}</b> sẽ diễn ra sau:</p>
                <div className="mt-6"><Countdown target={upcoming.start_time} /></div>
                <div className="mt-8 flex flex-wrap gap-3">
                  <ButtonLink to={`/khach-hang/su-kien/${upcoming.id}`} size="lg" className="rounded-full! bg-white! text-ink-900! hover:bg-brand-50!" iconRight={<ArrowRight className="size-4" />}>Theo dõi sự kiện</ButtonLink>
                </div>
              </>
            ) : (
              <>
                <p className="mt-3 max-w-md text-white/70">Bạn chưa có sự kiện sắp diễn ra. Hãy kể cho chúng tôi về ý tưởng tiếp theo của bạn!</p>
                <ButtonLink to="/khach-hang/yeu-cau/moi" size="lg" className="mt-8 rounded-full! bg-brand-gradient!" icon={<Plus className="size-4" />}>Gửi yêu cầu tổ chức</ButtonLink>
              </>
            )}
          </div>

          {upcoming && (
            <Link to={`/khach-hang/su-kien/${upcoming.id}`} className="group relative block overflow-hidden rounded-2xl ring-1 ring-white/15">
              <img src={upcoming.cover} alt="" className="aspect-[4/3] w-full object-cover transition duration-700 group-hover:scale-105" />
              <div className="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/40 to-transparent" />
              <div className="absolute top-4 left-4"><StatusBadge map={EVENT_STATUS} value={upcoming.status} /></div>
              <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-5">
                <div className="min-w-0">
                  <p className="text-xs text-white/60">{upcoming.event_code}</p>
                  <p className="mt-1 text-lg font-semibold">{upcoming.name}</p>
                  <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/70">
                    <span className="inline-flex items-center gap-1"><CalendarDays className="size-3.5" />{date(upcoming.start_time)}</span>
                    <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{upcoming.location}</span>
                  </p>
                </div>
                <ProgressRing value={progressOf(upcoming.id)} size={92} stroke={8} tone="light" label="tiến độ" />
              </div>
            </Link>
          )}
        </div>
        {upcoming && (
          <div className="relative border-t border-white/10 bg-white/[0.03] px-6 py-6 sm:px-10">
            <p className="mb-5 text-sm text-white/70">{STAGE_TEXT[upcoming.status]}</p>
            <JourneyTrack event={upcoming} tone="light" />
          </div>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Sự kiện của tôi', value: events.length, icon: <CalendarHeart />, to: '/khach-hang/su-kien', color: 'from-brand-500 to-fuchsia-500' },
          { label: 'Yêu cầu đang xử lý', value: openRequests.length, icon: <Inbox />, to: '/khach-hang/yeu-cau', color: 'from-sky-500 to-indigo-500' },
          { label: 'Báo giá chờ phản hồi', value: pendingQuotes.length, icon: <FileText />, to: '/khach-hang/bao-gia', color: 'from-amber-400 to-orange-500' },
          { label: 'Đã hoàn thành', value: events.filter((e) => e.status === 'COMPLETED').length, icon: <PartyPopper />, to: '/khach-hang/su-kien', color: 'from-emerald-400 to-teal-500' },
        ].map((stat) => (
          <Link key={stat.label} to={stat.to} className="group rounded-2xl border border-slate-200/80 bg-white p-4 transition hover:-translate-y-0.5 hover:shadow-pop sm:p-5">
            <div className="flex items-center justify-between">
              <span className={`flex size-10 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm [&>svg]:size-5 ${stat.color}`}>{stat.icon}</span>
              <ArrowUpRight className="size-4 text-slate-300 transition group-hover:text-brand-500" />
            </div>
            <p className="mt-4 text-2xl font-semibold text-slate-900">{stat.value}</p>
            <p className="text-sm text-slate-500">{stat.label}</p>
          </Link>
        ))}
      </div>

      {pendingQuotes.map((quote) => {
        const request = data.requests.find((r) => r.id === quote.event_request_id)
        return (
          <div key={quote.id} className="flex flex-col gap-4 rounded-2xl bg-gradient-to-r from-amber-50 via-orange-50 to-rose-50 p-5 ring-1 ring-orange-200/60 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-white text-orange-500 shadow-sm"><FileText className="size-6" /></span>
              <div>
                <p className="font-semibold text-slate-900">Báo giá {quote.quotation_code} đang chờ bạn phản hồi</p>
                <p className="text-sm text-slate-600">{request?.event_type} · {money(quotationTotal(quote))} · hiệu lực đến {date(quote.valid_until)}</p>
              </div>
            </div>
            <ButtonLink to={`/khach-hang/bao-gia/${quote.id}`} className="rounded-full!" iconRight={<ArrowRight className="size-4" />}>Xem & phản hồi</ButtonLink>
          </div>
        )
      })}

      {/* Không còn gì để liệt kê ⇒ bỏ cột trái, phần cập nhật trải hết chiều ngang */}
      <div className={hasList ? 'grid gap-6 lg:grid-cols-3' : ''}>
        {hasList && <section className="lg:col-span-2">
          {(!!others.length || !events.length) && <div className="mb-4 flex items-end justify-between">
            <h2 className="text-lg font-semibold text-slate-900">{upcoming ? 'Sự kiện khác' : 'Sự kiện của tôi'}</h2>
            <Link to="/khach-hang/su-kien" className="text-sm font-medium text-brand-600 hover:text-brand-700">Xem tất cả</Link>
          </div>}
          {!events.length ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <CalendarHeart className="mx-auto size-10 text-brand-300" />
              <p className="mt-3 font-medium text-slate-900">Chưa có sự kiện nào</p>
              <p className="mt-1 text-sm text-slate-500">Sự kiện sẽ xuất hiện khi bạn chấp thuận báo giá.</p>
            </div>
          ) : !!others.length && (
            <div className="grid gap-4 sm:grid-cols-2">
              {others.map((event) => (
                <Link key={event.id} to={`/khach-hang/su-kien/${event.id}`} className="group overflow-hidden rounded-2xl border border-slate-200/80 bg-white transition hover:-translate-y-0.5 hover:shadow-pop">
                  <div className="relative h-36 overflow-hidden">
                    <img src={event.cover} alt="" className="size-full object-cover transition duration-500 group-hover:scale-105" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
                    <div className="absolute top-3 left-3"><StatusBadge map={EVENT_STATUS} value={event.status} /></div>
                  </div>
                  <div className="p-4">
                    <p className="line-clamp-1 font-semibold text-slate-900 group-hover:text-brand-700">{event.name}</p>
                    <p className="mt-1 flex items-center gap-3 text-xs text-slate-500"><span className="inline-flex items-center gap-1"><CalendarDays className="size-3.5" />{date(event.start_time)}</span><span className="inline-flex items-center gap-1"><Users className="size-3.5" />{event.guest_count}</span></p>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-fuchsia-500" style={{ width: `${progressOf(event.id)}%` }} /></div>
                    <p className="mt-1.5 text-right text-xs font-medium text-slate-600">{progressOf(event.id)}%</p>
                  </div>
                </Link>
              ))}
            </div>
          )}

          {!!openRequests.length && (
            <div className="mt-6 rounded-2xl border border-slate-200/80 bg-white">
              <p className="border-b border-slate-100 px-5 py-4 font-semibold text-slate-900">Yêu cầu đang xử lý</p>
              <ul className="divide-y divide-slate-100">
                {openRequests.map((request) => (
                  <li key={request.id}>
                    <Link to="/khach-hang/yeu-cau" className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50">
                      <div className="min-w-0"><p className="truncate text-sm font-medium text-slate-900">{request.event_type}</p><p className="text-xs text-slate-500">{request.code} · gửi {relative(request.created_at)}</p></div>
                      <StatusBadge map={REQUEST_STATUS} value={request.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>}

        <aside className={hasList ? 'space-y-6' : 'grid items-start gap-6 md:grid-cols-2'}>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
            <h2 className="font-semibold text-slate-900">Cập nhật mới nhất</h2>
            <ul className="mt-4 space-y-4">
              {doneTasks.map((task) => (
                <li key={task.id} className="flex gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><CheckCircle2 className="size-4" /></span>
                  <div className="min-w-0 text-sm"><p className="font-medium text-slate-900">{task.title}</p><p className="text-xs text-slate-500">Đã hoàn thành · {relative(task.updated_at)}</p></div>
                </li>
              ))}
              {updates.map((item) => (
                <li key={item.id} className="flex gap-3">
                  <Avatar name={userName(data, item.actor_id)} size="sm" />
                  <div className="min-w-0 text-sm"><p className="text-slate-700">{item.action}</p><p className="text-xs text-slate-500">{relative(item.created_at)}</p></div>
                </li>
              ))}
              {!doneTasks.length && !updates.length && <li className="text-sm text-slate-500">Chưa có cập nhật mới.</li>}
            </ul>
          </div>
          {upcoming && (() => {
            const manager = data.users.find((u) => u.id === upcoming.event_manager_id)
            return manager && (
              <div className="rounded-2xl bg-gradient-to-br from-brand-600 to-fuchsia-600 p-5 text-white shadow-lg shadow-brand-500/20">
                <p className="text-xs font-medium text-white/70 uppercase">Người phụ trách sự kiện</p>
                <div className="mt-3 flex items-center gap-3">
                  <Avatar name={manager.full_name} size="lg" className="ring-white/30" />
                  <div><p className="font-semibold">{manager.full_name}</p><p className="text-sm text-white/70">{manager.title}</p></div>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
                  <a href={`tel:${manager.phone || BRAND.hotline}`} className="rounded-xl bg-white/15 py-2 text-center font-medium hover:bg-white/25">Gọi điện</a>
                  <a href={`mailto:${manager.email || BRAND.email}`} className="rounded-xl bg-white/15 py-2 text-center font-medium hover:bg-white/25">Gửi email</a>
                </div>
              </div>
            )
          })()}
        </aside>
      </div>
    </div>
  )
}
