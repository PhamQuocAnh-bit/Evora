import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, History, RefreshCw } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Avatar, Card, CardHeader, EmptyState } from '../../components/ui/Card'
import { Select } from '../../components/ui/Form'
import { EVENT_STATUS, QUOTATION_STATUS, REQUEST_STATUS, TASK_STATUS } from '../../constants/status'
import type { ApiActivity } from '../../data/api/contracts'
import { reportApi } from '../../data/api/endpoints'
import { mapEventStatus, mapQuotationStatus, mapRequestStatus, mapTaskStatus, quotationCode, requestCode } from '../../data/api/mapping'
import { INSTALLMENT_STATUS, type InstallmentStatus } from '../../data/api/payments'
import { useStore } from '../../data/store'
import type { AppData } from '../../types/models'
import { dateTime, relative } from '../../utils/format'

const PAGE = 8
const PLAN_ACTION: Record<string, string> = {
  draft: 'lưu nháp kế hoạch',
  pending_approval: 'gửi kế hoạch chờ xác nhận',
  approved: 'xác nhận kế hoạch',
  revision_requested: 'yêu cầu chỉnh sửa kế hoạch',
}

/** "ai – làm gì" cho một dòng status_histories */
export function describe(item: ApiActivity): string {
  const created = !item.old_status
  switch (item.entity_type) {
    case 'event_request':
      return created ? 'gửi hồ sơ yêu cầu' : `chuyển hồ sơ sang “${REQUEST_STATUS[mapRequestStatus(item.new_status)]?.label ?? item.new_status}”`
    case 'quotation': {
      const status = mapQuotationStatus(item.new_status)
      return `cập nhật báo giá: “${status ? QUOTATION_STATUS[status].label : item.new_status}”`
    }
    case 'event':
      if (created) return 'tạo sự kiện'
      if (item.old_status === item.new_status && item.note) return item.note.charAt(0).toLowerCase() + item.note.slice(1)
      return `chuyển sự kiện sang “${EVENT_STATUS[mapEventStatus(item.new_status)]?.label ?? item.new_status}”`
    case 'event_plan':
      return PLAN_ACTION[item.new_status] ?? `cập nhật kế hoạch (${item.new_status})`
    case 'task': {
      const status = mapTaskStatus(item.new_status)
      return `cập nhật công việc: “${status ? TASK_STATUS[status].label : item.new_status}”`
    }
    case 'payment_installment':
      if (item.old_status === item.new_status && item.note) return item.note.charAt(0).toLowerCase() + item.note.slice(1)
      return `chuyển đợt thanh toán sang “${INSTALLMENT_STATUS[item.new_status as InstallmentStatus]?.label ?? item.new_status}”`
    case 'issue':
      return created ? 'ghi nhận vấn đề' : item.new_status === 'resolved' ? 'giải quyết xong vấn đề' : 'cập nhật vấn đề'
    default:
      return 'cập nhật dữ liệu'
  }
}

export function target(item: ApiActivity): { label: string; to: string } {
  const req = item.request_id
  switch (item.entity_type) {
    case 'event_request': return { label: `${req ? requestCode(req) : 'Hồ sơ'}${item.entity_label ? ` · ${item.entity_label}` : ''}`, to: `/app/requests/${item.entity_id}` }
    case 'quotation': return { label: req ? quotationCode(req) : item.entity_label ?? 'Báo giá', to: `/app/quotations/${item.entity_id}` }
    case 'event_plan': return { label: `Kế hoạch · ${item.entity_label ?? 'sự kiện'}`, to: `/app/events/${item.event_id ?? ''}?tab=plan` }
    case 'task': return { label: item.entity_label ?? 'Công việc', to: `/app/events/${item.event_id ?? ''}?tab=tasks` }
    case 'payment_installment': return { label: item.entity_label ?? 'Đợt thanh toán', to: `/app/events/${item.event_id ?? ''}?tab=payments` }
    case 'issue': return { label: item.entity_label ?? 'Vấn đề', to: `/app/events/${item.event_id ?? ''}?tab=issues` }
    default: return { label: item.entity_label ?? 'Sự kiện', to: `/app/events/${item.event_id ?? item.entity_id}` }
  }
}

export function actorName(data: AppData, item: ApiActivity) {
  if (!item.actor_id) return 'Hệ thống'
  const user = data.users.find((u) => u.id === item.actor_id)
  if (user) return user.full_name
  // Ngoài danh bạ nhân sự: người gửi hồ sơ / phản hồi báo giá là khách hàng
  return item.entity_type === 'event_request' || item.entity_type === 'quotation' ? 'Khách hàng' : 'Người dùng'
}

