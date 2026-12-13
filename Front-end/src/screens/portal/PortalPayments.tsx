// T-402 / UC-14 (T-404, PM Q-T402-5): khách xem lịch thanh toán của sự kiện mình, tải chứng từ (ủy nhiệm chi) cho từng đợt
// ⇒ báo Kế toán + QLSK, hiển thị "Đã gửi chứng từ – chờ ghi nhận". Khách không tự tạo khoản thanh toán; không thấy thông tin nội bộ.
import { useCallback, useEffect, useState } from 'react'
import { Upload, Wallet } from 'lucide-react'
import { Badge } from '../../components/ui/Badge'
import { useToast } from '../../components/ui/Toast'
import { INSTALLMENT_STATUS, paymentApi, type ApiPaymentView } from '../../data/api/payments'
import { FILE_ACCEPT, fileApi, fileProblem } from '../../data/api/tasks'
import { date, dateTime, money } from '../../utils/format'

export function PortalPayments({ eventId, closed }: { eventId: string; closed: boolean }) {
  const toast = useToast()
  const [view, setView] = useState<ApiPaymentView | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const load = useCallback(() => paymentApi.view(eventId).then(setView).catch(() => setView(null)), [eventId])
  useEffect(() => { void load() }, [load])
  const send = async (installmentId: string, file: File) => {
    const problem = fileProblem(file)
    if (problem) { toast.error(problem); return }
    setBusy(installmentId)
    try {
      const done = await fileApi.upload(file, 'payment', installmentId, 'payment_proof')
      await paymentApi.customerProof(installmentId, done.id)
      toast.success('Đã gửi chứng từ – Evora sẽ kiểm tra và xác nhận')
      await load()
    } catch (e) {
      toast.error((e as { detail?: string }).detail ?? (e as Error).message ?? 'Không gửi được chứng từ')
    } finally { setBusy(null) }
  }
  const paid = view?.paid_total ?? 0, total = view?.required_total ?? 0
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
      <div className="flex items-center justify-between"><p className="font-semibold text-slate-900">Lịch thanh toán</p><Wallet className="size-5 text-slate-300" /></div>
      <p className="mt-3 text-sm text-slate-500">Đã thanh toán</p>
      <p className="text-xl font-semibold text-slate-900">{money(paid)} <span className="text-sm font-normal text-slate-500">/ {money(total)}</span></p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-500" style={{ width: `${(paid / Math.max(1, total)) * 100}%` }} /></div>
      <ul className="mt-4 space-y-3">
        {view?.installments.map((i) => {
          const st = INSTALLMENT_STATUS[i.status]
          const canSend = !closed && i.status !== 'confirmed'
          return (
            <li key={i.id} className="space-y-1 text-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-slate-800">{i.name}</p>
                  <p className="text-xs text-slate-500">{i.status === 'confirmed' ? `Đã thanh toán${i.paid_at ? ` ${date(i.paid_at)}` : ''}` : `Hạn ${date(i.due_date)}${i.paid_amount ? ` · đã nhận ${money(i.paid_amount)}` : ''}`}</p>
                </div>
                <div className="shrink-0 text-right"><p className="font-medium tabular-nums">{money(i.amount)}</p><Badge tone={st.tone}>{st.label}</Badge></div>
              </div>
              {i.customer_proof_at && i.status !== 'confirmed' && <p className="text-xs font-medium text-blue-700">Đã gửi chứng từ {dateTime(i.customer_proof_at)} – chờ ghi nhận</p>}
              {canSend && (
                <label className={`inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-blue-700 hover:underline ${busy ? 'pointer-events-none opacity-50' : ''}`}>
                  <input type="file" accept={FILE_ACCEPT} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void send(i.id, f) }} />
                  <Upload className="size-3.5" />{busy === i.id ? 'Đang gửi…' : 'Gửi chứng từ thanh toán'}
                </label>
              )}
            </li>
          )
        })}
        {view && !view.installments.length && <li className="text-sm text-slate-500">Chưa có lịch thanh toán.</li>}
        {!view && <li className="text-sm text-slate-500">Đang tải…</li>}
      </ul>
    </div>
  )
}
