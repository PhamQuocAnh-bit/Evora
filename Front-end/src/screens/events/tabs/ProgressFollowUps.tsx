// 12/12/2026: các việc người khác đang chờ xử lý, nằm gọn cuối tab "Tiến độ công việc" (không mở lại tab riêng):
// khoản chi nhân viên gửi chờ duyệt, kế hoạch thu tiền của khách.
// Mỗi mục thu gọn mặc định, chỉ tải nội dung khi mở; liên kết từ thông báo (?tab=costs…) mở sẵn đúng mục.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { can, PERM } from '../../../app/permissions'
import { Badge } from '../../../components/ui/Badge'
import { Card } from '../../../components/ui/Card'
import { opsApi } from '../../../data/api/operations'
import { paymentApi } from '../../../data/api/payments'
import { useCurrentUser } from '../../../data/store'
import type { EventRecord } from '../../../types/models'
import { cn } from '../../../utils/format'
import { CostEstimateTab } from './CostEstimateTab'
import { PaymentsApiTab } from './PaymentsApiTab'

export type FollowUp = 'costs' | 'payments'

export function ProgressFollowUps({ event, isOwner, isManager, initial }: { event: EventRecord; isOwner: boolean; isManager: boolean; initial?: FollowUp }) {
  const user = useCurrentUser()
  const canManage = isOwner || isManager
  const [open, setOpen] = useState<FollowUp[]>(initial ? [initial] : [])
  const [hints, setHints] = useState<Partial<Record<FollowUp, string>>>({})
  const box = useRef<HTMLDivElement>(null)

  // Nhãn "đang chờ" trên từng mục – lỗi lẻ thì chỉ bỏ nhãn, mở mục ra vẫn thấy lỗi thật
  useEffect(() => {
    let alive = true
    const hint = (key: FollowUp, text: string) => { if (alive && text) setHints((h) => ({ ...h, [key]: text })) }
    if (canManage) {
      void opsApi.costEstimate(event.id).then((v) => hint('costs', v.pending_count ? `${v.pending_count} khoản chờ duyệt` : '')).catch(() => undefined)
      void paymentApi.view(event.id).then((v) => hint('payments', !v.installments.length ? 'Chưa lập kế hoạch thu' : v.overdue_count ? `${v.overdue_count} đợt quá hạn` : '')).catch(() => undefined)
    }
    return () => { alive = false }
  }, [event.id, canManage])

  // Mở từ thông báo khi đang ở sẵn trang sự kiện ⇒ mở đúng mục và cuộn tới
  useEffect(() => {
    if (!initial) return
    setOpen((list) => (list.includes(initial) ? list : [...list, initial]))
    box.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [initial])

  const sections: { key: FollowUp; title: string; description: string; body: () => ReactNode }[] = [
    ...(canManage ? [
      {
        key: 'costs' as const, title: 'Chi phí thực hiện', description: 'Dự toán và các khoản chi nhân viên gửi – duyệt hoặc từ chối.',
        body: () => <CostEstimateTab event={event} canManage />,
      },
      {
        key: 'payments' as const, title: 'Thanh toán của khách hàng', description: 'Các đợt thu theo báo giá; Kế toán xác nhận số tiền đã nhận.',
        body: () => <PaymentsApiTab event={event} canManage={isOwner} canConfirm={can(user, PERM.PAYMENT_CONFIRM)} />,
      },
    ] : []),
  ]

  if (!sections.length) return null
  return (
    <div ref={box} className="scroll-mt-24 space-y-3">
      {sections.map(({ key, title, description, body }) => {
        const isOpen = open.includes(key)
        return (
          <Card key={key} className="overflow-hidden">
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen((list) => (isOpen ? list.filter((k) => k !== key) : [...list, key]))} className="flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-slate-50">
              <ChevronDown className={cn('size-4 shrink-0 text-slate-400 transition', !isOpen && '-rotate-90')} />
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-900">{title}</span><span className="block text-xs text-slate-500">{description}</span></span>
              {hints[key] && <Badge tone="amber">{hints[key]}</Badge>}
            </button>
            {isOpen && <div className="border-t border-slate-100 bg-slate-50/50 p-4">{body()}</div>}
          </Card>
        )
      })}
    </div>
  )
}
