import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { ArrowLeft, CalendarDays, CheckCircle2, ChevronRight, Circle, Clock, Loader, Mail, MapPin, MessageSquare, Phone, Star, Users, Wallet } from 'lucide-react'
import { NotFound } from '../../app/guards'
import { useReloadOnMiss } from '../../data/api/useReloadOnMiss'
import { AuroraBackground, Countdown, ProgressRing } from '../../components/portal/Visuals'
import { StatusBadge } from '../../components/ui/Badge'
import { Avatar } from '../../components/ui/Card'
import { BRAND } from '../../constants/brand'
import { EVENT_STATUS, PAYMENT_STATUS } from '../../constants/status'
import { eventProgress, paymentSummary, visibleEvents } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { EventTask } from '../../types/models'
import { cn, date, dateTime, money, relative } from '../../utils/format'
import { TaskDrawer } from '../tasks/TaskDrawer'
import { JourneyTrack, STAGE_TEXT } from './journey'
import { phaseGroups } from '../events/tabs/phaseGroups'
import { PortalPayments } from './PortalPayments'
import { EventReviewPanel } from '../events/EventReview'
import { EventUpdatesPanel } from '../events/EventUpdates'
import { closureApi, type ApiTracking } from '../../data/api/closure'
import { reportApi, type CustomerReport } from '../../data/api/reports'
import { PdfButton } from '../../pdf/PdfButton'
import { customerReportPdf } from '../../pdf/reportPdf'
import { CustomerReportView } from '../events/CustomerReportView'

