import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ArrowRight, CalendarDays, FileText, Inbox, MapPin, Plus, Users, Wallet } from 'lucide-react'
import { StatusBadge } from '../../components/ui/Badge'
import { ButtonLink } from '../../components/ui/Button'
import { useToast } from '../../components/ui/Toast'
import { EVENT_TYPES, QUOTATION_STATUS, REQUEST_STATUS } from '../../constants/status'
import { customerOf, latestQuotations, quotationTotal, visibleQuotations, visibleRequests } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import { cn, date, money, relative } from '../../utils/format'
import { RequestStepper } from '../requests/RequestPanels'
import { emptyRequest, RequestForm, useCreateRequest } from '../requests/RequestForm'
import { packageApi, type ApiPackage } from '../../data/api/operations'

function Heading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="text-brand-gradient text-sm font-semibold">{eyebrow}</p>
        <h1 className="mt-1 font-display text-3xl font-semibold tracking-[-0.01em] text-slate-900 sm:text-4xl">{title}</h1>
        <p className="mt-2 text-slate-500">{description}</p>
      </div>
      {action}
    </div>
  )
}

/** Yêu cầu tổ chức sự kiện của khách hàng kèm tiến trình xử lý */
export function PortalRequestsPage() {
  const { data } = useStore()
  const user = useCurrentUser()
  const requests = visibleRequests(data, user).sort((a, b) => b.created_at.localeCompare(a.created_at))

  return (
    <div>
      <Heading eyebrow="Yêu cầu của tôi" title="Hành trình từ ý tưởng đến sự kiện" description="Theo dõi từng bước xử lý yêu cầu tổ chức sự kiện của bạn."
        action={<ButtonLink to="/khach-hang/yeu-cau/moi" className="rounded-full!" icon={<Plus className="size-4" />}>Gửi yêu cầu mới</ButtonLink>} />
      {!requests.length ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-14 text-center">
          <Inbox className="mx-auto size-12 text-brand-300" />
          <p className="mt-4 text-lg font-semibold text-slate-900">Bạn chưa gửi yêu cầu nào</p>
          <ButtonLink to="/khach-hang/yeu-cau/moi" className="mt-6 rounded-full!">Gửi yêu cầu đầu tiên</ButtonLink>
        </div>
      ) : (
        <div className="space-y-4">
          {requests.map((request) => {
            const quote = latestQuotations(data.quotations.filter((q) => q.event_request_id === request.id && q.status !== 'DRAFT'))[0]
            const event = data.events.find((e) => e.event_request_id === request.id)
            return (
              <div key={request.id} className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
                <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-slate-500">{request.code} · gửi {relative(request.created_at)}</span><StatusBadge map={REQUEST_STATUS} value={request.status} /></div>
                    <h2 className="mt-2 text-lg font-semibold text-slate-900">{request.event_type}</h2>
                    <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-500">
                      <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4" />{date(request.expected_start_time)}</span>
                      <span className="inline-flex items-center gap-1.5"><MapPin className="size-4" />{request.expected_location}</span>
                      <span className="inline-flex items-center gap-1.5"><Users className="size-4" />{request.guest_count} khách</span>
                      <span className="inline-flex items-center gap-1.5"><Wallet className="size-4" />{money(request.expected_budget)}</span>
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {quote && <ButtonLink to={`/khach-hang/bao-gia/${quote.id}`} size="sm" variant={quote.status === 'SENT' ? 'primary' : 'secondary'} icon={<FileText className="size-4" />}>{quote.status === 'SENT' ? 'Phản hồi báo giá' : 'Xem báo giá'}</ButtonLink>}
                    {event && <ButtonLink to={`/khach-hang/su-kien/${event.id}`} size="sm" iconRight={<ArrowRight className="size-4" />}>Theo dõi sự kiện</ButtonLink>}
                  </div>
                </div>
                {(request.status === 'CANCELLED' || request.status === 'REJECTED') && (
                  <div className="border-t border-red-100 bg-red-50/70 px-5 py-3 text-sm text-red-800 sm:px-6">
                    <b className="font-semibold">{request.status === 'CANCELLED' ? 'Lý do hủy' : 'Lý do không tiếp nhận'}:</b>{' '}
                    {request.status_reason || 'Chưa ghi lý do. Vui lòng liên hệ Evora để biết thêm chi tiết.'}
                  </div>
                )}
                <div className="border-t border-slate-100 bg-slate-50/50"><RequestStepper status={request.status} /></div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Danh sách báo giá của khách hàng */
export function PortalQuotesPage() {
  const { data } = useStore()
  const user = useCurrentUser()
  const quotes = latestQuotations(visibleQuotations(data, user))

  return (
    <div>
      <Heading eyebrow="Báo giá của tôi" title="Minh bạch từng hạng mục" description="Xem chi tiết, so sánh phiên bản và phản hồi báo giá trực tuyến." />
      {!quotes.length ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-14 text-center">
          <FileText className="mx-auto size-12 text-brand-300" />
          <p className="mt-4 text-lg font-semibold text-slate-900">Chưa có báo giá</p>
          <p className="mt-1 text-sm text-slate-500">Báo giá sẽ được gửi sau khi chúng tôi tư vấn và đánh giá yêu cầu của bạn.</p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {quotes.map((quote) => {
            const request = data.requests.find((r) => r.id === quote.event_request_id)
            const pending = quote.status === 'SENT'
            return (
              <Link key={quote.id} to={`/khach-hang/bao-gia/${quote.id}`} className={cn('group relative overflow-hidden rounded-2xl border bg-white p-6 transition hover:-translate-y-0.5 hover:shadow-pop', pending ? 'border-fuchsia-200 ring-1 ring-fuchsia-100' : 'border-slate-200/80')}>
                {pending && <span className="absolute top-0 right-0 rounded-bl-2xl bg-brand-gradient px-3 py-1 text-xs font-semibold text-white">Chờ bạn phản hồi</span>}
                <div className="flex items-center gap-2"><span className="text-sm font-semibold text-slate-900">{quote.quotation_code}</span><span className="text-xs text-slate-500">phiên bản {quote.version}</span></div>
                <p className="mt-1 text-sm text-slate-500">{request?.event_type} · {date(request?.expected_start_time)}</p>
                <p className="text-brand-gradient mt-5 text-3xl font-bold tracking-tight">{money(quotationTotal(quote))}</p>
                <p className="mt-1 text-xs text-slate-500">{quote.items.length} hạng mục · hiệu lực đến {date(quote.valid_until)}</p>
                <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
                  <StatusBadge map={QUOTATION_STATUS} value={quote.status} />
                  <span className="inline-flex items-center gap-1 text-sm font-semibold text-brand-600">Xem chi tiết <ArrowRight className="size-4 transition group-hover:translate-x-1" /></span>
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Loại của gói có thể viết khác biểu mẫu ("Gala dinner / Tiệc cuối năm"): so theo phần trước dấu / */
const formType = (type: string) => EVENT_TYPES.find((t) => t === type) ?? EVENT_TYPES.find((t) => t.split('/')[0]!.trim() === type.split('/')[0]!.trim()) ?? ''

/** Gửi yêu cầu tổ chức sự kiện mới từ cổng khách hàng (UC-01) */
export function PortalNewRequestPage() {
  const { data } = useStore()
  const user = useCurrentUser()
  const create = useCreateRequest()
  const navigate = useNavigate()
  const toast = useToast()
  // ?goi=<id>: khách bấm "Yêu cầu theo gói này" ⇒ điền sẵn loại sự kiện, số khách, ngân sách và ghi rõ gói đã chọn
  const [params] = useSearchParams()
  const packageId = params.get('goi')
  const [pkg, setPkg] = useState<ApiPackage | null>(null)
  const [waiting, setWaiting] = useState(!!packageId)
  useEffect(() => { if (packageId) packageApi.get(packageId).then(setPkg).catch(() => setPkg(null)).finally(() => setWaiting(false)) }, [packageId])
  if (waiting) return <p className="py-16 text-center text-sm text-slate-500">Đang tải gói đã chọn…</p>
  return (
    <div className="mx-auto max-w-3xl">
      <Heading eyebrow="Yêu cầu mới" title="Kể cho chúng tôi về sự kiện của bạn" description="Chuyên viên tư vấn sẽ liên hệ trong vòng 24 giờ làm việc." />
      <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-card sm:p-8">
        <RequestForm
          initial={emptyRequest({
            requester_name: user.full_name, requester_email: user.email, requester_phone: user.phone,
            ...(pkg && { event_type: formType(pkg.event_type), guest_count: String(pkg.guest_count), expected_budget: String(pkg.price_total), special_requirements: `Tôi chọn gói “${pkg.name}” (mã ${pkg.code}, ${money(pkg.price_total)}).` }),
          })}
          lockContact
          onCancel={() => navigate(-1)}
          onSubmit={async (values) => {
            try {
              const record = await create(values, customerOf(data, user)?.id)
              toast.success('Đã gửi yêu cầu thành công', `Mã yêu cầu ${record.code}. Chúng tôi sẽ liên hệ sớm!`)
              navigate('/khach-hang/yeu-cau')
            } catch (error) {
              toast.error('Chưa gửi được yêu cầu', (error as Error).message)
            }
          }}
        />
      </div>
    </div>
  )
}
