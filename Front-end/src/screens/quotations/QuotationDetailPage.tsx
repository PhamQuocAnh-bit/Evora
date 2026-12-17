import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { CalendarPlus, EyeOff, Pencil, Send, UserRound } from 'lucide-react'
import { NotFound } from '../../app/guards'
import { can, PERM } from '../../app/permissions'
import { useReloadOnMiss } from '../../data/api/useReloadOnMiss'
import { PageHeader } from '../../components/layout/PageHeader'
import { StatusBadge } from '../../components/ui/Badge'
import { Button, ButtonLink } from '../../components/ui/Button'
import { Alert, Card, CardHeader } from '../../components/ui/Card'
import { useToast } from '../../components/ui/Toast'
import { QUOTATION_STATUS } from '../../constants/status'
import { quotationApi } from '../../data/api/endpoints'
import { useApi } from '../../data/api/useApi'
import { quotationBreakdown, quotationCost, quotationTotal, userName } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import { cn, date, dateTime, daysUntil, money } from '../../utils/format'
import { stageLink } from '../../app/lifecycle'
import { CreateEventModal } from '../events/CreateEventModal'
import { PdfButton } from '../../pdf/PdfButton'
import { quotationPdf } from '../../pdf/quotationPdf'
import { MarginPanel } from './QuotationItemsEditor'
import { QuotationDocument, type QuoteAudience } from './QuotationDocument'

