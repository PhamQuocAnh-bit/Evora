import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { splitChoices } from '../../components/ui/Choice'
import { useNavigate, useParams } from 'react-router'
import { ArrowRight, BadgeCheck, CalendarPlus, CalendarRange, FileText, Inbox, Send, ShieldCheck, Undo2, UserCheck, XCircle } from 'lucide-react'
import { NotFound } from '../../app/guards'
import { can, PERM } from '../../app/permissions'
import { StatusTimeline } from '../../components/portal/StatusTimeline'
import { PageHeader } from '../../components/layout/PageHeader'
import { StatusBadge } from '../../components/ui/Badge'
import { Button, ButtonLink } from '../../components/ui/Button'
import { Alert, Card, CardHeader, EmptyState } from '../../components/ui/Card'
import { Select, Textarea } from '../../components/ui/Form'
import { ConfirmDialog } from '../../components/ui/Overlay'
import { Tabs } from '../../components/ui/Tabs'
import { useToast } from '../../components/ui/Toast'
import { QUOTATION_STATUS, REQUEST_SOURCE, REQUEST_STATUS } from '../../constants/status'
import { requestApi } from '../../data/api/endpoints'
import { useApi } from '../../data/api/useApi'
import { useRequestFreshness } from '../../data/api/useFreshness'
import { useRequestById } from '../../data/api/useRequestById'
import { useLive } from '../../data/api/live'
import { quotationTotal, userName, visibleRequests } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { EventRequest, RequestStatus } from '../../types/models'
import type { ApiRequest } from '../../data/api/contracts'
import { dateTime, money, relative, uid } from '../../utils/format'
import { LiveActivityFeed } from '../dashboard/LiveActivityFeed'
import { HeldByOtherScreen, HoldBanner, useAutoHold } from './HoldBar'
import { ContactPanel, DossierPanel, EvaluationFormPanel, useDossier, type DossierDraft } from './DossierPanels'
import { ConsultationPanel, EvaluationPanel, RequestInfo, RequestStepper } from './RequestPanels'

type Tab = 'info' | 'consult' | 'evaluate' | 'quotes' | 'history'
type Pending = null | 'receive' | 'forward' | 'reject' | 'approve' | 'return' | 'decline'

