// T-402 / UC-14 (T-404): màn Kế toán – các khoản thanh toán chờ xác nhận (bước 11–17, 12a, 12b) và lịch thanh toán của từng sự kiện.
// Kế toán (`payment.confirm`) chỉ thấy phần thanh toán, không vào chi tiết / Kanban sự kiện. Quản lý (`event.supervise`) chỉ xem.
import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, FileDown, RefreshCw, Wallet } from 'lucide-react'
import { can, PERM } from '../../app/permissions'
import { PageHeader } from '../../components/layout/PageHeader'
import { Button } from '../../components/ui/Button'
import { Card, CardHeader, EmptyState } from '../../components/ui/Card'
import { PAYMENT_METHOD } from '../../data/api/operations'
import { paymentApi, type ApiPendingPayment } from '../../data/api/payments'
import { useApi } from '../../data/api/useApi'
import { useCurrentUser } from '../../data/store'
import { PaymentsApiTab, RejectModal, openFile } from '../events/tabs/PaymentsApiTab'
import { cn, date, dateTime, money } from '../../utils/format'

export function PaymentQueuePage() {
  const api = useApi()
  const user = useCurrentUser()
  const canConfirm = can(user, PERM.PAYMENT_CONFIRM)
  const [list, setList] = useState<ApiPendingPayment[] | null>(null)
  const [eventId, setEventId] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<ApiPendingPayment | null>(null)
  const [version, setVersion] = useState(0)
  const load = useCallback(() => paymentApi.pending().then(setList).catch(() => setList([])), [])
  useEffect(() => { void load() }, [load])
  const refresh = () => { void load(); setVersion((v) => v + 1) }
  return (
    <div className="space-y-6">
      <PageHeader title="Thanh toán của khách" description={canConfirm ? 'Kiểm tra chứng từ và xác nhận số tiền đã nhận' : 'Theo dõi các khoản đang chờ Kế toán xác nhận'}
        actions={<Button variant="secondary" icon={<RefreshCw className="size-4" />} onClick={refresh}>Tải lại</Button>} />
      <Card>
        <CardHeader title="Chờ xác nhận" description={list ? `${list.length} khoản` : undefined} />
        {!list ? <p className="p-6 text-sm text-slate-500">Đang tải…</p> : list.length ? (
          <ul className="divide-y divide-slate-100">
            {list.map((p) => (
              <li key={p.id} className={cn('flex flex-wrap items-center justify-between gap-3 px-5 py-3', eventId === p.event_id && 'bg-blue-50/60')}>
                <button type="button" className="text-left" onClick={() => setEventId(p.event_id)}>
                  <p className="font-medium text-slate-900">{p.event_code} · {p.event_name}</p>
                  <p className="text-xs text-slate-500">Đợt {p.installment_no}: {p.installment_name} ({money(p.installment_amount)}) · ghi nhận {dateTime(p.created_at)}</p>
                  <p className="text-sm"><b className="tabular-nums">{money(p.amount)}</b> · ngày {date(p.paid_at)} · {PAYMENT_METHOD[p.payment_method] ?? p.payment_method}{p.note && <span className="text-slate-500"> · {p.note}</span>}</p>
                </button>
                <span className="flex flex-wrap gap-1">
                  <Button size="sm" variant="ghost" icon={<FileDown className="size-4" />} onClick={() => void api.run(() => openFile(p.evidence_file_id))}>Chứng từ</Button>
                  {canConfirm && <>
                    <Button size="sm" icon={<CheckCircle2 className="size-4" />} onClick={() => void api.run(() => paymentApi.confirm(p.id), 'Đã xác nhận số tiền đã nhận').then((ok) => { if (ok) refresh() })}>Xác nhận</Button>
                    <Button size="sm" variant="secondary" onClick={() => setRejecting(p)}>Từ chối</Button>
                  </>}
                </span>
              </li>
            ))}
          </ul>
        ) : <EmptyState icon={<Wallet className="size-6" />} title="Không có khoản nào chờ xác nhận" />}
      </Card>
      {eventId && <PaymentsApiTab key={`${eventId}-${version}`} event={{ id: eventId, status: 'IN_PROGRESS' }} canManage={false} canConfirm={canConfirm} />}
      {rejecting && <RejectModal record={rejecting} onClose={() => setRejecting(null)} onSaved={() => { setRejecting(null); refresh() }} />}
    </div>
  )
}
