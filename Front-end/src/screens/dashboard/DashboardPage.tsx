import { can, PERM } from '../../app/permissions'
import { DossierTracking } from './DossierTracking'
import { Navigate } from 'react-router'
import {
  AlertTriangle, CalendarCheck, CalendarRange, CheckCircle2, ClipboardCheck, Clock, FileText, Inbox, ListTodo, Plus, TrendingUp, Users, Wallet,
} from 'lucide-react'
import { stageLink } from '../../app/lifecycle'
import { BarChart, CompareBar, DonutChart } from '../../components/charts/Charts'
import { PageHeader } from '../../components/layout/PageHeader'
import { ButtonLink } from '../../components/ui/Button'
import { Card, CardHeader, StatCard } from '../../components/ui/Card'
import { roleLabel } from '../../constants/roles'
import { costSummary, isOverdue, latestQuotations, quotationTotal, visibleEvents, visibleQuotations, visibleRequests } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { RoleCode } from '../../types/models'
import { cn, compactMoney, money } from '../../utils/format'
import { OverviewPanel } from './OverviewPanel'
import { RequestQueue } from './RequestQueue'
import { ActivityFeed, EventProgressList, Greeting, monthlySeries, TaskQueue } from './widgets'
import { LiveActivityFeed } from './LiveActivityFeed'