const TYPES: Record<string, string> = {
  event_request: 'Hồ sơ yêu cầu', quotation: 'Báo giá', event: 'Sự kiện', event_plan: 'Kế hoạch', task: 'Công việc', payment_installment: 'Thanh toán', issue: 'Vấn đề',
}

/** T-703: "Hoạt động gần đây" từ `GET /reports/activity` (status_histories) – Quản lý/Admin toàn bộ, QLSK phạm vi mình */
/** Có `requestId`: lịch sử riêng của một sự kiện (yêu cầu → báo giá → kế hoạch → công việc → thanh toán), lọc được theo loại */
export function LiveActivityFeed({ title = 'Hoạt động gần đây', requestId, version }: { title?: string; requestId?: string; version?: string }) {
  const { data } = useStore()
  const [items, setItems] = useState<ApiActivity[] | null>(null)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [type, setType] = useState('')
  const limit = requestId ? 20 : PAGE

  const load = useCallback(async () => {
    setError('')
    try {
      const page = await reportApi.activity({ limit, offset: 0, request_id: requestId, entity_type: type || undefined })
      setItems(page.items)
      setTotal(page.total)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [limit, requestId, type])
  useEffect(() => { void load() }, [load, version])

  const more = async () => {
    if (!items) return
    setLoadingMore(true)
    setError('')
    try {
      const page = await reportApi.activity({ limit, offset: items.length, request_id: requestId, entity_type: type || undefined })
      setItems([...items, ...page.items.filter((n) => !items.some((o) => o.id === n.id))])
      setTotal(page.total)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <Card>
      <CardHeader title={title} description={items ? `${total} hoạt động` : undefined}
        action={requestId && <div className="w-40"><Select value={type} onChange={(e) => setType(e.target.value)} placeholder="Mọi hoạt động" aria-label="Lọc theo loại hoạt động" options={Object.entries(TYPES).map(([value, label]) => ({ value, label }))} /></div>} />
      {error && !items ? (
        <div className="flex flex-col items-center gap-3 px-5 py-8 text-center text-sm text-slate-600">
          <AlertTriangle className="size-5 text-amber-500" />
          <p>Không tải được hoạt động gần đây. {error}</p>
          <Button size="sm" variant="secondary" icon={<RefreshCw className="size-4" />} onClick={() => void load()}>Tải lại</Button>
        </div>
      ) : !items ? (
        <ul className="animate-pulse space-y-4 px-5 py-4" aria-busy="true" aria-label="Đang tải hoạt động">
          {[0, 1, 2, 3].map((i) => <li key={i} className="flex gap-3"><span className="size-7 rounded-full bg-slate-200" /><span className="h-10 flex-1 rounded bg-slate-100" /></li>)}
        </ul>
      ) : !items.length ? (
        <EmptyState title="Chưa có hoạt động" description="Các thay đổi trạng thái hồ sơ, báo giá, sự kiện và công việc sẽ hiển thị tại đây." icon={<History className="size-6" />} />
      ) : (
        <>
          <ul className="px-5 py-4">
            {items.map((item, index) => {
              const who = actorName(data, item)
              const link = target(item)
              return (
                <li key={item.id} className="relative flex gap-3 pb-5 last:pb-0">
                  {index < items.length - 1 && <span className="absolute top-8 bottom-0 left-[13px] w-px bg-slate-200" />}
                  <Avatar name={who} size="xs" className="mt-0.5 size-7" />
                  <div className="min-w-0 text-sm">
                    <p className="text-slate-700"><b className="font-medium text-slate-900">{who}</b> {describe(item)}</p>
                    <Link to={link.to} className="mt-0.5 block truncate text-xs text-brand-600 hover:underline">{link.label}</Link>
                    {item.note && item.old_status !== item.new_status && <p className="mt-0.5 line-clamp-2 text-xs text-slate-500 italic">“{item.note}”</p>}
                    <time dateTime={item.created_at} title={dateTime(item.created_at)} className="mt-0.5 block text-xs text-slate-500">{relative(item.created_at)}</time>
                  </div>
                </li>
              )
            })}
          </ul>
          {error && (
            <p role="alert" className="border-t border-slate-100 px-5 py-2 text-center text-xs text-amber-700">Không tải thêm được hoạt động. {error}</p>
          )}
          {items.length < total && (
            <div className="border-t border-slate-100 px-5 py-3 text-center">
              <Button size="sm" variant="ghost" onClick={() => void more()} disabled={loadingMore}>{loadingMore ? 'Đang tải…' : `Xem thêm (${total - items.length})`}</Button>
            </div>
          )}
        </>
      )}
    </Card>
  )
}
