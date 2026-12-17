import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { PageHeader } from '../../components/layout/PageHeader'
import { CalendarDays, CheckCircle2, ChevronDown, Clock, MapPin, Pause, Play, Send, ThumbsDown, ThumbsUp, Users, XCircle } from 'lucide-react'
import { NotFound } from '../../app/guards'
import { useReloadOnMiss } from '../../data/api/useReloadOnMiss'
import { can, PERM } from '../../app/permissions'
import { StatusBadge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card, Progress } from '../../components/ui/Card'
import { Dropdown } from '../../components/ui/Dropdown'
import { Textarea } from '../../components/ui/Form'
import { ConfirmDialog } from '../../components/ui/Overlay'
import { Tabs } from '../../components/ui/Tabs'
import { useToast } from '../../components/ui/Toast'
import { EVENT_STATUS } from '../../constants/status'
import { eventApi } from '../../data/api/endpoints'
import { useApi } from '../../data/api/useApi'
import { costSummary, eventProgress, isOverdue, userName, visibleEvents } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { EventStatus, RoleCode } from '../../types/models'
import { compactMoney, date, daysUntil, uid } from '../../utils/format'
import { HistoryTab } from './tabs/HistoryTab'
import { IssuesTab } from './tabs/IssuesTab'
import { OverviewTab } from './tabs/OverviewTab'
import { PlanTab } from './tabs/PlanTab'
import { SummaryTab } from './tabs/SummaryTab'
import { TasksTab } from './tabs/TasksTab'
import { ProgressFollowUps, type FollowUp } from './tabs/ProgressFollowUps'
import { IssuesApiTab } from './tabs/IssuesApiTab'
import { CompletionApiTab } from './tabs/CompletionApiTab'
import { EventUpdatesPanel } from './EventUpdates'
import { opsApi, type ApiCostEstimate } from '../../data/api/operations'


type Tab = 'overview' | 'plan' | 'tasks' | 'issues' | 'updates' | 'history' | 'summary'
// 06/12/2026: gộp Kanban / Mốc kiểm soát / Ngân sách gói / Yêu cầu thay đổi / Chi phí / Thanh toán vào một tab "Tiến độ công việc"
const MERGED_TABS = ['board', 'milestones', 'budget', 'changes', 'costs', 'payments']
/** Liên kết thông báo cũ mở đúng mục xử lý ở cuối tab Tiến độ công việc */
const FOLLOW_UPS: Record<string, FollowUp> = { costs: 'costs', budget: 'costs', payments: 'payments' }
/** api: trạng thái đích ở Event Service (máy chủ kiểm tra quyền, điều kiện và ghi lịch sử) */
interface Transition { to: EventStatus; api: string; title: string; message: string; label: string; tone: 'primary' | 'danger' | 'success'; needReason?: boolean; notify?: RoleCode }