/** Chi tiết báo giá trong hệ thống nội bộ (khách hàng xem tại cổng khách hàng) */
export function QuotationDetailPage() {
  const { id } = useParams()
  const { data, commit } = useStore()
  const user = useCurrentUser()
  const navigate = useNavigate()
  const toast = useToast()
  const [creating, setCreating] = useState(false)
  // Tách bản gửi khách và bản nội bộ: mặc định là đúng bản khách nhận
  const [audience, setAudience] = useState<QuoteAudience>('customer')
  const api = useApi()

  const quote = data.quotations.find((item) => item.id === id)
  // Không có trong store (tạo sau lúc đăng nhập) ⇒ tải lại một lần trước khi báo không tìm thấy
  const lookup = useReloadOnMiss(id, !!quote)
  if (!quote) return lookup === 'loading' ? <p className="py-16 text-center text-sm text-slate-500">Đang tải…</p> : <NotFound />

  const request = data.requests.find((item) => item.id === quote.event_request_id)!
  const customer = data.customers.find((item) => item.id === request.customer_id)
  const versions = data.quotations.filter((item) => item.quotation_code === quote.quotation_code).sort((a, b) => b.version - a.version)
  const responses = data.quotationResponses.filter((item) => versions.some((v) => v.id === item.quotation_id))
  const event = data.events.find((item) => item.quotation_id === quote.id)
  const isLatest = versions[0]?.id === quote.id
  // Theo quyền như máy chủ: người phụ trách hồ sơ hoặc người giám sát
  const isManager = api.apiMode ? can(user, PERM.QUOTATION_MANAGE) && (request.assigned_manager_id === user.id || can(user, PERM.EVENT_SUPERVISE)) : user.role === 'MANAGER'
  // Hồ sơ đã bị từ chối / trả về CSKH ⇒ bản nháp không gửi được
  const sendable = !api.apiMode || request.status === 'EVALUATED'
  const requestClosed = ['REJECTED', 'CANCELLED'].includes(request.status)
  // Máy chủ chỉ trả giá vốn cho người có quyền báo giá / giám sát; không có thì chỉ còn bản khách
  const seesCost = quote.items.some((item) => (item.unit_cost ?? 0) > 0)

  const sendDraft = () => {
    if (api.apiMode) {
      api.run(() => quotationApi.send(quote.id), 'Đã gửi báo giá cho khách hàng')
      return
    }
    const now = new Date().toISOString()
    commit((draft) => {
      const target = draft.quotations.find((item) => item.id === quote.id)
      if (target) { target.status = 'SENT'; target.sent_at = now }
      const req = draft.requests.find((item) => item.id === request.id)
      if (req) { req.status = 'QUOTED'; req.updated_at = now }
    }, { entity_type: 'QUOTATION', entity_id: quote.id, action: 'Gửi báo giá cho khách hàng', from_status: 'DRAFT', to_status: 'SENT' })
    toast.success('Đã gửi báo giá cho khách hàng')
  }

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Sự kiện', to: stageLink('all') }, { label: request.code, to: `/app/requests/${request.id}` }, { label: `${quote.quotation_code} · v${quote.version}` }]}
        title={<span className="flex flex-wrap items-center gap-3">Báo giá {quote.quotation_code}<StatusBadge map={QUOTATION_STATUS} value={quote.status} /></span>}
        meta={<><span>Phiên bản {quote.version}</span><span>Lập bởi {userName(data, quote.created_by)}</span><span>Yêu cầu <Link to={`/app/requests/${request.id}`} className="text-brand-600 hover:underline">{request.code}</Link></span></>}
        actions={<>
          <PdfButton make={() => quotationPdf(quote, request, customer, audience)}>{audience === 'internal' ? 'PDF nội bộ' : 'PDF gửi khách'}</PdfButton>
          {isManager && quote.status === 'DRAFT' && <ButtonLink to={`/app/quotations/${quote.id}/edit`} variant="secondary" icon={<Pencil className="size-4" />}>Chỉnh sửa</ButtonLink>}
          {isManager && quote.status === 'DRAFT' && sendable && <Button icon={<Send className="size-4" />} onClick={sendDraft}>Gửi khách hàng</Button>}
          {isManager && isLatest && !requestClosed && ['REVISION_REQUESTED', 'SENT', 'EXPIRED'].includes(quote.status) && <ButtonLink to={`/app/quotations/${quote.id}/edit`} variant={quote.status === 'REVISION_REQUESTED' ? 'primary' : 'secondary'} icon={<Pencil className="size-4" />}>Tạo phiên bản mới</ButtonLink>}
          {/* 06/12/2026: chỉ hồ sơ đã được Quản lý duyệt mới tạo sự kiện */}
          {isManager && quote.status === 'ACCEPTED' && !event && (request.status === 'APPROVED' || !api.apiMode
            ? <Button icon={<CalendarPlus className="size-4" />} onClick={() => setCreating(true)}>Tạo sự kiện</Button>
            : request.status === 'AWAITING_APPROVAL' && <ButtonLink to={`/app/requests/${request.id}`} variant="secondary">Duyệt hồ sơ trước khi tạo sự kiện</ButtonLink>)}
          {event && <ButtonLink to={`/app/events/${event.id}`} variant="secondary" icon={<CalendarPlus className="size-4" />}>Xem sự kiện</ButtonLink>}
        </>}
      />

      {quote.status === 'DRAFT' && !sendable && <div className="mb-6"><Alert tone="amber" title="Chưa gửi được báo giá nháp này">Hồ sơ không còn ở bước lập báo giá{requestClosed ? ' (đã bị từ chối hoặc hủy)' : ''}. Xem trạng thái tại <Link to={`/app/requests/${request.id}`} className="font-semibold underline">{request.code}</Link>.</Alert></div>}
      {quote.status === 'EXPIRED' && requestClosed && <div className="mb-6"><Alert tone="gray" title="Báo giá không còn hiệu lực">Hồ sơ {request.code} đã bị từ chối hoặc hủy{request.status_reason ? `: ${request.status_reason}` : '.'}</Alert></div>}
      {quote.status === 'EXPIRED' && !requestClosed && <div className="mb-6"><Alert tone="gray" title="Báo giá đã hết hiệu lực">Khách hàng không thể phản hồi báo giá này nữa. Lập phiên bản mới với thời hạn mới để gửi lại.</Alert></div>}
      {quote.status === 'SENT' && daysUntil(quote.valid_until) < 0 && <div className="mb-6"><Alert tone="amber" title="Báo giá đã quá thời hạn hiệu lực">Khách hàng sẽ không xác nhận được báo giá này. Lập phiên bản mới với thời hạn mới để gửi lại.</Alert></div>}
      {!isLatest &&<div className="mb-6"><Alert tone="gray" title="Đây là phiên bản cũ">Báo giá đã có phiên bản mới hơn. <button className="font-semibold text-brand-600" onClick={() => navigate(`/app/quotations/${versions[0].id}`)}>Xem phiên bản {versions[0].version}</button></Alert></div>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          {seesCost && (
            <div role="tablist" aria-label="Phiên bản báo giá" className="grid gap-2 sm:grid-cols-2">
              {([['customer', 'Bản gửi khách hàng', 'Đúng những gì khách thấy: không giá vốn, chỉ dòng đã đánh dấu', <UserRound key="c" className="size-5" />], ['internal', 'Bản nội bộ', 'Thêm giá vốn, lợi nhuận và toàn bộ chi tiết thực hiện', <EyeOff key="i" className="size-5" />]] as const).map(([value, title, hint, icon]) => (
                <button key={value} role="tab" aria-selected={audience === value} onClick={() => setAudience(value)}
                  className={cn('flex items-center gap-3 rounded-xl border p-3 text-left transition', audience === value ? (value === 'internal' ? 'border-red-500 bg-red-50 text-red-800 ring-1 ring-red-500' : 'border-brand-500 bg-brand-50 text-brand-800 ring-1 ring-brand-500') : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300')}>
                  {icon}<span><span className="block text-sm font-semibold">{title}</span><span className="block text-xs opacity-80">{hint}</span></span>
                </button>
              ))}
            </div>
          )}
          <QuotationDocument quote={quote} request={request} customer={customer} audience={audience} />
        </div>
        <aside className="space-y-6">
          {audience === 'internal' && <MarginPanel net={quotationBreakdown(quote).taxable} cost={quotationCost(quote)} />}
          <Card>
            <CardHeader title="Lịch sử phiên bản" description={`${versions.length} phiên bản`} />
            <ul className="p-2">
              {versions.map((version) => (
                <li key={version.id}>
                  <Link to={`/app/quotations/${version.id}`} className={cn('flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 transition', version.id === quote.id ? 'bg-brand-50' : 'hover:bg-slate-50')}>
                    <div><p className="text-sm font-medium text-slate-900">Phiên bản {version.version}</p><p className="text-xs text-slate-500">{date(version.sent_at ?? version.created_at)} · {money(quotationTotal(version))}</p></div>
                    <StatusBadge map={QUOTATION_STATUS} value={version.status} />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Phản hồi của khách hàng" />
            {!responses.length ? <p className="px-5 py-6 text-sm text-slate-500">Chưa có phản hồi.</p> : (
              <ul className="space-y-4 px-5 py-4">
                {responses.map((response) => (
                  <li key={response.id} className="text-sm">
                    <div className="flex items-center gap-2"><StatusBadge map={QUOTATION_STATUS} value={response.response_type} /><span className="text-xs text-slate-500">v{versions.find((v) => v.id === response.quotation_id)?.version} · {dateTime(response.created_at)}</span></div>
                    {response.content && <p className="mt-1.5 rounded-lg bg-slate-50 px-3 py-2 whitespace-pre-line text-slate-700">{response.content}</p>}
                    {response.response_type === 'REVISION_REQUESTED' && (
                      <ul className="mt-1.5 space-y-1">
                        {(versions.find((v) => v.id === response.quotation_id)?.revision_requests ?? []).map((r) => (
                          <li key={r.id} className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900"><b>{r.item_name}:</b> {r.request}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </aside>
      </div>

      {creating && <CreateEventModal quotation={quote} open={creating} onClose={() => setCreating(false)} />}
    </>
  )
}