export function DashboardPage() {
  const { data, apiMode } = useStore()
  const user = useCurrentUser()
  // T-701: chế độ API – Quản lý / Admin xem số liệu kinh doanh tổng hợp ở máy chủ; QLSK xem số liệu việc mình phụ trách
  const liveOverview = apiMode && can(user, PERM.EVENT_SUPERVISE)
  const liveActivity = apiMode && can(user, [PERM.EVENT_SUPERVISE, PERM.EVENT_MANAGE])
  const showFeed = liveActivity || !apiMode
  const requests = visibleRequests(data, user)
  const events = visibleEvents(data, user)
  const quotes = latestQuotations(visibleQuotations(data, user))
  const activeEvents = events.filter((event) => !['COMPLETED', 'CANCELLED'].includes(event.status))
  const myTasks = data.tasks.filter((task) => task.assignee_ids.includes(user.id))
  const eventTasks = data.tasks.filter((task) => events.some((event) => event.id === task.event_id))
  const revenue = data.events.reduce((sum, event) => sum + event.contract_value, 0)

  const actions: Partial<Record<RoleCode, React.ReactNode>> = {
    CSKH: <ButtonLink to="/app/requests/new" icon={<Plus className="size-4" />}>Tạo yêu cầu</ButtonLink>,
    CUSTOMER: <ButtonLink to="/app/requests/new" icon={<Plus className="size-4" />}>Gửi yêu cầu mới</ButtonLink>,
    MANAGER: <ButtonLink to={stageLink('quoting')} icon={<FileText className="size-4" />}>Hồ sơ cần báo giá</ButtonLink>,
    STAFF: <ButtonLink to="/app/my-tasks" icon={<ListTodo className="size-4" />}>Mở bảng công việc</ButtonLink>,
  }

  const stats: Record<RoleCode, React.ReactNode[]> = {
    ADMIN: [
      <StatCard key="u" label="Người dùng" value={data.users.length} icon={<Users className="size-5" />} hint={`${data.users.filter((u) => u.status === 'LOCKED').length} tài khoản bị khóa`} />,
      <StatCard key="r" label="Yêu cầu sự kiện" value={data.requests.length} icon={<Inbox className="size-5" />} tone="blue" />,
      <StatCard key="e" label="Sự kiện đang chạy" value={data.events.filter((e) => !['COMPLETED', 'CANCELLED'].includes(e.status)).length} icon={<CalendarRange className="size-5" />} tone="violet" />,
      <StatCard key="v" label="Giá trị hợp đồng" value={compactMoney(revenue)} icon={<Wallet className="size-5" />} tone="green" />,
    ],
    CSKH: [
      <StatCard key="n" label="Chờ tiếp nhận" value={requests.filter((r) => r.status === 'NEW').length} icon={<Inbox className="size-5" />} tone="blue" hint="cần xử lý trong 24h" />,
      <StatCard key="c" label="Đang liên hệ / lập hồ sơ" value={requests.filter((r) => ['RECEIVED', 'CONSULTING'].includes(r.status)).length} icon={<Clock className="size-5" />} tone="violet" />,
      <StatCard key="q" label="Đã chuyển Quản lý" value={requests.filter((r) => ['QUALIFIED', 'EVALUATING', 'EVALUATED', 'QUOTED', 'AWAITING_APPROVAL'].includes(r.status)).length} icon={<ClipboardCheck className="size-5" />} tone="amber" />,
      <StatCard key="w" label="Tỷ lệ chốt" value={`${Math.round((requests.filter((r) => ['AWAITING_APPROVAL', 'APPROVED', 'EVENT_CREATED'].includes(r.status)).length / Math.max(1, requests.length)) * 100)}%`} icon={<TrendingUp className="size-5" />} tone="green" />,
    ],
    MANAGER: [
      <StatCard key="q" label="Chờ duyệt hồ sơ" value={requests.filter((r) => r.status === 'AWAITING_APPROVAL').length} icon={<ClipboardCheck className="size-5" />} tone="amber" />,
      <StatCard key="b" label="Chờ lập / phản hồi báo giá" value={requests.filter((r) => ['EVALUATED', 'QUOTED'].includes(r.status)).length} icon={<FileText className="size-5" />} tone="blue" />,
      <StatCard key="p" label="Kế hoạch chờ duyệt" value={events.filter((e) => e.status === 'PLAN_REVIEW').length} icon={<CalendarCheck className="size-5" />} tone="violet" />,
      <StatCard key="v" label="Giá trị hợp đồng" value={compactMoney(revenue)} icon={<Wallet className="size-5" />} tone="green" />,
    ],
    EVENT_MANAGER: [
      <StatCard key="e" label="Sự kiện phụ trách" value={activeEvents.length} icon={<CalendarRange className="size-5" />} />,
      <StatCard key="o" label="Công việc trễ hạn" value={eventTasks.filter(isOverdue).length} icon={<AlertTriangle className="size-5" />} tone="red" />,
      <StatCard key="r" label="Chờ xác nhận hoàn thành" value={eventTasks.filter((t) => t.status === 'REVIEW').length} icon={<ClipboardCheck className="size-5" />} tone="amber" />,
      <StatCard key="w" label="Sự kiện chờ lập kế hoạch" value={activeEvents.filter((e) => e.status === 'WAITING_PLAN').length} icon={<CalendarCheck className="size-5" />} tone="violet" />,
    ],
    STAFF: [
      <StatCard key="a" label="Việc được giao" value={myTasks.length} icon={<ListTodo className="size-5" />} />,
      <StatCard key="p" label="Đang thực hiện" value={myTasks.filter((t) => t.status === 'IN_PROGRESS').length} icon={<Clock className="size-5" />} tone="blue" />,
      <StatCard key="r" label="Chờ xác nhận" value={myTasks.filter((t) => t.status === 'REVIEW').length} icon={<ClipboardCheck className="size-5" />} tone="amber" />,
      <StatCard key="o" label="Trễ hạn" value={myTasks.filter(isOverdue).length} icon={<AlertTriangle className="size-5" />} tone="red" />,
    ],
    CUSTOMER: [
      <StatCard key="r" label="Yêu cầu đã gửi" value={requests.length} icon={<Inbox className="size-5" />} />,
      <StatCard key="q" label="Báo giá chờ phản hồi" value={quotes.filter((q) => q.status === 'SENT').length} icon={<FileText className="size-5" />} tone="amber" />,
      <StatCard key="e" label="Sự kiện" value={events.length} icon={<CalendarRange className="size-5" />} tone="violet" />,
      <StatCard key="d" label="Đã hoàn thành" value={events.filter((e) => e.status === 'COMPLETED').length} icon={<CheckCircle2 className="size-5" />} tone="green" />,
    ],
  }

  const funnel = [
    { label: 'Mới & tư vấn', value: data.requests.filter((r) => ['NEW', 'RECEIVED', 'CONSULTING'].includes(r.status)).length, color: '#6366f1' },
    { label: 'Đánh giá & báo giá', value: data.requests.filter((r) => ['QUALIFIED', 'EVALUATED', 'QUOTED'].includes(r.status)).length, color: '#f59e0b' },
    { label: 'Đã chốt', value: data.requests.filter((r) => ['AWAITING_APPROVAL', 'APPROVED', 'EVENT_CREATED'].includes(r.status)).length, color: '#10b981' },
    { label: 'Từ chối / hủy', value: data.requests.filter((r) => ['REJECTED', 'CANCELLED'].includes(r.status)).length, color: '#cbd5e1' },
  ]

  const showAnalytics = ['ADMIN', 'MANAGER', 'CSKH'].includes(user.role)
  const activities = data.activities.filter((item) => {
    if (user.role === 'ADMIN' || user.role === 'MANAGER') return true
    if (user.role === 'CSKH') return item.entity_type === 'EVENT_REQUEST'
    if (user.role === 'STAFF') return item.actor_id === user.id || (item.entity_type === 'TASK' && myTasks.some((t) => t.id === item.entity_id))
    return item.entity_type === 'EVENT' ? events.some((e) => e.id === item.entity_id) : item.entity_type === 'TASK' && eventTasks.some((t) => t.id === item.entity_id)
  })

  // T-404: Kế toán (payment.confirm, không có task.update) chỉ làm việc ở màn thanh toán
  if (user.role === 'STAFF' && can(user, PERM.PAYMENT_CONFIRM) && !can(user, PERM.TASK_UPDATE)) return <Navigate to="/app/payments" replace />

  return (
    <>
      <PageHeader
        title={<Greeting name={user.full_name} />}
        description={`${roleLabel(user)} · ${new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`}
        actions={actions[user.role]}
      />

      {liveOverview ? <OverviewPanel /> : <div className="stat-grid sm:grid-cols-2 xl:grid-cols-4">{stats[user.role]}</div>}

      {showAnalytics && !liveOverview && (
        <div className="mt-6 grid gap-6 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <CardHeader title="Hoạt động kinh doanh" description={apiMode ? 'Yêu cầu và báo giá trong 6 tháng gần nhất' : 'Yêu cầu, báo giá và sự kiện trong 6 tháng gần nhất'} />
            <div className="p-5"><BarChart data={monthlySeries(data).map((m) => apiMode ? { ...m, values: m.values.slice(0, 2) } : m)} series={apiMode ? ['Yêu cầu', 'Báo giá'] : ['Yêu cầu', 'Báo giá', 'Sự kiện']} /></div>
          </Card>
          <Card>
            <CardHeader title="Phễu chuyển đổi" description="Phân bố trạng thái yêu cầu" />
            <div className="p-5"><DonutChart data={funnel} centerValue={String(data.requests.length)} centerLabel="yêu cầu" /></div>
          </Card>
        </div>
      )}

      <div className={cn('mt-6 grid gap-6', showFeed && 'xl:grid-cols-3')}>
        <div className="space-y-6 xl:col-span-2">
          {user.role === 'CSKH' && <RequestQueue requests={requests.filter((r) => ['NEW', 'RECEIVED', 'CONSULTING'].includes(r.status))} title="Hàng đợi tiếp nhận & tư vấn" />}
          {user.role === 'MANAGER' && <RequestQueue requests={requests.filter((r) => ['QUALIFIED', 'EVALUATING', 'EVALUATED', 'AWAITING_APPROVAL', 'APPROVED'].includes(r.status) && !data.events.some((e) => e.event_request_id === r.id))} title="Hồ sơ cần lập báo giá / duyệt / tạo sự kiện" />}
          {user.role === 'CUSTOMER' && quotes.some((q) => q.status === 'SENT') && (
            <Card>
              <CardHeader title="Báo giá chờ bạn phản hồi" />
              <ul className="divide-y divide-slate-100">
                {quotes.filter((q) => q.status === 'SENT').map((quote) => (
                  <li key={quote.id} className="flex items-center justify-between gap-4 px-5 py-4">
                    <div><p className="text-sm font-semibold text-slate-900">{quote.quotation_code} · v{quote.version}</p><p className="text-xs text-slate-500">Tổng {money(quotationTotal(quote))}</p></div>
                    <ButtonLink to={`/app/quotations/${quote.id}`} size="sm">Xem & phản hồi</ButtonLink>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {user.role === 'STAFF' && <TaskQueue tasks={myTasks.filter((t) => t.status !== 'DONE').sort((a, b) => a.due_date.localeCompare(b.due_date))} title="Việc cần làm" emptyText="Bạn đã hoàn thành mọi công việc 🎉" linkFor={(t) => `/app/my-tasks?task=${t.id}`} />}
          {user.role === 'EVENT_MANAGER' && <TaskQueue tasks={eventTasks.filter((t) => t.status === 'REVIEW' || t.status === 'ISSUE' || isOverdue(t))} title="Cần bạn xử lý" emptyText="Không có công việc cần xử lý" />}
          {/* Việc cần làm đứng trước, bảng theo dõi chung đứng sau */}
          {user.role !== 'CUSTOMER' && can(user, [PERM.REQUEST_VIEW_ALL, PERM.EVENT_SUPERVISE]) && <DossierTracking data={data} requests={requests} events={events} />}
          {user.role !== 'CSKH' && <EventProgressList events={user.role === 'CUSTOMER' ? events : activeEvents} title={user.role === 'CUSTOMER' ? 'Sự kiện của tôi' : undefined} />}
          {user.role === 'EVENT_MANAGER' && !!activeEvents.length && (
            <Card>
              <CardHeader title="Ngân sách sự kiện" description="6 sự kiện gần nhất · đã chi (thực tế + phát sinh) so với ngân sách thực hiện" />
              <div className="space-y-5 p-5">
                {[...activeEvents].sort((x, y) => x.start_time.localeCompare(y.start_time)).slice(0, 6).map((event) => <CompareBar key={event.id} label={`${event.event_code} · ${event.name}`} planned={event.budget} actual={costSummary(data, event.id).spent} format={compactMoney} />)}
              </div>
            </Card>
          )}
        </div>
        {/* T-703: chế độ API lấy hoạt động thật từ status_histories (Quản lý/Admin/QLSK); vai trò khác chỉ có ở chế độ demo cục bộ */}
        {showFeed && (liveActivity ? <LiveActivityFeed /> : <ActivityFeed items={activities} />)}
      </div>
    </>
  )
}