export function RequestDetailPage() {
  const { id } = useParams()
  const { data, commit, apiMode } = useStore()
  const user = useCurrentUser()
  const toast = useToast()
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>(() => {
    // ?tab=… mở thẳng một tab (vd. lập hồ sơ ngay sau khi tạo yêu cầu cho khách gặp trực tiếp)
    const wanted = new URLSearchParams(window.location.search).get('tab')
    if (wanted && ['info', 'consult', 'evaluate', 'quotes'].includes(wanted)) return wanted as Tab
    const status = data.requests.find((item) => item.id === id)?.status
    if (!apiMode || user.role === 'CUSTOMER') return 'info'
    if (status === 'RECEIVED') return 'consult'
    if (status === 'QUALIFIED' || status === 'EVALUATING') return 'evaluate'
    if (status === 'EVALUATED' || status === 'QUOTED' || status === 'AWAITING_APPROVAL' || status === 'APPROVED') return 'quotes'
    return 'info'
  })
  const [pending, setPending] = useState<Pending>(null)
  const [reason, setReason] = useState('')
  // Số lần "Không liên hệ được" khi mở hộp hủy từ tab Liên hệ – để điền sẵn lý do
  const [unreachable, setUnreachable] = useState(0)
  const [managerId, setManagerId] = useState('')
  const api = useApi()
  // T-708: bản nháp hồ sơ đang sửa (chưa bấm Lưu nháp) – tự lưu trước khi chuyển đánh giá, không để mất khi đổi tab
  const draftRef = useRef<DossierDraft | null>(null)
  const [dossierDirty, setDossierDirty] = useState(false)
  const [nextTab, setNextTab] = useState<Tab | null>(null)
  const onDraft = useCallback((draft: DossierDraft | null) => { draftRef.current = draft; setDossierDirty(!!draft?.dirty) }, [])
  const changeTab = (value: Tab) => { if (dossierDirty && tab === 'info' && value !== 'info') setNextTab(value); else setTab(value) }

  // T-709: không có trong store ⇒ hỏi máy chủ GET /requests/{id} rồi nạp riêng hồ sơ này (chỉ 404/403 mới là không tìm thấy)
  const byId = useRequestById(id)
  const request = visibleRequests(data, user).find((item) => item.id === id)
  const stage = request ? stageOf(request.status) : 4
  // Tab muốn mở nhưng chưa tới bước (vd. vừa ghi "Liên hệ được", máy chủ chưa trả trạng thái mới) – mở ngay khi được phép.
  // KHÔNG tự đổi tab theo trạng thái nữa: dữ liệu làm mới từ nhiều nguồn từng đẩy người dùng khỏi tab Liên hệ.
  const [wantTab, setWantTab] = useState<Tab | null>(null)
  useEffect(() => {
    if (!apiMode || user.role === 'CUSTOMER' || !request) return
    if (wantTab) {
      if (TAB_ORDER.indexOf(wantTab) < stage) { setTab(wantTab); setWantTab(null) }
      return
    }
    // Tab đang chọn chưa tới bước (mở bằng ?tab=…, hoặc hồ sơ bị trả về bước trước) → về tab cuối được phép
    if (TAB_ORDER.indexOf(tab) >= stage) setTab(TAB_ORDER[stage - 1])
  }, [stage, tab, wantTab, apiMode, user.role, request])
  // Chế độ API: Hồ sơ sự kiện đầy đủ đọc từ máy chủ, tải lại khi trạng thái/thời điểm cập nhật đổi
  // Tự kiểm tra lại máy chủ để không thao tác trên dữ liệu cũ (vd. người khác vừa tiếp nhận)
  useRequestFreshness(request, byId.refresh)
  // Mở hồ sơ "Chờ tiếp nhận" là giữ (như chọn ghế); rời trang là nhả
  const { state: holdState, retry: retryHold } = useAutoHold(id ?? '', !!request && apiMode && request.status === 'NEW' && user.role !== 'CUSTOMER' && can(user, PERM.REQUEST_PROCESS))
  const heldByOther = holdState.phase === 'other'
  // Cập nhật tức thì (SSE): người khác vừa tiếp nhận / hủy / đổi trạng thái hồ sơ này
  // Chỉ đọc lại đúng hồ sơ này (không tải lại toàn bộ dữ liệu – tránh N+1 / 429, T-705)
  useLive((message) => { if (message.id === id) void byId.refresh() }, !!request && apiMode && user.role !== 'CUSTOMER')
  const { dossier, reload: reloadDossier } = useDossier(id ?? '', `${request?.status}-${request?.updated_at}`)
  if (!request) {
    if (apiMode && byId.state === 'loading') return <Card><EmptyState icon={<Inbox className="size-6" />} title="Đang tải hồ sơ…" /></Card>
    // T-709 REWORK: hồ sơ đang xem không còn trong phạm vi (thường do đồng nghiệp vừa tiếp nhận) – nói rõ, không 404 trống
    if (apiMode && byId.gone) return <Card><EmptyState icon={<Inbox className="size-6" />} title="Hồ sơ không còn trong phạm vi của bạn" description="Hồ sơ có thể đã được nhân viên khác tiếp nhận hoặc chuyển người phụ trách. Bạn không xem / thao tác được hồ sơ này nữa." action={<ButtonLink to="/app/events" variant="secondary">Về danh sách sự kiện</ButtonLink>} /></Card>
    if (apiMode && byId.state === 'error') return <Card><EmptyState title="Không tải được hồ sơ" description={byId.error ?? undefined} action={<Button variant="secondary" onClick={() => void byId.refresh()}>Thử lại</Button>} /></Card>
    return <NotFound />
  }
  // Đồng nghiệp đang xác minh hồ sơ này → không cho xem / thao tác
  if (holdState.phase === 'other') return <HeldByOtherScreen hold={holdState.hold} />

  const isCustomer = user.role === 'CUSTOMER'
  const isManager = user.role === 'MANAGER'
  // Quyền theo chức danh; sau khi tiếp nhận, chỉ người phụ trách (hoặc người giám sát) được xử lý tiếp
  const supervisor = can(user, PERM.EVENT_SUPERVISE)
  const owner = request.received_by ? userName(data, request.received_by) : null
  const handledByOther = !!request.received_by && request.received_by !== user.id && !supervisor
  const isCskh = can(user, PERM.REQUEST_PROCESS) && !handledByOther
  // Người nhận yêu cầu chuyển tiếp: Quản lý / Quản lý sự kiện đang hoạt động
  const managers = data.users.filter((item) => ['MANAGER', 'EVENT_MANAGER'].includes(item.role) && item.status === 'ACTIVE')
  // UC-03: CSKH phụ trách được hoàn thiện hồ sơ ở các trạng thái này; UC-04: Quản lý được giao đánh giá
  const salesEditable = api.apiMode && isCskh && ['RECEIVED', 'CONSULTING', 'AWAITING_CUSTOMER_UPDATE'].includes(request.status)
  const evaluationEditable = api.apiMode && can(user, PERM.REQUEST_EVALUATE) && (request.assigned_manager_id === user.id || supervisor) && ['QUALIFIED', 'EVALUATING'].includes(request.status)
  const quotes = data.quotations.filter((item) => item.event_request_id === request.id && (!isCustomer || item.status !== 'DRAFT')).sort((a, b) => b.version - a.version)
  const event = data.events.find((item) => item.event_request_id === request.id)
  const consultCount = data.consultations.filter((item) => item.event_request_id === request.id).length

  const transition = (to: RequestStatus, action: string, patch: Record<string, unknown> = {}, note?: string) => {
    commit((draft) => {
      const target = draft.requests.find((item) => item.id === request.id)
      if (!target) return
      Object.assign(target, patch, { status: to, updated_at: new Date().toISOString() })
    }, { entity_type: 'EVENT_REQUEST', entity_id: request.id, action, from_status: request.status, to_status: to, note })
  }

  // UC-02: tiếp nhận và tạo hồ sơ khách hàng gắn với yêu cầu
  const receive = () => {
    if (api.apiMode) {
      api.run(() => requestApi.receive(request.id), 'Tiếp nhận yêu cầu thành công', 'Bạn là người phụ trách tư vấn yêu cầu này.')
      return
    }
    let customerId = request.customer_id
    if (!customerId) {
      const found = data.customers.find((item) => item.email.toLowerCase() === request.requester_email.toLowerCase())
      customerId = found?.id ?? uid('c')
      if (!found) {
        commit((draft) => {
          draft.customers.push({ id: customerId!, customer_type: 'INDIVIDUAL', name: request.requester_name, contact_name: request.requester_name, email: request.requester_email, phone: request.requester_phone, created_by: user.id, created_at: new Date().toISOString(), user_id: draft.users.find((u) => u.email === request.requester_email)?.id })
        })
      }
    }
    transition('RECEIVED', 'Tiếp nhận yêu cầu', { received_by: user.id, customer_id: customerId })
    toast.success('Tiếp nhận yêu cầu thành công', 'Hồ sơ khách hàng đã được liên kết với yêu cầu.')
  }

  const forward = () => {
    if (api.apiMode) {
      const manager = managerId || managers.find((item) => item.role === 'MANAGER')?.id
      if (!manager) { toast.error('Chưa có tài khoản Quản lý trong hệ thống'); return }
      void (async () => {
        // Có thay đổi chưa lưu ⇒ lưu nháp trước (máy chủ kiểm trên dữ liệu đã lưu); lưu lỗi thì dừng, lỗi đã hiện
        if (draftRef.current?.dirty && !(await draftRef.current.save())) return
        const ok = await api.run(() => requestApi.submitEvaluation(request.id, manager, reason.trim() || undefined), 'Đã chuyển Quản lý', 'Hồ sơ chuyển trạng thái "Chờ lập báo giá".')
        if (ok) setReason('')
      })()
      return
    }
    const manager = data.users.find((item) => item.role === 'MANAGER')
    transition('QUALIFIED', 'Chuyển Quản lý đánh giá', { assigned_manager_id: manager?.id }, reason || undefined)
    commit((draft) => { draft.notifications.unshift({ id: uid('n'), user_role: 'MANAGER', title: 'Yêu cầu chờ đánh giá', body: `${request.code} · ${request.event_type}`, link: `/app/requests/${request.id}`, read: false, created_at: new Date().toISOString() }) })
    toast.success('Đã chuyển cho Quản lý', 'Quản lý sẽ đánh giá và lập báo giá.')
    setReason('')
  }

  const reject = () => {
    if (!reason.trim()) { toast.error('Vui lòng nhập lý do hủy', 'Khách hàng sẽ xem được lý do này.'); return }
    if (api.apiMode) {
      if (isCustomer) api.run(() => requestApi.transition(request.id, { status: 'closed', note: reason.trim() }), 'Đã hủy yêu cầu')
      else api.run(() => requestApi.transition(request.id, { status: 'closed', note: reason.trim() }), 'Đã hủy yêu cầu')
      setReason('')
      return
    }
    transition(isCustomer ? 'CANCELLED' : 'REJECTED', isCustomer ? 'Khách hàng hủy yêu cầu' : 'Từ chối yêu cầu', {}, reason)
    toast.info(isCustomer ? 'Đã hủy yêu cầu' : 'Đã từ chối yêu cầu')
    setReason('')
  }

  // 06/12/2026 – Quản lý phụ trách hồ sơ: lập báo giá / trả về CSKH / từ chối; duyệt hồ sơ khách đã đồng ý ⇒ tạo sự kiện
  // Theo quyền (giống máy chủ), không theo tên vai trò: Quản lý sự kiện được CSKH chuyển hồ sơ cũng thao tác được
  const managerOwns = api.apiMode && can(user, PERM.QUOTATION_MANAGE) && (request.assigned_manager_id === user.id || supervisor)
  const canQuote = (api.apiMode ? managerOwns : isManager) && request.status === 'EVALUATED'
  const acceptedQuote = quotes.find((q) => q.status === 'ACCEPTED')
  // Khách yêu cầu điều chỉnh / báo giá hết hạn ⇒ mở đúng phiên bản gần nhất để sửa (không bắt nhập lại từ đầu); bản nháp ⇒ viết tiếp
  const latestQuote = quotes[0]
  const reuseQuote = latestQuote && ['DRAFT', 'REVISION_REQUESTED', 'EXPIRED'].includes(latestQuote.status) ? latestQuote : undefined
  const quoteLink = reuseQuote ? `/app/quotations/${reuseQuote.id}/edit` : `/app/quotations/new?request=${request.id}`
  const quoteLabel = !reuseQuote ? 'Lập báo giá' : reuseQuote.status === 'DRAFT' ? 'Viết tiếp báo giá nháp' : 'Điều chỉnh báo giá'
  const managerCanDecide = managerOwns && (request.status === 'EVALUATED' || request.status === 'AWAITING_APPROVAL')
  const managerCanReturn = managerCanDecide && !(request.status === 'AWAITING_APPROVAL' && acceptedQuote)
  const decide = (kind: 'approve' | 'return' | 'decline') => {
    if (kind !== 'approve' && !reason.trim()) { toast.error(kind === 'return' ? 'Vui lòng nhập nội dung CSKH cần bổ sung' : 'Vui lòng nhập lý do từ chối'); return }
    const note = reason.trim()
    void api.run(
      () => kind === 'approve' ? requestApi.approve(request.id) : kind === 'return' ? requestApi.returnToSales(request.id, note) : requestApi.rejectByManager(request.id, note),
      kind === 'approve' ? 'Đã duyệt hồ sơ' : kind === 'return' ? 'Đã trả hồ sơ về CSKH' : 'Đã từ chối hồ sơ',
      kind === 'approve' ? 'Tạo sự kiện từ báo giá đã được khách chấp nhận.' : undefined,
    ).then((ok) => { if (ok) setReason('') })
  }
  const canReject = (isCskh && ['NEW', 'RECEIVED', 'CONSULTING', 'AWAITING_CUSTOMER_UPDATE'].includes(request.status) && !(request.status === 'NEW' && heldByOther)) || (!api.apiMode && isManager && ['QUALIFIED', 'EVALUATED'].includes(request.status)) || (isCustomer && ['NEW', 'RECEIVED', 'CONSULTING'].includes(request.status))

  const actions = (
    <>
      {canReject && <Button variant="secondary" icon={<XCircle className="size-4" />} onClick={() => setPending('reject')}>{isCustomer || api.apiMode ? 'Hủy yêu cầu' : 'Từ chối'}</Button>}
      {isCskh && request.status === 'NEW' && <Button icon={<UserCheck className="size-4" />} disabled={heldByOther} title={heldByOther ? 'Đồng nghiệp đang xác minh hồ sơ này' : undefined} onClick={() => setPending('receive')}>Tiếp nhận</Button>}
      {isCskh && ['RECEIVED', 'CONSULTING', 'AWAITING_CUSTOMER_UPDATE'].includes(request.status) && <Button icon={<Send className="size-4" />} onClick={() => setPending('forward')}>{api.apiMode ? 'Chuyển Quản lý lập báo giá' : 'Chuyển Quản lý'}</Button>}
      {(api.apiMode ? evaluationEditable : isManager && request.status === 'QUALIFIED') && <Button icon={<ShieldCheck className="size-4" />} onClick={() => setTab('evaluate')}>Đánh giá yêu cầu</Button>}
      {managerCanReturn && <Button variant="secondary" icon={<Undo2 className="size-4" />} onClick={() => setPending('return')}>Trả về CSKH</Button>}
      {managerCanDecide && <Button variant="secondary" icon={<XCircle className="size-4" />} onClick={() => setPending('decline')}>Từ chối</Button>}
      {canQuote && <ButtonLink to={quoteLink} icon={<FileText className="size-4" />}>{quoteLabel}</ButtonLink>}
      {managerOwns && request.status === 'AWAITING_APPROVAL' && <Button variant="success" icon={<BadgeCheck className="size-4" />} onClick={() => setPending('approve')}>Duyệt hồ sơ</Button>}
      {managerOwns && request.status === 'APPROVED' && acceptedQuote && !event && <ButtonLink to={`/app/quotations/${acceptedQuote.id}`} icon={<CalendarPlus className="size-4" />}>Tạo sự kiện</ButtonLink>}
      {event && <ButtonLink to={`/app/events/${event.id}`} variant="secondary" icon={<CalendarRange className="size-4" />}>Xem sự kiện</ButtonLink>}
    </>
  )

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Sự kiện', to: '/app/events' }, { label: request.code }]}
        title={<span className="flex flex-wrap items-center gap-3">{request.event_type}<StatusBadge map={REQUEST_STATUS} value={request.status} /></span>}
        meta={<>
          <span className="inline-flex items-center gap-1.5"><Inbox className="size-4" />{request.code}</span>
          <span>Nguồn: {REQUEST_SOURCE[request.source]}</span>
          <span>Gửi {relative(request.created_at)}</span>
        </>}
        actions={actions}
      />

      <Card className="mb-6"><RequestStepper status={request.status} /></Card>
      {api.apiMode && request.status === 'NEW' && <HoldBanner state={holdState} onRetry={retryHold} />}
      {(request.status === 'CANCELLED' || request.status === 'REJECTED') && request.status_reason && <div className="mb-6 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200"><b>{request.status === 'CANCELLED' ? 'Lý do hủy' : 'Lý do từ chối'}:</b> {request.status_reason}</div>}
      {api.apiMode && !isCustomer && request.status === 'AWAITING_APPROVAL' && <div className="mb-6 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
        Khách đã đồng ý {acceptedQuote ? <>báo giá <b>{acceptedQuote.quotation_code}</b></> : dossier?.package_id ? 'gói sự kiện đã áp dụng (báo giá gói được ghi nhận khi duyệt)' : 'báo giá'} – <b>chờ Quản lý duyệt hồ sơ</b> để tạo sự kiện.
      </div>}
      {api.apiMode && !isCustomer && request.status === 'APPROVED' && !event && <div className="mb-6 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-200">Hồ sơ <b>đã được duyệt</b> – Quản lý tạo sự kiện từ báo giá đã được khách chấp nhận.</div>}
      {handledByOther && can(user, PERM.REQUEST_PROCESS) && <div className="mb-6 rounded-lg bg-sky-50 px-4 py-3 text-sm text-sky-800 ring-1 ring-sky-200">Yêu cầu này do <b>{owner}</b> tiếp nhận và phụ trách. Bạn chỉ xem được, không thao tác được.</div>}

      {/* Chờ tiếp nhận: chỉ cần xem đúng những gì khách gửi trên web để quyết định Tiếp nhận / Từ chối */}
      {api.apiMode && !isCustomer && request.status === 'NEW' ? <SubmittedRequest request={request} /> : (
      <div className="grid gap-6">
        <div className="min-w-0 space-y-6">
          <Tabs value={tab} onChange={changeTab} items={[...(api.apiMode && !isCustomer ? [
            // Đúng thứ tự nghiệp vụ: Liên hệ → Hồ sơ → Báo giá & duyệt; tab chỉ hiện khi đã tới bước đó
            // (tab Đánh giá chỉ còn cho hồ sơ cũ đang "Chờ / đang đánh giá")
            { value: 'consult' as Tab, label: '1. Liên hệ' },
            { value: 'info' as Tab, label: '2. Hồ sơ sự kiện' },
            { value: 'evaluate' as Tab, label: 'Đánh giá (hồ sơ cũ)' },
            { value: 'quotes' as Tab, label: '3. Báo giá & duyệt', count: quotes.length },
          ].slice(0, stageOf(request.status)).filter((t) => t.value !== 'evaluate' || ['QUALIFIED', 'EVALUATING'].includes(request.status)) : [
            { value: 'info' as Tab, label: 'Thông tin' },
            ...(!isCustomer ? [{ value: 'consult' as Tab, label: 'Nhật ký tư vấn', count: consultCount }, { value: 'evaluate' as Tab, label: 'Đánh giá' }] : []),
            { value: 'quotes' as Tab, label: 'Báo giá', count: quotes.length },
          ]), { value: 'history' as Tab, label: 'Lịch sử' }]} className="mb-6" />
          {api.apiMode && tab === 'info' && salesEditable && request.status === 'RECEIVED' && <Alert tone="amber">Cần ghi nhận <b>liên hệ được</b> với khách hàng (tab 1. Liên hệ) trước khi lập hồ sơ sự kiện.</Alert>}
          {tab === 'info' && (api.apiMode && dossier && !isCustomer ? <DossierPanel dossier={dossier} onDraft={onDraft} editable={salesEditable && request.status !== 'RECEIVED'} onSaved={() => void reloadDossier()} /> : <RequestInfo request={request} />)}
          {/* Tab Liên hệ: trái = thông tin khách gửi, phải = lịch sử liên hệ + ghi nhận liên hệ mới */}
          {tab === 'consult' && (api.apiMode ? (
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
              <SubmittedRequest request={request} compact extra={dossier} />
              <ContactPanel requestId={request.id} editable={salesEditable} version={request.updated_at}
                onSaved={(result) => { void reloadDossier(); if (result === 'reached' && request.status === 'RECEIVED') setWantTab('info') }}
                onCancelRequest={canReject ? (unreachable) => { setUnreachable(unreachable); setPending('reject') } : undefined} />
            </div>
          ) : <ConsultationPanel request={request} editable={isCskh && ['RECEIVED', 'CONSULTING'].includes(request.status)} />)}
          {tab === 'evaluate' && (api.apiMode ? (dossier && <EvaluationFormPanel dossier={dossier} editable={evaluationEditable} onSaved={() => void reloadDossier()} />) : <EvaluationPanel request={request} editable={isManager} />)}
          {/* Quản lý xem toàn bộ hoạt động; người khác xem các lần đổi trạng thái của hồ sơ */}
          {tab === 'history' && (api.apiMode && can(user, PERM.EVENT_SUPERVISE)
            ? <LiveActivityFeed title="Lịch sử sự kiện" requestId={request.id} version={request.updated_at} />
            : <Card><CardHeader title="Lịch sử trạng thái" description="Ai đổi trạng thái, khi nào, lý do" /><StatusTimeline kind="request" id={request.id} version={request.updated_at} /></Card>)}
          {tab === 'quotes' && (
            <Card>
              <CardHeader title="Báo giá liên quan" />
              {!quotes.length ? <EmptyState icon={<FileText className="size-6" />} title="Chưa có báo giá" description={request.status === 'AWAITING_APPROVAL' ? 'Khách đã đồng ý gói – báo giá theo gói được ghi nhận khi Quản lý duyệt hồ sơ.' : 'Quản lý lập báo giá sau khi nhận hồ sơ từ CSKH.'} /> : (
                <ul className="divide-y divide-slate-100">
                  {quotes.map((quote) => (
                    <li key={quote.id}>
                      <button onClick={() => navigate(`/app/quotations/${quote.id}`)} className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left hover:bg-slate-50">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">{quote.quotation_code} · Phiên bản {quote.version}</p>
                          <p className="mt-0.5 text-xs text-slate-500">Lập {dateTime(quote.created_at)} · {quote.items.length} hạng mục</p>
                        </div>
                        <div className="flex items-center gap-4">
                          <span className="text-sm font-semibold text-slate-900 tabular-nums">{money(quotationTotal(quote))}</span>
                          <StatusBadge map={QUOTATION_STATUS} value={quote.status} />
                          <ArrowRight className="size-4 text-slate-300" />
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>

      </div>
      )}

      <ConfirmDialog open={pending === 'receive'} onClose={() => setPending(null)} onConfirm={receive} title="Tiếp nhận yêu cầu?" message={<>Bạn sẽ là người phụ trách tư vấn cho yêu cầu <b>{request.code}</b>. Hệ thống tự tạo hoặc liên kết hồ sơ khách hàng.</>} confirmLabel="Tiếp nhận" />
      <ConfirmDialog open={!!nextTab} onClose={() => setNextTab(null)} title="Hồ sơ có thay đổi chưa lưu" message="Lưu nháp hồ sơ trước khi chuyển sang mục khác? Chọn Hủy để ở lại và tiếp tục chỉnh sửa." confirmLabel="Lưu rồi chuyển"
        onConfirm={() => { const target = nextTab; void draftRef.current?.save().then((ok) => { if (ok && target) setTab(target) }) }} />
      <ConfirmDialog open={pending === 'forward'} onClose={() => setPending(null)} onConfirm={forward} title={api.apiMode ? 'Chuyển hồ sơ cho Quản lý lập báo giá?' : 'Chuyển yêu cầu cho Quản lý?'} message="Hệ thống kiểm tra hồ sơ đã đủ thông tin bắt buộc và đã liên hệ được khách hàng." confirmLabel="Chuyển Quản lý">
        <div className="space-y-3">
          <Select value={managerId || managers.find((item) => item.role === 'MANAGER')?.id || ''} onChange={(e) => setManagerId(e.target.value)} aria-label="Quản lý nhận yêu cầu"
            options={managers.map((item) => ({ value: item.id, label: `${item.full_name} · ${item.role === 'MANAGER' ? 'Quản lý' : 'Quản lý sự kiện'}` }))} />
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ghi chú cho Quản lý (không bắt buộc)" />
        </div>
      </ConfirmDialog>
      <ConfirmDialog open={pending === 'approve'} onClose={() => setPending(null)} onConfirm={() => decide('approve')} title="Duyệt hồ sơ này?"
        message={acceptedQuote ? <>Khách đã chấp nhận báo giá <b>{acceptedQuote.quotation_code}</b>. Sau khi duyệt, hồ sơ chuyển "Đã duyệt" và tạo được sự kiện.</> : 'Khách đã đồng ý gói lúc tư vấn: hệ thống ghi báo giá theo gói là "khách đã chấp nhận", hồ sơ chuyển "Đã duyệt" và tạo được sự kiện.'} confirmLabel="Duyệt hồ sơ" />
      <ConfirmDialog open={pending === 'return'} onClose={() => setPending(null)} onConfirm={() => decide('return')} blocked={!reason.trim() && 'Vui lòng nhập nội dung CSKH cần bổ sung.'} title="Trả hồ sơ về CSKH?" message="Hồ sơ chuyển về CSKH phụ trách để bổ sung / xác nhận lại với khách, sau đó CSKH chuyển lại cho Quản lý." confirmLabel="Trả về CSKH">
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Nội dung CSKH cần bổ sung *" aria-label="Nội dung CSKH cần bổ sung" />
      </ConfirmDialog>
      <ConfirmDialog open={pending === 'decline'} onClose={() => setPending(null)} onConfirm={() => decide('decline')} blocked={!reason.trim() && 'Vui lòng nhập lý do từ chối.'} tone="danger" title="Từ chối hồ sơ?" message='Hồ sơ chuyển "Từ chối". Lý do được gửi thông báo và hiển thị cho khách hàng.' confirmLabel="Từ chối">
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do từ chối * (khách hàng sẽ xem được)" aria-label="Lý do từ chối" />
      </ConfirmDialog>
      <ConfirmDialog open={pending === 'reject'} onClose={() => setPending(null)} onConfirm={reject} blocked={!reason.trim() && 'Vui lòng nhập lý do hủy.'} tone="danger" title={isCustomer || api.apiMode ? 'Hủy yêu cầu này?' : 'Từ chối yêu cầu?'} message={isCustomer ? 'Hồ sơ sẽ chuyển trạng thái "Đã hủy". Vui lòng ghi rõ lý do.' : 'Hồ sơ sẽ chuyển trạng thái "Đã hủy". Lý do hủy được gửi thông báo và hiển thị cho khách hàng.'} confirmLabel={isCustomer || api.apiMode ? 'Hủy yêu cầu' : 'Từ chối'}>
        {!isCustomer && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {[
              'Khách spam / thông tin liên hệ không hợp lệ',
              unreachable > 0 ? `Đã liên hệ ${unreachable} lần nhưng không liên hệ được khách hàng` : 'Liên hệ nhiều lần nhưng không liên hệ được khách hàng',
              'Khách hàng không còn nhu cầu tổ chức',
            ].map((text) => (
              <button key={text} type="button" onClick={() => setReason(text)}
                className={`rounded-full px-2.5 py-1 text-xs ring-1 ${reason === text ? 'bg-red-600 text-white ring-red-600' : 'bg-white text-slate-600 ring-slate-300 hover:ring-red-300'}`}>{text}</button>
            ))}
          </div>
        )}
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={isCustomer ? 'Lý do *' : 'Lý do hủy * (khách hàng sẽ xem được)'} />
      </ConfirmDialog>
    </>
  )
}

/** Yêu cầu "Chờ tiếp nhận": hiển thị đúng thông tin khách đã gửi trên web (liên hệ + yêu cầu tổ chức) */
function SubmittedRequest({ request, compact, extra }: { request: EventRequest; compact?: boolean; extra?: ApiRequest | null }) {
  const special = splitChoices(request.special_requirements)
  const rows: [string, ReactNode][] = [
    ['Người gửi', request.requester_name],
    ['Số điện thoại', <a href={`tel:${request.requester_phone}`} className="text-brand-700 hover:underline">{request.requester_phone}</a>],
    ['Email', <a href={`mailto:${request.requester_email}`} className="text-brand-700 hover:underline">{request.requester_email}</a>],
    ...(extra?.customer_birth_date ? [['Ngày sinh', new Date(`${extra.customer_birth_date}T00:00:00`).toLocaleDateString('vi-VN')] as [string, ReactNode]] : []),
    ...(extra?.customer_id_number ? [['Số CCCD / CMND', extra.customer_id_number] as [string, ReactNode]] : []),
    ...(extra?.customer_gender ? [['Giới tính', { male: 'Nam', female: 'Nữ', other: 'Khác' }[extra.customer_gender]] as [string, ReactNode]] : []),
    ...(extra?.customer_occupation ? [['Nghề nghiệp', extra.customer_occupation] as [string, ReactNode]] : []),
    ...(extra?.customer_company ? [['Nơi công tác', extra.customer_company] as [string, ReactNode]] : []),
    ['Loại sự kiện', request.event_type],
    ['Thời gian dự kiến', dateTime(request.expected_start_time)],
    ['Địa điểm', request.expected_location || '—'],
    ['Số lượng khách', `${request.guest_count.toLocaleString('vi-VN')} khách`],
    ['Ngân sách dự kiến', <b>{money(request.expected_budget)}</b>],
    ['Nguồn', REQUEST_SOURCE[request.source]],
    ['Gửi lúc', `${dateTime(request.created_at)} (${relative(request.created_at)})`],
  ]
  return (
    <Card className={compact ? undefined : 'max-w-3xl'}>
      <CardHeader title={compact ? 'Thông tin khách hàng' : 'Yêu cầu khách gửi'} description={compact ? 'Theo yêu cầu khách đã gửi' : 'Kiểm tra thông tin rồi bấm Tiếp nhận để bắt đầu liên hệ và lập hồ sơ, hoặc Từ chối kèm lý do.'} />
      <dl className="divide-y divide-slate-100">
        {rows.map(([label, value]) => (
          <div key={label} className={`grid gap-4 px-5 py-2.5 text-sm ${compact ? 'grid-cols-[120px_1fr]' : 'grid-cols-[110px_1fr] sm:grid-cols-[160px_1fr]'}`}>
            <dt className="text-slate-500">{label}</dt>
            <dd className="text-slate-900">{value}</dd>
          </div>
        ))}
        <div className={`grid gap-4 px-5 py-2.5 text-sm ${compact ? 'grid-cols-[120px_1fr]' : 'grid-cols-[110px_1fr] sm:grid-cols-[160px_1fr]'}`}>
          <dt className="text-slate-500">Yêu cầu đặc biệt</dt>
          <dd>{special.length ? <ul className="list-disc space-y-0.5 pl-4 text-slate-900">{special.map((item) => <li key={item}>{item}</li>)}</ul> : <span className="text-slate-500">Không có</span>}</dd>
        </div>
      </dl>
    </Card>
  )
}

const TAB_ORDER: Tab[] = ['consult', 'info', 'evaluate', 'quotes']
/** Số tab được hiện theo trạng thái: Đã tiếp nhận = chỉ Liên hệ; liên hệ được = + Hồ sơ; hồ sơ cũ chờ đánh giá = + Đánh giá; còn lại = đủ */
function stageOf(status: RequestStatus): number {
  if (status === 'RECEIVED') return 1
  if (status === 'CONSULTING' || status === 'AWAITING_CUSTOMER_UPDATE') return 2
  if (status === 'QUALIFIED' || status === 'EVALUATING') return 3
  return 4
}
