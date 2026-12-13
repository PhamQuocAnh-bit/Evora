import { useEffect, useRef } from 'react'
import { useToast } from '../../components/ui/Toast'
import { userName } from '../selectors'
import { useStore } from '../store'
import { requestApi } from './endpoints'
import { mapRequestStatus } from './mapping'
import { isMissingStatus } from './useRequestById'

/**
 * Giữ màn hình chi tiết yêu cầu luôn mới: kiểm tra lại máy chủ mỗi 15 giây và khi người dùng quay lại tab.
 * Nếu người khác vừa đổi trạng thái / tiếp nhận, tải lại dữ liệu và báo cho người đang xem –
 * tránh việc 2 nhân viên cùng nhìn thấy "Chờ tiếp nhận" đã cũ.
 * (Quyết định cuối cùng vẫn ở máy chủ: thao tác ghi kiểm tra trạng thái trong giao dịch.)
 */
export function useRequestFreshness(
  request: { id: string; status: string; received_by?: string; updated_at: string } | undefined,
  /** Đọc lại đúng hồ sơ này (useRequestById.refresh) – không tải lại toàn bộ dữ liệu (T-705); bỏ trống ⇒ reload() */
  refreshOne?: () => Promise<void>,
) {
  const { apiMode, reload, data, user } = useStore()
  const refreshRef = useRef(refreshOne)
  refreshRef.current = refreshOne
  const toast = useToast()
  const latest = useRef(request)
  latest.current = request

  useEffect(() => {
    if (!apiMode || !request) return
    const terminal = ['EVENT_CREATED', 'REJECTED', 'CANCELLED'].includes(request.status)
    if (terminal) return
    let busy = false
    const check = async () => {
      const current = latest.current
      if (busy || !current || document.visibilityState !== 'visible') return
      busy = true
      try {
        const fresh = await requestApi.get(current.id)
        if (fresh.updated_at !== current.updated_at) {
          await (refreshRef.current ?? reload)()
          const by = fresh.received_by && fresh.received_by !== user?.id && fresh.received_by !== current.received_by
          if (by) toast.info('Yêu cầu vừa được tiếp nhận', `${userName(data, fresh.received_by!)} đã tiếp nhận yêu cầu này.`)
          else if (mapRequestStatus(fresh.status) !== current.status) toast.info('Yêu cầu vừa được cập nhật', 'Trạng thái mới đã được hiển thị.')
        }
      } catch (e) {
        // T-709 REWORK: máy chủ không còn cho xem (403 – đồng nghiệp đã tiếp nhận / 404) ⇒ đọc lại để gỡ bản cũ khỏi store;
        // lỗi khác (mất kết nối tạm thời) – thử lại ở lần sau
        if (isMissingStatus((e as { status?: number }).status)) await (refreshRef.current ?? reload)().catch(() => undefined)
      } finally { busy = false }
    }
    const timer = window.setInterval(check, 15_000)
    const onFocus = () => void check()
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus) }
  }, [apiMode, request?.id, request?.status]) // eslint-disable-line react-hooks/exhaustive-deps
}
