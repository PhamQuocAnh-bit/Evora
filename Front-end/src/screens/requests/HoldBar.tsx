// Giữ hồ sơ "Chờ tiếp nhận" khi mở – giống chọn ghế khi đặt vé xem phim:
// - CSKH A mở hồ sơ → tự giữ ("Đang xác minh"); màn hình người khác đổi ngay (SSE), họ không mở được hồ sơ.
// - A còn ở trang → tự gia hạn ngầm mỗi 30 giây; A rời trang / đóng tab → nhả ngay, hồ sơ quay lại "Chờ tiếp nhận".
// - A mất mạng / tắt máy → khóa tự hết hạn sau HOLD_SECONDS (90 giây). Tổng thời gian giữ có giới hạn.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Lock, ShieldCheck } from 'lucide-react'
import { Button, ButtonLink } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { useToast } from '../../components/ui/Toast'
import type { ApiHold } from '../../data/api/contracts'
import { requestApi } from '../../data/api/endpoints'
import { apiUrl, session } from '../../data/api/http'
import { useLive } from '../../data/api/live'
import { userName } from '../../data/selectors'
import { useStore } from '../../data/store'

export type HoldState = { phase: 'idle' | 'acquiring' | 'mine' | 'expired' } | { phase: 'other'; hold: ApiHold }

/** Nhả giữ khi rời trang / đóng tab – keepalive để yêu cầu vẫn gửi đi khi trang đang đóng */
function releaseOnLeave(id: string) {
  const token = session.accessToken()
  if (!token) return
  void fetch(apiUrl('events', `/requests/${id}/hold`), { method: 'DELETE', keepalive: true, headers: { authorization: `Bearer ${token}` } }).catch(() => undefined)
}

/**
 * T-709 MINOR: một lời gọi POST /hold đang chờ cho mỗi hồ sơ – hiệu ứng chạy 2 lần (StrictMode, mở lại nhanh) dùng chung,
 * không gửi lần 2 (lần 2 từng bị 409).
 */
const inflight = new Map<string, Promise<HoldOutcome>>()
type HoldOutcome = { mine: true } | { mine: false; hold: ApiHold | null }

function holdOnce(requestId: string): Promise<HoldOutcome> {
  const pending = inflight.get(requestId)
  if (pending) return pending
  const task: Promise<HoldOutcome> = requestApi.hold(requestId)
    .then((): HoldOutcome => ({ mine: true }))
    .catch(async (error: { status?: number }) => {
      // 409 (đang có người giữ / đã đổi trạng thái): im lặng đọc trạng thái giữ hiện tại thay vì báo lỗi
      if (error.status !== 409) return { mine: false, hold: null } as HoldOutcome
      const status = await requestApi.holdStatus(requestId).catch(() => null)
      if (status?.mine) return { mine: true } as HoldOutcome
      return { mine: false, hold: status?.hold ?? null } as HoldOutcome
    })
    .finally(() => inflight.delete(requestId))
  inflight.set(requestId, task)
  return task
}

/** Mở hồ sơ "Chờ tiếp nhận" là giữ; rời trang là nhả */
export function useAutoHold(requestId: string, enabled: boolean): { state: HoldState; retry: () => void } {
  const toast = useToast()
  const [state, setState] = useState<HoldState>({ phase: 'idle' })
  const holding = useRef(false)

  const acquire = useCallback(async () => {
    setState({ phase: 'acquiring' })
    const outcome = await holdOnce(requestId)
    holding.current = outcome.mine
    if (outcome.mine) setState({ phase: 'mine' })
    else if (outcome.hold) setState({ phase: 'other', hold: outcome.hold })
    else setState({ phase: 'idle' })
  }, [requestId])

  useEffect(() => {
    if (!enabled) return
    void acquire()
    const onLeave = () => { if (holding.current) releaseOnLeave(requestId) }
    window.addEventListener('pagehide', onLeave)
    return () => {
      window.removeEventListener('pagehide', onLeave)
      onLeave()
      holding.current = false
    }
  }, [enabled, acquire, requestId])

  // Còn ở trang → gia hạn ngầm mỗi 30 giây
  useEffect(() => {
    if (state.phase !== 'mine') return
    const timer = window.setInterval(async () => {
      try {
        await requestApi.extendHold(requestId)
      } catch (error) {
        holding.current = false
        setState({ phase: 'expired' })
        toast.info('Đã trả hồ sơ về "Chờ tiếp nhận"', (error as Error).message)
      }
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [state.phase, requestId, toast])

  // Đồng nghiệp đang giữ: khi họ rời trang (SSE báo), thử giữ lại cho mình
  useLive((message) => {
    if (message.id === requestId && state.phase === 'other' && !message.held_by) void acquire()
  }, enabled)

  return { state, retry: () => void acquire() }
}

/** Thanh trạng thái trên trang chi tiết khi mình đang giữ */
export function HoldBanner({ state, onRetry }: { state: HoldState; onRetry: () => void }) {
  if (state.phase === 'mine') {
    return (
      <div className="mb-6 flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
        <ShieldCheck className="size-4 shrink-0" />
        <span>Bạn đang <b>xác minh</b> hồ sơ này – đồng nghiệp thấy “Đang xác minh” và không mở được. Rời trang thì hồ sơ tự quay lại “Chờ tiếp nhận”.</span>
      </div>
    )
  }
  if (state.phase === 'expired') {
    return (
      <div className="mb-6 flex items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
        <span>Đã hết thời gian giữ – hồ sơ đã trả về “Chờ tiếp nhận”.</span>
        <Button size="sm" variant="secondary" onClick={onRetry}>Giữ lại</Button>
      </div>
    )
  }
  return null
}

/** Màn hình khi hồ sơ đang được đồng nghiệp xác minh */
export function HeldByOtherScreen({ hold }: { hold: ApiHold }) {
  const { data } = useStore()
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t) }, [])
  const left = Math.max(0, Math.ceil((new Date(hold.until).getTime() - now) / 1000))
  return (
    <Card className="mx-auto mt-10 max-w-lg p-8 text-center">
      <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-amber-100 text-amber-600"><Lock className="size-7" /></span>
      <h1 className="mt-5 text-lg font-semibold text-slate-900">Hồ sơ đang được xác minh</h1>
      <p className="mt-2 text-sm text-slate-600"><b>{userName(data, hold.user_id)}</b> đang mở hồ sơ này. Khi đồng nghiệp rời khỏi, hồ sơ sẽ tự quay lại “Chờ tiếp nhận”{left ? ` (chậm nhất sau ${left} giây nếu họ mất kết nối)` : ''}.</p>
      <ButtonLink to="/app/requests" variant="secondary" icon={<ArrowLeft className="mt-6 size-4" />}>Về danh sách yêu cầu</ButtonLink>
    </Card>
  )
}
