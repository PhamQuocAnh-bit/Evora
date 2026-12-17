import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeft, Check, CheckCircle2, MessageSquareWarning, XCircle } from 'lucide-react'
import { NotFound } from '../../app/guards'
import { useReloadOnMiss } from '../../data/api/useReloadOnMiss'
import { StatusBadge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Alert } from '../../components/ui/Card'
import { Textarea } from '../../components/ui/Form'
import { Modal } from '../../components/ui/Overlay'
import { useToast } from '../../components/ui/Toast'
import { QUOTATION_STATUS } from '../../constants/status'
import { quotationApi } from '../../data/api/endpoints'
import { useApi } from '../../data/api/useApi'
import { quotationTotal, visibleQuotations } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { QuotationResponse } from '../../types/models'
import { cn, date, dateTime, daysUntil, money, uid } from '../../utils/format'
import { PdfButton } from '../../pdf/PdfButton'
import { quotationPdf } from '../../pdf/quotationPdf'
import { QuotationDocument } from '../quotations/QuotationDocument'

type ResponseType = QuotationResponse['response_type']
const RESPONSE: Record<ResponseType, { title: string; button: string; tone: 'success' | 'primary' | 'danger' }> = {
  ACCEPTED: { title: 'Đồng ý báo giá', button: 'Xác nhận đồng ý', tone: 'success' },
  REVISION_REQUESTED: { title: 'Yêu cầu điều chỉnh báo giá', button: 'Gửi yêu cầu điều chỉnh', tone: 'primary' },
  REJECTED: { title: 'Từ chối báo giá', button: 'Từ chối', tone: 'danger' },
}

