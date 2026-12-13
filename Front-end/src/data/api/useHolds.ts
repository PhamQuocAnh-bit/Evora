import { useCallback, useEffect, useState } from 'react'
import { useStore } from '../store'
import type { ApiHold } from './contracts'
import { requestApi } from './endpoints'
import { useLive } from './live'

/** Hồ sơ "Chờ tiếp nhận" đang được giữ xác minh – cập nhật tức thì qua SSE (chỉ nhân viên, chế độ API) */
export function useHolds(enabled: boolean) {
  const { apiMode, user } = useStore()
  const on = enabled && apiMode && !!user && user.role !== 'CUSTOMER'
  const [holds, setHolds] = useState<Record<string, ApiHold>>({})
  const load = useCallback(() => {
    if (!on) return
    requestApi.holds().then((list) => setHolds(Object.fromEntries(list.map((h) => [h.request_id, h])))).catch(() => undefined)
  }, [on])
  useEffect(() => { load() }, [load])
  useLive(() => load(), on)
  /** Hold còn hạn của đồng nghiệp (không phải mình) */
  const heldByOther = (requestId: string) => {
    const hold = holds[requestId]
    return hold && hold.user_id !== user?.id && new Date(hold.until).getTime() > Date.now() ? hold : undefined
  }
  return { holds, heldByOther }
}
