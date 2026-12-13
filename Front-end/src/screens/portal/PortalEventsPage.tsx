import { Link } from 'react-router'
import { ArrowRight, CalendarDays, CalendarHeart, MapPin, Users } from 'lucide-react'
import { ProgressRing } from '../../components/portal/Visuals'
import { StatusBadge } from '../../components/ui/Badge'
import { EVENT_STATUS } from '../../constants/status'
import { visibleEvents } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import { date, daysUntil } from '../../utils/format'
import { STAGE_TEXT } from './journey'
import { useEventProgress } from './useEventProgress'

export function PortalEventsPage() {
  const { data } = useStore()
  const user = useCurrentUser()
  const events = visibleEvents(data, user).sort((a, b) => b.start_time.localeCompare(a.start_time))
  const progressOf = useEventProgress(events.map((event) => event.id))

  return (
    <div>
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-brand-gradient text-sm font-semibold">Sự kiện của tôi</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-[-0.01em] text-slate-900 sm:text-4xl">Mọi khoảnh khắc, một nơi theo dõi</h1>
          <p className="mt-2 text-slate-500">Xem tiến độ, lịch thanh toán và thông tin cập nhật từ đội ngũ phụ trách.</p>
        </div>
      </div>

      {!events.length ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-14 text-center">
          <CalendarHeart className="mx-auto size-12 text-brand-300" />
          <p className="mt-4 text-lg font-semibold text-slate-900">Bạn chưa có sự kiện nào</p>
          <p className="mt-1 text-sm text-slate-500">Khi bạn đồng ý báo giá, sự kiện sẽ được khởi tạo và hiển thị tại đây.</p>
        </div>
      ) : (
        <div className="space-y-5">
          {events.map((event) => {
            const progress = progressOf(event.id)
            const left = daysUntil(event.start_time)
            return (
              <Link key={event.id} to={`/khach-hang/su-kien/${event.id}`} className="group grid overflow-hidden rounded-3xl border border-slate-200/80 bg-white transition hover:shadow-pop md:grid-cols-[320px_1fr]">
                <div className="relative h-48 overflow-hidden md:h-full">
                  <img src={event.cover} alt="" className="size-full object-cover transition duration-700 group-hover:scale-105" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
                  {left >= 0 && !['COMPLETED', 'CANCELLED'].includes(event.status) && (
                    <span className="absolute bottom-3 left-3 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-slate-900 shadow">Còn {left} ngày</span>
                  )}
                </div>
                <div className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-slate-500">{event.event_code}</span><StatusBadge map={EVENT_STATUS} value={event.status} /></div>
                    <h2 className="mt-2 text-xl font-semibold text-slate-900 group-hover:text-brand-700">{event.name}</h2>
                    <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-slate-500">
                      <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4" />{date(event.start_time)}</span>
                      <span className="inline-flex items-center gap-1.5"><MapPin className="size-4" />{event.location}</span>
                      <span className="inline-flex items-center gap-1.5"><Users className="size-4" />{event.guest_count} khách</span>
                    </p>
                    <p className="mt-4 text-sm text-slate-600">{STAGE_TEXT[event.status]}{['CANCELLED', 'PAUSED'].includes(event.status) && event.status_reason ? ` – ${event.status_reason}` : ''}</p>
                  </div>
                  <div className="flex items-center gap-4 sm:flex-col">
                    <ProgressRing value={progress} size={96} stroke={8} label="tiến độ" />
                    <span className="inline-flex items-center gap-1 text-sm font-semibold text-brand-600">Theo dõi <ArrowRight className="size-4 transition group-hover:translate-x-1" /></span>
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
