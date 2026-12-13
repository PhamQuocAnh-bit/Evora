import { useCallback, useState } from 'react'
import { useToast } from '../../components/ui/Toast'
import { useStore } from '../store'

/**
 * Chạy một thao tác gọi API: hiển thị lỗi tiếng Việt, tự tải lại dữ liệu khi thành công.
 * Trả về true nếu thành công để màn hình đóng modal / điều hướng.
 */
export function useApi() {
  const { apiMode, reload } = useStore()
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  const run = useCallback(async (action: () => Promise<unknown>, success?: string, detail?: string): Promise<boolean> => {
    setBusy(true)
    try {
      await action()
      await reload()
      if (success) toast.success(success, detail)
      return true
    } catch (error) {
      toast.error('Không thực hiện được', (error as Error).message)
      // Người khác đã thay đổi dữ liệu: tải lại để màn hình hiển thị trạng thái mới nhất
      if ((error as { status?: number }).status === 409) await reload().catch(() => undefined)
      return false
    } finally {
      setBusy(false)
    }
  }, [reload, toast])

  return { apiMode, run, busy }
}