export function EventDetailPage() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const { data, commit, reload } = useStore()
  const user = useCurrentUser()
  const toast = useToast()
  const [pending, setPending] = useState<Transition | null>(null)
  const [reason, setReason] = useState('')
  const api = useApi()

  const event = visibleEvents(data, user).find((item) => item.id === id)
  // Không có trong store (tạo sau lúc đăng nhập) ⇒ tải lại một lần trước khi báo không tìm thấy
  const lookup = useReloadOnMiss(id, !!event)
  if (!event) return lookup === 'loading' ? <p className="py-16 text-center text-sm text-slate-500">Đang tải…</p> : <NotFound />

  // Liên kết cũ (?tab=board…) từ thông báo ⇒ mở tab Tiến độ công việc
  const rawTab = params.get('tab')
  const tab = (rawTab && MERGED_TABS.includes(rawTab) ? 'tasks' : rawTab as Tab) || 'overview'
  const setTab = (value: Tab) => setParams(value === 'overview' ? {} : { tab: value }, { replace: true })
  // Liên kết từ thông báo: ?tab=board&task=<id> mở thẳng công việc
  const linkedTask = params.get('task') ?? undefined
  const linkedIssue = params.get('issue') ?? undefined

  // Người phụ trách sự kiện / người giám sát (Quản lý) theo quyền của chức danh
  const isOwner = event.event_manager_id === user.id && can(user, PERM.EVENT_MANAGE)
  const isManager = can(user, PERM.EVENT_SUPERVISE)
  const isCustomer = user.role === 'CUSTOMER'
  const showFinance = ['ADMIN', 'MANAGER', 'EVENT_MANAGER'].includes(user.role)
  const tasks = data.tasks.filter((task) => task.event_id === event.id)
  const progress = eventProgress(tasks)
  const costs = costSummary(data, event.id)
  const remain = daysUntil(event.start_time)
  const openIssues = data.issues.filter((issue) => issue.event_id === event.id && issue.status !== 'RESOLVED').length

  const run = () => {
    if (!pending) return
    if (pending.needReason && !reason.trim()) { toast.error('Vui lòng nhập lý do'); return }
    if (api.apiMode) {
      // Backend: new → planning (gửi kế hoạch) → assigned (Quản lý duyệt) → in_progress → completed / cancelled
      // UC-10 "Hoàn tất phân công" có endpoint riêng (kiểm mọi công việc đã có người, thông báo nhân viên)
      api.run(() => (pending.api === 'staffing' ? eventApi.completeStaffing(event.id) : eventApi.transition(event.id, pending.api, reason.trim() || undefined)), `${pending.label} thành công`)
      setReason('')
      return
    }
    const now = new Date().toISOString()
    commit((draft) => {
      const target = draft.events.find((item) => item.id === event.id)
      if (target) target.status = pending.to
      if (pending.notify) draft.notifications.unshift({ id: uid('n'), user_role: pending.notify, title: pending.title.replace('?', ''), body: event.name, link: `/app/events/${event.id}`, read: false, created_at: now })
    }, { entity_type: 'EVENT', entity_id: event.id, action: pending.label, from_status: event.status, to_status: pending.to, note: reason || undefined })
    toast.success(`${pending.label} thành công`, `Trạng thái: ${EVENT_STATUS[pending.to].label}`)
    setReason('')
  }

  const T = {
    submitPlan: { api: 'planning', to: 'PLAN_REVIEW', title: 'Gửi kế hoạch cho Quản lý?', message: `Kế hoạch gồm ${tasks.length} công việc sẽ được gửi để Quản lý xác nhận.`, label: 'Gửi kế hoạch', tone: 'primary', notify: 'MANAGER' },
    approve: { api: 'assigned', to: 'ASSIGNED', title: 'Xác nhận kế hoạch?', message: 'Sau khi xác nhận, Quản lý sự kiện có thể phân công và triển khai.', label: 'Xác nhận kế hoạch', tone: 'success', notify: 'EVENT_MANAGER' },
    revise: { api: 'new', to: 'WAITING_PLAN', title: 'Yêu cầu chỉnh sửa kế hoạch?', message: 'Kế hoạch sẽ được trả lại cho Quản lý sự kiện.', label: 'Yêu cầu chỉnh sửa kế hoạch', tone: 'danger', needReason: true, notify: 'EVENT_MANAGER' },
    staffing: { api: 'staffing', to: 'STAFFED', title: 'Hoàn tất phân công?', message: 'Mọi công việc phải có người thực hiện. Nhân viên được giao sẽ nhận thông báo; sự kiện chuyển sang Đã phân công.', label: 'Hoàn tất phân công', tone: 'success', notify: 'STAFF' },
    start: { api: 'in_progress', to: 'IN_PROGRESS', title: 'Bắt đầu triển khai sự kiện?', message: 'Nhân viên sẽ bắt đầu cập nhật tiến độ công việc được giao.', label: 'Bắt đầu triển khai', tone: 'primary', notify: 'STAFF' },
    pause: { api: 'paused', to: 'PAUSED', title: 'Tạm dừng sự kiện?', message: 'Mọi công việc sẽ tạm ngưng cập nhật.', label: 'Tạm dừng sự kiện', tone: 'danger', needReason: true, notify: 'EVENT_MANAGER' },
    resume: { api: 'in_progress', to: 'IN_PROGRESS', title: 'Tiếp tục sự kiện?', message: 'Sự kiện sẽ trở lại trạng thái đang thực hiện.', label: 'Tiếp tục sự kiện', tone: 'primary', notify: 'EVENT_MANAGER' },
    cancel: { api: 'cancelled', to: 'CANCELLED', title: 'Hủy sự kiện?', message: 'Hành động này không thể hoàn tác. Hãy ghi rõ lý do hủy.', label: 'Hủy sự kiện', tone: 'danger', needReason: true, notify: 'EVENT_MANAGER' },
  } satisfies Record<string, Transition>

  const statusMenu = isManager && !['COMPLETED', 'CANCELLED'].includes(event.status) && (
    <Dropdown
      trigger={({ toggle }) => <Button variant="secondary" onClick={toggle} iconRight={<ChevronDown className="size-4" />}>Đổi trạng thái</Button>}
      items={[
        ...(event.status === 'PAUSED' ? [{ label: 'Tiếp tục sự kiện', icon: <Play />, onClick: () => setPending(T.resume) }] : []),
        ...(event.status === 'IN_PROGRESS' ? [{ label: 'Tạm dừng sự kiện', icon: <Pause />, onClick: () => setPending(T.pause) }] : []),
        ...(['IN_PROGRESS', 'PAUSED'].includes(event.status) ? ['divider' as const] : []),
        { label: 'Hủy sự kiện', icon: <XCircle />, danger: true, onClick: () => setPending(T.cancel) },
      ]}
    />
  )
  // Bắt đầu triển khai khi mọi công việc đã có người thực hiện
  const unassigned = tasks.filter((task) => task.status === 'TODO').length

  const actions = (
    <>
      {statusMenu}
      {/* Chế độ API: lập / gửi / duyệt kế hoạch ở tab Kế hoạch (UC-08, UC-09) – xem đủ giai đoạn, nguồn lực trước khi gửi / duyệt */}
      {isOwner && api.apiMode && event.status === 'WAITING_PLAN' && tab !== 'plan' && <Button icon={<Send className="size-4" />} onClick={() => setTab('plan')}>Lập kế hoạch & chia công việc</Button>}
      {isManager && api.apiMode && event.status === 'PLAN_REVIEW' && tab !== 'plan' && <Button icon={<ThumbsUp className="size-4" />} onClick={() => setTab('plan')}>Xem & xác nhận kế hoạch</Button>}
      {isOwner && !api.apiMode && ['WAITING_PLAN', 'PLANNING'].includes(event.status) && <Button icon={<Send className="size-4" />} disabled={!tasks.length} onClick={() => setPending(T.submitPlan)}>Gửi kế hoạch</Button>}
      {isManager && !api.apiMode && event.status === 'PLAN_REVIEW' && <><Button variant="secondary" icon={<ThumbsDown className="size-4" />} onClick={() => setPending(T.revise)}>Yêu cầu chỉnh sửa</Button><Button variant="success" icon={<ThumbsUp className="size-4" />} onClick={() => setPending(T.approve)}>Xác nhận kế hoạch</Button></>}
      {/* UC-10: Chờ phân công → (giao người ở tab công việc) → Hoàn tất phân công → Đã phân công → Bắt đầu triển khai */}
      {isOwner && event.status === 'ASSIGNED' && <Button variant="success" icon={<CheckCircle2 className="size-4" />} disabled={unassigned > 0} title={unassigned ? `Còn ${unassigned} công việc chưa giao người thực hiện` : undefined} onClick={() => setPending(T.staffing)}>Hoàn tất phân công</Button>}
      {(isOwner || isManager) && event.status === 'STAFFED' && <Button icon={<Play className="size-4" />} disabled={unassigned > 0} title={unassigned ? `Còn ${unassigned} công việc chưa giao người thực hiện` : undefined} onClick={() => setPending(T.start)}>Bắt đầu triển khai</Button>}
      {isOwner && event.status === 'IN_PROGRESS' && <Button variant={new Date(event.start_time) > new Date() ? 'secondary' : 'success'} icon={<CheckCircle2 className="size-4" />} onClick={() => setTab('summary')}>Tổng kết & hoàn tất</Button>}
    </>
  )

  const tabs = [
    { value: 'overview' as Tab, label: 'Tổng quan' },
    ...(api.apiMode && (isOwner || isManager) ? [{ value: 'plan' as Tab, label: 'Kế hoạch' }] : []),
    { value: 'tasks' as Tab, label: 'Tiến độ công việc', count: tasks.length },
    ...(!isCustomer ? [{ value: 'issues' as Tab, label: 'Vấn đề', count: openIssues || undefined }] : []),
    { value: 'history' as Tab, label: 'Lịch sử & tài liệu' },
    ...(api.apiMode && !isCustomer ? [{ value: 'updates' as Tab, label: 'Bản tin khách' }] : []),
    ...(showFinance || event.status === 'COMPLETED' ? [{ value: 'summary' as Tab, label: 'Tổng kết' }] : []),
  ]

  return (
    <>
      <PageHeader title={event.event_code} breadcrumbs={[{ label: 'Sự kiện', to: '/app/events' }, { label: event.event_code }]} />
      <Card className="mb-6 overflow-hidden">
        <div className="relative flex min-h-56 items-end sm:min-h-60">
          <img src={event.cover} alt="" className="absolute inset-0 size-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/10" />
          <div className="relative flex w-full flex-col gap-3 p-5 pt-16 sm:p-6 sm:pt-20 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0 text-white">
              <StatusBadge map={EVENT_STATUS} value={event.status} />
              <h1 className="mt-1.5 text-xl font-semibold tracking-tight sm:text-2xl">{event.name}</h1>
              <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/80">
                <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4" />{date(event.start_time)}</span>
                <span className="inline-flex items-center gap-1.5"><MapPin className="size-4" />{event.location}</span>
                <span className="inline-flex items-center gap-1.5"><Users className="size-4" />{event.guest_count} khách</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-2 [&_button]:shadow-md">{actions}</div>
          </div>
        </div>
        <div className="grid grid-cols-2 divide-slate-100 max-sm:[&>*]:border-slate-100 max-sm:[&>*]:p-4 max-sm:[&>:nth-child(even)]:border-l max-sm:[&>:nth-child(n+3)]:border-t sm:divide-x xl:grid-cols-4">
          <div className="p-5"><p className="text-xs text-slate-500">Tiến độ tổng thể</p><p className="mt-1 text-xl font-semibold text-slate-900">{progress}%</p><div className="mt-2"><Progress value={progress} size="sm" tone={event.status === 'COMPLETED' ? 'green' : 'indigo'} /></div></div>
          <div className="p-5"><p className="text-xs text-slate-500">Thời gian</p><p className="mt-1 flex items-center gap-2 text-xl font-semibold text-slate-900"><Clock className="size-5 text-slate-400" />{event.status === 'COMPLETED' ? 'Đã diễn ra' : remain >= 0 ? `Còn ${remain} ngày` : `Quá ${-remain} ngày`}</p><p className="mt-1 text-xs text-slate-500">{tasks.filter(isOverdue).length} công việc trễ hạn</p></div>
          {showFinance ? (
            <>
              {api.apiMode && (isOwner || isManager)
                ? <SpentCard eventId={event.id} />
                : <div className="p-5"><p className="text-xs text-slate-500">Đã chi / Ngân sách</p><p className="mt-1 text-xl font-semibold text-slate-900">{compactMoney(costs.spent)} <span className="text-sm font-normal text-slate-500">/ {compactMoney(event.budget)}</span></p><div className="mt-2"><Progress value={(costs.spent / Math.max(1, event.budget)) * 100} size="sm" tone={costs.spent > event.budget ? 'red' : 'green'} /></div></div>}
              <div className="p-5"><p className="text-xs text-slate-500">Phụ trách</p><p className="mt-1 truncate text-base font-semibold text-slate-900">{userName(data, event.event_manager_id)}</p><p className="mt-1 text-xs text-slate-500">Quản lý: {userName(data, event.manager_id)}</p></div>
            </>
          ) : (
            <>
              <div className="p-5"><p className="text-xs text-slate-500">Công việc hoàn thành</p><p className="mt-1 text-xl font-semibold text-slate-900">{tasks.filter((t) => t.status === 'DONE').length}/{tasks.length}</p></div>
              <div className="p-5"><p className="text-xs text-slate-500">Người phụ trách</p><p className="mt-1 truncate text-base font-semibold text-slate-900">{userName(data, event.event_manager_id)}</p></div>
            </>
          )}
        </div>
      </Card>

      {/* Lối vào UC-08 cho QLSK phụ trách: sự kiện mới chưa có kế hoạch → chia giai đoạn / công việc ở tab Kế hoạch */}
      {event.status === 'WAITING_PLAN' && isOwner && api.apiMode && tab === 'overview' && (
        <div className="mb-6 rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-900 ring-1 ring-brand-200">
          <span><b>Bước tiếp theo:</b> lập kế hoạch – chia giai đoạn, công việc, thời hạn, nguồn lực – rồi gửi Quản lý xác nhận.</span>
        </div>
      )}
      {event.status === 'PLAN_REVIEW' && isOwner && <div className="mb-6 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">Kế hoạch đang chờ Quản lý xác nhận. Bạn chưa thể chỉnh sửa trong thời gian này.</div>}
      {event.status === 'PAUSED' && <div className="mb-6 rounded-lg bg-orange-50 px-4 py-3 text-sm text-orange-800 ring-1 ring-orange-200">Sự kiện đang tạm dừng theo quyết định của Quản lý.</div>}

      <Tabs value={tab} onChange={setTab} items={tabs} className="mb-6" />

      {tab === 'overview' && <OverviewTab event={event} showFinance={showFinance} canAddMember={isManager || isOwner} />}
      {tab === 'plan' && api.apiMode && (isOwner || isManager) && <PlanTab event={event} isOwner={isOwner} isManager={isManager} />}
      {tab === 'tasks' && <TasksTab event={event} initialTask={linkedTask} showStaff={!isCustomer} canReview={(isOwner || isManager) && ['STAFFED', 'IN_PROGRESS'].includes(event.status)} canManage={isOwner && event.status !== 'PLAN_REVIEW'} isOwner={isOwner} onOpenPlan={api.apiMode && (isOwner || isManager) ? () => setTab('plan') : undefined} />}
      {tab === 'tasks' && api.apiMode && !isCustomer && <div className="mt-6"><ProgressFollowUps key={event.id} event={event} isOwner={isOwner} isManager={isManager} initial={rawTab ? FOLLOW_UPS[rawTab] : undefined} /></div>}
      {tab === 'issues' && !isCustomer && (api.apiMode ? <IssuesApiTab event={event} canManage={isOwner || isManager} initialIssue={linkedIssue} /> : <IssuesTab event={event} canManage={isOwner} />)}
      {tab === 'history' && <HistoryTab event={event} />}
      {tab === 'updates' && api.apiMode && !isCustomer && <EventUpdatesPanel eventId={event.id} canPost={(isOwner || isManager) && event.status !== 'CANCELLED'} />}
      {tab === 'summary' && (api.apiMode && (isOwner || isManager) ? <CompletionApiTab event={event} canManage={isOwner || isManager} onCompleted={() => void reload()} /> : <SummaryTab event={event} canManage={isOwner} showFinance={showFinance} />)}

      <ConfirmDialog open={!!pending} onClose={() => { setPending(null); setReason('') }} onConfirm={run} blocked={!!pending?.needReason && !reason.trim() && 'Vui lòng nhập lý do.'} tone={pending?.tone} title={pending?.title ?? ''} message={pending?.message} confirmLabel={pending?.label}>
        {pending?.needReason && <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do *" aria-label="Lý do" />}
      </ConfirmDialog>
    </>
  )
}

/** MINOR-PM-1 (T-502): chế độ API – thực chi đã duyệt / tổng dự toán theo hạng mục (T-401); chưa có dự toán ⇒ trần 80% HĐ trước VAT */
function SpentCard({ eventId }: { eventId: string }) {
  const [view, setView] = useState<ApiCostEstimate | null>(null)
  useEffect(() => { void opsApi.costEstimate(eventId).then(setView).catch(() => setView(null)) }, [eventId])
  const spent = view?.actual_total ?? 0
  const base = view ? (view.estimate_total || view.planned.cost_cap) : 0
  return (
    <div className="p-5">
      <p className="text-xs text-slate-500">{view && !view.estimate_total ? 'Đã chi / Trần 80% HĐ trước VAT' : 'Đã chi / Dự toán'}</p>
      <p className="mt-1 text-xl font-semibold text-slate-900">{view ? compactMoney(spent) : '…'} <span className="text-sm font-normal text-slate-500">/ {view ? compactMoney(base) : '…'}</span></p>
      <div className="mt-2"><Progress value={(spent / Math.max(1, base)) * 100} size="sm" tone={spent > base ? 'red' : 'green'} /></div>
    </div>
  )
}
