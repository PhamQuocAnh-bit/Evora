import { useCallback, useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { requestApi } from './endpoints'
import { toRequest } from './mapping'

export type RequestLoad = 'ready' | 'loading' | 'missing' | 'error'

/** 400 (id sai định dạng) / 403 (ngoài phạm vi – chống IDOR) / 404 ⇒ coi là "không tìm thấy" */
export const isMissingStatus = (status: number | undefined) => status === 400 || status === 403 || status === 404

/**
 * T-709: store chỉ nạp hồ sơ một lần lúc đăng nhập (tối đa 100 hồ sơ mới nhất) – hồ sơ tạo sau đó, hoặc cũ hơn, không có
 * sẵn. Chế độ API: không có trong store thì hỏi máy chủ `GET /requests/{id}` rồi nạp riêng hồ sơ đó vào store
 * (không tải lại toàn bộ dữ liệu – tránh N+1 / 429, T-705). Chỉ coi là "không tìm thấy" khi máy chủ trả 400 / 403 / 404.
 * REWORK (Tester T-709): có sẵn trong store vẫn kiểm máy chủ một lần khi mở; máy chủ không còn cho xem (vd. đồng nghiệp
 * vừa tiếp nhận ⇒ 403) thì gỡ bản cũ khỏi store và báo `gone` – không để màn "Chờ tiếp nhận" cũ tồn tại mãi.
 */
export function useRequestById(id: string | undefined) {
  const { data, apiMode, commit } = useStore()
  const inStore = !!id && data.requests.some((r) => r.id === id)
  const [state, setState] = useState<RequestLoad>(inStore || !apiMode ? 'ready' : 'loading')
  const [error, setError] = useState<string | null>(null)
  // Hồ sơ đã từng hiển thị rồi bị máy chủ từ chối (đã chuyển cho người khác / bị gỡ khỏi phạm vi)
  const [gone, setGone] = useState(false)
  const inStoreRef = useRef(inStore)
  inStoreRef.current = inStore

  /** Đọc lại đúng một hồ sơ từ máy chủ và thay vào store (dùng cả khi nhận tin /live của hồ sơ này) */
  const refresh = useCallback(async () => {
    if (!apiMode || !id) return
    try {
      // Kèm đánh giá để tính đúng trạng thái 'Chờ lập báo giá' như lúc nạp toàn bộ (khách không xem đánh giá ⇒ rỗng)
      const [raw, evaluations] = await Promise.all([requestApi.get(id), requestApi.evaluations(id).catch(() => [])])
      const fresh = toRequest(raw, evaluations)
      commit((draft) => {
        const index = draft.requests.findIndex((r) => r.id === id)
        if (index >= 0) draft.requests[index] = fresh
        else draft.requests.unshift(fresh)
      })
      setState('ready')
      setError(null)
      setGone(false)
    } catch (e) {
      const status = (e as { status?: number }).status
      if (isMissingStatus(status)) {
        if (inStoreRef.current) {
          setGone(true)
          commit((draft) => { draft.requests = draft.requests.filter((r) => r.id !== id) })
        }
        setState('missing')
      } else { setState('error'); setError((e as Error).message) }
    }
  }, [apiMode, id, commit])

  // Mở hồ sơ: không có trong store ⇒ tải (hiện "Đang tải…"); có sẵn ⇒ hiện ngay và kiểm máy chủ ngầm một lần
  useEffect(() => {
    if (!apiMode || !id) return
    setGone(false)
    if (!inStoreRef.current) setState('loading')
    void refresh()
  }, [apiMode, id, refresh])

  return { state: inStore ? 'ready' as RequestLoad : state, error, refresh, gone }
}