/** UC-17 / FR-25: khách hàng theo dõi tiến độ từng hạng mục */
export function PortalEventPage() {
  const { id } = useParams()
  const { data, apiMode } = useStore()
  const user = useCurrentUser()
  const [phase, setPhase] = useState<string | null>(null)
  // ?task=<id>: mở thẳng hạng mục (thông báo "Evora trả lời góp ý của bạn")
  const [params, setParams] = useSearchParams()
  const openTask = params.get('task')
  const setOpenTask = (task: string | null) => setParams(task ? { task } : {}, { replace: true, preventScrollReset: true })
  // T-502 / UC-17: tiến độ tổng thể trên MỌI công việc (kể cả việc nội bộ), lý do tạm dừng / hủy, phạm vi dịch vụ đã xác nhận
  const [tracking, setTracking] = useState<ApiTracking | null>(null)
  const [trackingFailed, setTrackingFailed] = useState(false)
  const [report, setReport] = useState<CustomerReport | null>(null)
  useEffect(() => {
    if (!apiMode || !id) return
    closureApi.tracking(id).then((t) => { setTracking(t); setTrackingFailed(false) }).catch(() => setTrackingFailed(true))
    reportApi.customer(id).then(setReport).catch(() => setReport(null))
  }, [apiMode, id])

  const event = visibleEvents(data, user).find((item) => item.id === id)
  // Không có trong store (tạo sau lúc đăng nhập) ⇒ tải lại một lần trước khi báo không tìm thấy
  const lookup = useReloadOnMiss(id, !!event)
  if (!event) return lookup === 'loading' ? <p className="py-16 text-center text-sm text-slate-500">Đang tải…</p> : <NotFound />

  const tasks = data.tasks.filter((task) => task.event_id === event.id)
  const progress = apiMode && tracking?.overall_percent != null ? tracking.overall_percent : eventProgress(tasks)
  const manager = data.users.find((u) => u.id === event.event_manager_id)
  const payments = paymentSummary(data, event.id)
  // Cùng cách chia giai đoạn với màn hình nội bộ (giai đoạn kế hoạch = các mục báo giá)
  const groups = phaseGroups(tasks, apiMode)
  const current = groups.find((g) => g.key === phase) ?? groups[0]
  const phaseTasks = current?.tasks ?? []
  const upcoming = new Date(event.start_time).getTime() > Date.now() && event.status !== 'CANCELLED'
  const closed = ['COMPLETED', 'CANCELLED'].includes(event.status)

  return (
    <div className="space-y-6">
      <Link to="/khach-hang/su-kien" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4" /> Sự kiện của tôi</Link>

      <section className="relative overflow-hidden rounded-3xl text-white shadow-2xl shadow-brand-900/20">
        <img src={event.cover} alt="" className="absolute inset-0 size-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-ink-950/95 via-ink-950/75 to-ink-950/30" />
        <AuroraBackground className="opacity-40" />
        <div className="relative grid gap-8 p-6 sm:p-10 lg:grid-cols-[1fr_auto] lg:items-end">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-white/60">{event.event_code}</span><StatusBadge map={EVENT_STATUS} value={event.status} /></div>
            <h1 className="mt-3 max-w-2xl font-display text-3xl leading-tight font-semibold tracking-[-0.01em] sm:text-[44px]">{event.name}</h1>
            <p className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/75">
              <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4" />{dateTime(event.start_time)}</span>
              <span className="inline-flex items-center gap-1.5"><MapPin className="size-4" />{event.location}</span>
              <span className="inline-flex items-center gap-1.5"><Users className="size-4" />{event.guest_count} khách</span>
            </p>
            {tracking?.status_reason && <p className="mt-4 max-w-2xl rounded-lg bg-white/10 px-3 py-2 text-sm text-amber-100 ring-1 ring-white/15">{event.status === 'CANCELLED' ? 'Lý do hủy' : 'Lý do tạm dừng'}: {tracking.status_reason}</p>}
            {apiMode && trackingFailed && <p className="mt-4 text-sm text-amber-100">Không thể tải thông tin tiến độ sự kiện.</p>}
            {apiMode && tracking && tracking.overall_percent === null && <p className="mt-4 text-sm text-white/70">Một số thông tin tiến độ chưa được cập nhật.</p>}
            {upcoming && <div className="mt-8"><p className="mb-3 text-xs font-medium tracking-wider text-white/60 uppercase">Đếm ngược tới ngày diễn ra</p><Countdown target={event.start_time} /></div>}
          </div>
          <div className="flex items-center justify-center gap-5 rounded-2xl bg-white/10 p-5 ring-1 ring-white/15 backdrop-blur-xl">
            <ProgressRing value={progress} tone="light" />
            {tasks.length > 0 && <div className="text-sm">
              <p className="text-2xl font-semibold">{tasks.filter((t) => t.status === 'DONE').length}<span className="text-base text-white/60">/{tasks.length}</span></p>
              <p className="text-white/70">hạng mục hoàn thành</p>
            </div>}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
        <p className="mb-5 text-sm font-medium text-slate-700">{STAGE_TEXT[event.status]}</p>
        <JourneyTrack event={event} />
      </section>

      {event.status === 'COMPLETED' && event.summary && (
        <section className="rounded-2xl bg-gradient-to-br from-emerald-50 to-teal-50 p-6 ring-1 ring-emerald-200/70">
          <p className="flex items-center gap-2 font-semibold text-emerald-900"><CheckCircle2 className="size-5" /> Sự kiện đã hoàn tất · {date(event.summary.completed_at)}</p>
          <div className="mt-2 flex text-amber-400">{Array.from({ length: 5 }, (_, i) => <Star key={i} className={cn('size-5', i < event.summary!.rating && 'fill-current')} />)}</div>
          <p className="mt-3 text-sm text-slate-700">{event.summary.result}</p>
        </section>
      )}

      {/* Báo cáo cho khách: xem được cả trong lúc triển khai (kết quả đã công bố + thanh toán); lời tổng kết hiện sau khi duyệt */}
      {report && (report.approved || report.outputs.length > 0) && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-slate-900">{report.approved ? 'Báo cáo tổng kết' : 'Kết quả đến hiện tại'}</h2>
            <PdfButton size="sm" make={() => customerReportPdf(event, report, manager?.full_name ?? 'Evora')}>Tải báo cáo PDF</PdfButton>
          </div>
          <CustomerReportView report={report} />
        </section>
      )}

      {apiMode && event.status === 'COMPLETED' && <EventReviewPanel eventId={event.id} canReview />}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="self-start rounded-2xl border border-slate-200/80 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div><h2 className="font-semibold text-slate-900">Tiến độ các hạng mục</h2><p className="text-sm text-slate-500">{apiMode ? 'Mở hạng mục đang thực hiện để góp ý.' : 'Nhấn vào hạng mục để xem chi tiết.'}</p></div>
            <div className="flex flex-wrap gap-1 rounded-2xl bg-slate-100 p-1">
              {groups.map(({ key, label, tasks: list }) => (
                <button key={key} onClick={() => setPhase(key)} className={cn('rounded-full px-3 py-1.5 text-xs font-medium whitespace-nowrap transition', current?.key === key ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>
                  {label} <span className="text-slate-500">{list.length}</span>
                </button>
              ))}
            </div>
          </div>
          {!phaseTasks.length ? <p className="px-5 py-12 text-center text-sm text-slate-500">Chưa có hạng mục nào được cập nhật.</p> : (
            <ol className="p-3">
              {phaseTasks.map((task) => <TaskRow key={task.id} task={task} onOpen={() => setOpenTask(task.id)} />)}
            </ol>
          )}
        </section>

        <aside className="space-y-6">
          {manager && (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase">Người phụ trách</p>
              <div className="mt-3 flex items-center gap-3"><Avatar name={manager.full_name} size="lg" /><div><p className="font-semibold text-slate-900">{manager.full_name}</p><p className="text-sm text-slate-500">{manager.title}</p></div></div>
              <div className="mt-4 space-y-2 text-sm">
                <a href={`tel:${manager.phone || BRAND.hotline}`} className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2.5 text-slate-700 hover:bg-brand-50 hover:text-brand-700"><Phone className="size-4" />{manager.phone || `${BRAND.hotline} (hotline)`}</a>
                <a href={`mailto:${manager.email || BRAND.email}`} className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2.5 text-slate-700 hover:bg-brand-50 hover:text-brand-700"><Mail className="size-4" />{manager.email || BRAND.email}</a>
              </div>
            </div>
          )}

          {apiMode && <EventUpdatesPanel eventId={event.id} canPost={false} />}
          {apiMode && !!tracking?.service_scope.length && (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
              <p className="font-semibold text-slate-900">Phạm vi dịch vụ đã xác nhận</p>
              <ul className="mt-3 space-y-2 text-sm">
                {tracking.service_scope.map((s) => (
                  <li key={s.item_name}>
                    <p className="font-medium text-slate-800">{s.item_name} <span className="text-xs font-normal text-slate-500">· SL {s.quantity}{s.days > 1 && ` × ${s.days} ngày`}</span></p>
                    {!!s.details?.length && <p className="text-xs text-slate-500">{s.details.map((d) => `${d.name}${d.quantity ? ` ×${d.quantity}` : ''}`).join(', ')}</p>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {apiMode ? <PortalPayments eventId={event.id} closed={closed} /> : (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
            <div className="flex items-center justify-between"><p className="font-semibold text-slate-900">Lịch thanh toán</p><Wallet className="size-5 text-slate-300" /></div>
            <p className="mt-3 text-sm text-slate-500">Đã thanh toán</p>
            <p className="text-xl font-semibold text-slate-900">{money(payments.paid)} <span className="text-sm font-normal text-slate-500">/ {money(payments.total)}</span></p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-500" style={{ width: `${(payments.paid / Math.max(1, payments.total)) * 100}%` }} /></div>
            <ul className="mt-4 space-y-3">
              {payments.list.map((payment) => (
                <li key={payment.id} className="flex items-start justify-between gap-3 text-sm">
                  <div className="min-w-0"><p className="font-medium text-slate-800">{payment.name}</p><p className="text-xs text-slate-500">{payment.status === 'PAID' ? `Đã thanh toán ${date(payment.paid_at)}` : `Hạn ${date(payment.due_date)}`}</p></div>
                  <div className="shrink-0 text-right"><p className="font-medium tabular-nums">{money(payment.amount)}</p><StatusBadge map={PAYMENT_STATUS} value={payment.status} /></div>
                </li>
              ))}
              {!payments.list.length && <li className="text-sm text-slate-500">Chưa có lịch thanh toán.</li>}
            </ul>
          </div>
          )}
        </aside>
      </div>

      <TaskDrawer key={openTask ?? 'none'} taskId={openTask} onClose={() => setOpenTask(null)} />
    </div>
  )
}

function TaskRow({ task, onOpen }: { task: EventTask; onOpen: () => void }) {
  const done = task.status === 'DONE'
  const comments = task.comment_count ?? task.comments.length
  const working = ['IN_PROGRESS', 'REVIEW', 'ISSUE'].includes(task.status)
  return (
    <li className="flex items-center gap-1">
      <button onClick={onOpen} className="group flex min-w-0 flex-1 items-center gap-4 rounded-xl px-3 py-3.5 text-left transition hover:bg-slate-50">
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-full', done ? 'bg-emerald-100 text-emerald-600' : working ? 'bg-brand-100 text-brand-600' : 'bg-slate-100 text-slate-500')}>
          {done ? <CheckCircle2 className="size-5" /> : working ? <Loader className="size-4 animate-[spin_3s_linear_infinite]" /> : <Circle className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className={cn('truncate text-sm font-medium', done ? 'text-slate-500' : 'text-slate-900')}>{task.title}</p>
          <div className="mt-1.5 flex items-center gap-3">
            <div className="h-1.5 w-full max-w-48 overflow-hidden rounded-full bg-slate-100"><div className={cn('h-full rounded-full', done ? 'bg-emerald-500' : 'bg-gradient-to-r from-brand-500 to-fuchsia-500')} style={{ width: `${task.progress}%` }} /></div>
            <span className="text-xs text-slate-500 tabular-nums">{task.progress}%</span>
            {comments > 0 && <span className="inline-flex shrink-0 items-center gap-1 text-xs text-brand-600 sm:hidden"><MessageSquare className="size-3.5" />{comments} góp ý</span>}
          </div>
        </div>
        <div className="hidden shrink-0 text-right text-xs text-slate-500 sm:block">
          <p className="flex items-center justify-end gap-1"><Clock className="size-3.5" />{done ? relative(task.updated_at) : `Hạn ${date(task.due_date)}`}</p>
          {comments > 0 && <p className="mt-1 flex items-center justify-end gap-1 text-brand-600"><MessageSquare className="size-3.5" />{comments} góp ý</p>}
        </div>
        <ChevronRight className="size-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand-500" />
      </button>
    </li>
  )
}