/** UC-06: khách hàng xem và phản hồi báo giá */
export function PortalQuotePage() {
  const { id } = useParams()
  const { data, commit } = useStore()
  const user = useCurrentUser()
  const toast = useToast()
  const [responding, setResponding] = useState<ResponseType | null>(null)
  const [comment, setComment] = useState('')
  // UC-06 11a: hạng mục khách chọn điều chỉnh → nội dung điều chỉnh
  const [revisionDraft, setRevisionDraft] = useState<Record<string, string>>({})
  const api = useApi()

  const quote = visibleQuotations(data, user).find((item) => item.id === id)
  // Không có trong store (tạo sau lúc đăng nhập) ⇒ tải lại một lần trước khi báo không tìm thấy
  const lookup = useReloadOnMiss(id, !!quote)
  if (!quote) return lookup === 'loading' ? <p className="py-16 text-center text-sm text-slate-500">Đang tải…</p> : <NotFound />

  const request = data.requests.find((item) => item.id === quote.event_request_id)!
  const customer = data.customers.find((item) => item.id === request.customer_id)
  const versions = data.quotations.filter((item) => item.quotation_code === quote.quotation_code && item.status !== 'DRAFT').sort((a, b) => b.version - a.version)
  const event = data.events.find((item) => item.quotation_id === quote.id)
  const left = daysUntil(quote.valid_until)
  // UC-06 7a: hết hiệu lực thì khóa mọi thao tác phản hồi (máy chủ cũng từ chối)
  const requestClosed = ['REJECTED', 'CANCELLED'].includes(request.status) && quote.status !== 'REJECTED'
  const expired = quote.status === 'EXPIRED' || (quote.status === 'SENT' && left < 0)
  const chosen = Object.entries(revisionDraft)
  const close = () => { setResponding(null); setComment(''); setRevisionDraft({}) }

  const respond = () => {
    if (!responding || expired) return
    const message = comment.trim()
    const revisions = chosen.map(([itemId, request]) => ({ quotation_item_id: itemId, request: request.trim() }))
    if (responding === 'REJECTED' && !message) { toast.error('Vui lòng nhập lý do từ chối', 'Lý do giúp chúng tôi cải thiện đề xuất cho bạn.'); return }
    if (responding === 'REVISION_REQUESTED') {
      if (!revisions.length) { toast.error('Chọn hạng mục cần điều chỉnh', 'Đánh dấu ít nhất một hạng mục và ghi nội dung muốn thay đổi.'); return }
      if (revisions.some((r) => !r.request)) { toast.error('Thiếu nội dung điều chỉnh', 'Nhập nội dung cho từng hạng mục đã chọn.'); return }
    }
    if (api.apiMode) {
      const type = responding.toLowerCase() as 'accepted' | 'revision_requested' | 'rejected'
      api.run(() => quotationApi.respond(quote.id, { response_type: type, message: message || undefined, revisions: type === 'revision_requested' ? revisions : [] }), 'Đã gửi phản hồi', responding === 'ACCEPTED' ? 'Cảm ơn bạn! Chúng tôi sẽ khởi tạo sự kiện ngay.' : 'Đội ngũ sẽ xem xét và liên hệ lại với bạn.')
        .then((ok) => { if (ok) close() })
      return
    }
    const now = new Date().toISOString()
    commit((draft) => {
      draft.quotationResponses.push({ id: uid('qr'), quotation_id: quote.id, response_type: responding, content: message, created_at: now })
      const target = draft.quotations.find((item) => item.id === quote.id)
      if (target) {
        target.status = responding
        target.responded_at = now
        target.revision_requests = responding === 'REVISION_REQUESTED' ? revisions.map((r) => ({ id: uid('rv'), item_id: r.quotation_item_id, item_name: quote.items.find((i) => i.id === r.quotation_item_id)?.name ?? '', request: r.request, created_at: now })) : []
      }
      const req = draft.requests.find((item) => item.id === request.id)
      if (req) { req.status = responding === 'ACCEPTED' ? 'AWAITING_APPROVAL' : responding === 'REJECTED' ? 'REJECTED' : 'QUOTED'; req.updated_at = now }
      draft.notifications.unshift({ id: uid('n'), user_role: 'MANAGER', title: `Khách hàng: ${RESPONSE[responding].title.toLowerCase()}`, body: `${quote.quotation_code} · v${quote.version}`, link: `/app/quotations/${quote.id}`, read: false, created_at: now })
    }, { entity_type: 'QUOTATION', entity_id: quote.id, action: RESPONSE[responding].title, from_status: quote.status, to_status: responding, note: message })
    toast.success('Đã gửi phản hồi', responding === 'ACCEPTED' ? 'Cảm ơn bạn! Chúng tôi sẽ khởi tạo sự kiện ngay.' : 'Đội ngũ sẽ xem xét và liên hệ lại với bạn.')
    close()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/khach-hang/bao-gia" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4" /> Báo giá của tôi</Link>
        <PdfButton size="sm" make={() => quotationPdf(quote, request, customer, 'customer')}>Tải báo giá PDF</PdfButton>
      </div>

      {requestClosed && <Alert tone="red" icon={<XCircle className="size-4" />} title={request.status === 'REJECTED' ? 'Yêu cầu sự kiện không được tiếp nhận' : 'Yêu cầu sự kiện đã hủy'}>Báo giá này không còn hiệu lực.{request.status_reason ? ` Lý do: ${request.status_reason}` : ''}</Alert>}
      {expired && !requestClosed && <Alert tone="gray" icon={<XCircle className="size-4" />} title="Báo giá đã hết hiệu lực">Báo giá này hết hiệu lực ngày {date(quote.valid_until)} nên không thể xác nhận. Chuyên viên của Evora sẽ gửi bạn phiên bản mới.</Alert>}
      {quote.status === 'SENT' && !expired && !requestClosed && (
        <div className="relative overflow-hidden rounded-3xl bg-ink-950 p-6 text-white sm:p-8">
          <div className="absolute -top-20 -right-10 size-72 rounded-full bg-fuchsia-500/30 blur-3xl" />
          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="text-sm text-white/60">Tổng giá trị báo giá</p>
              <p className="mt-1 text-4xl font-semibold tracking-tight">{money(quotationTotal(quote))}</p>
              <p className={cn('mt-2 text-sm', left <= 3 ? 'text-amber-300' : 'text-white/60')}>{left >= 0 ? `Báo giá còn hiệu lực ${left} ngày (đến ${date(quote.valid_until)})` : 'Báo giá đã hết hiệu lực'}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" className="rounded-full! text-white! ring-1 ring-white/25 hover:bg-white/10!" icon={<XCircle className="size-4" />} onClick={() => setResponding('REJECTED')}>Từ chối</Button>
              <Button variant="ghost" className="rounded-full! text-white! ring-1 ring-white/25 hover:bg-white/10!" icon={<MessageSquareWarning className="size-4" />} onClick={() => setResponding('REVISION_REQUESTED')}>Yêu cầu điều chỉnh</Button>
              <Button size="lg" className="rounded-full! bg-brand-gradient! shadow-lg shadow-fuchsia-500/30" icon={<CheckCircle2 className="size-4" />} onClick={() => setResponding('ACCEPTED')}>Đồng ý báo giá</Button>
            </div>
          </div>
        </div>
      )}
      {quote.status === 'ACCEPTED' && !requestClosed && <Alert tone="green" icon={<CheckCircle2 className="size-4" />} title="Bạn đã đồng ý báo giá này">{event ? <>Sự kiện đã được khởi tạo. <Link to={`/khach-hang/su-kien/${event.id}`} className="font-semibold underline">Theo dõi sự kiện</Link></> : 'Chúng tôi đang khởi tạo sự kiện và sẽ thông báo cho bạn.'}</Alert>}
      {quote.status === 'REVISION_REQUESTED' && <Alert tone="amber" title="Đang chờ báo giá điều chỉnh">Đội ngũ đã nhận yêu cầu điều chỉnh và sẽ gửi phiên bản mới sớm nhất.</Alert>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <QuotationDocument quote={quote} request={request} customer={customer} />
        <aside className="space-y-4">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
            <p className="font-semibold text-slate-900">Các phiên bản</p>
            <ul className="mt-3 space-y-1.5">
              {versions.map((version) => (
                <li key={version.id}>
                  <Link to={`/khach-hang/bao-gia/${version.id}`} className={cn('flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm transition', version.id === quote.id ? 'bg-brand-50 ring-1 ring-brand-200' : 'hover:bg-slate-50')}>
                    <span><b className="font-medium text-slate-900">v{version.version}</b> <span className="text-xs text-slate-500">· {date(version.sent_at)}</span></span>
                    <StatusBadge map={QUOTATION_STATUS} value={version.status} />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 text-sm">
            <p className="font-semibold text-slate-900">Phản hồi của bạn</p>
            {data.quotationResponses.filter((r) => versions.some((v) => v.id === r.quotation_id)).map((response) => (
              <div key={response.id} className="mt-3 border-t border-slate-100 pt-3">
                <StatusBadge map={QUOTATION_STATUS} value={response.response_type} />
                {response.content && <p className="mt-1.5 whitespace-pre-line text-slate-600">{response.content}</p>}
                {response.response_type === 'REVISION_REQUESTED' && (versions.find((v) => v.id === response.quotation_id)?.revision_requests ?? []).map((r) => (
                  <p key={r.id} className="mt-1 text-slate-600"><b className="font-medium">{r.item_name}:</b> {r.request}</p>
                ))}
                <p className="mt-1 text-xs text-slate-500">{dateTime(response.created_at)}</p>
              </div>
            ))}
          </div>
        </aside>
      </div>

      <Modal
        open={!!responding}
        onClose={close}
        title={responding ? RESPONSE[responding].title : ''}
        description={`${quote.quotation_code} · v${quote.version} · ${money(quotationTotal(quote))}`}
        footer={responding && <><Button variant="secondary" onClick={close}>Hủy</Button><Button variant={RESPONSE[responding].tone} icon={<Check className="size-4" />} disabled={api.busy} onClick={respond}>{RESPONSE[responding].button}</Button></>}
      >
        {responding === 'ACCEPTED' && <Alert tone="green">Khi đồng ý, chúng tôi sẽ khởi tạo sự kiện chính thức và bạn có thể theo dõi tiến độ ngay trên cổng khách hàng.</Alert>}
        {responding === 'REVISION_REQUESTED' && (
          <div className="space-y-2">
            <p className="text-sm text-slate-600">Chọn hạng mục muốn điều chỉnh và ghi nội dung cụ thể <span className="text-red-500">*</span></p>
            <ul className="max-h-72 space-y-2 overflow-y-auto">
              {quote.items.map((item) => {
                const checked = item.id in revisionDraft
                return (
                  <li key={item.id} className={cn('rounded-xl border p-3 text-sm', checked ? 'border-brand-300 bg-brand-50/50' : 'border-slate-200')}>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input type="checkbox" checked={checked} onChange={(e) => setRevisionDraft((draft) => { const next = { ...draft }; if (e.target.checked) next[item.id] = ''; else delete next[item.id]; return next })} />
                      <span className="flex-1 font-medium text-slate-900">{item.name}</span>
                      <span className="text-xs text-slate-500 tabular-nums">{money(item.quantity * (item.days ?? 1) * item.unit_price)}</span>
                    </label>
                    {checked && <Textarea className="mt-2" rows={2} maxLength={2000} value={revisionDraft[item.id]} onChange={(e) => setRevisionDraft((draft) => ({ ...draft, [item.id]: e.target.value }))} placeholder="Nội dung muốn điều chỉnh (số lượng, đơn giá, thay đổi dịch vụ...)" />}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
        <div className="mt-4"><Textarea rows={3} maxLength={5000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={responding === 'REJECTED' ? 'Lý do từ chối *' : responding === 'REVISION_REQUESTED' ? 'Ghi chú chung (không bắt buộc)' : 'Lời nhắn (không bắt buộc)'} /></div>
      </Modal>
    </div>
  )
}
