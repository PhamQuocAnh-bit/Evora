import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'

/**
 * Cùng lớp lỗi T-709 (sự kiện / báo giá): store nạp một lần lúc đăng nhập – bản ghi tạo sau đó (vd. sự kiện vừa được giao,
 * báo giá vừa gửi) không có sẵn ⇒ màn chi tiết báo 404 sai. Chế độ API: không thấy trong store thì tải lại dữ liệu chung
 * **một lần** cho id đó (không lặp – tránh 429, T-705), trong lúc tải hiện "Đang tải…"; vẫn không có mới là không tìm thấy.
 */
export function useReloadOnMiss(id: string | undefined, found: boolean): 'ready' | 'loading' | 'missing' {
  const { apiMode, reload } = useStore()
  const tried = useRef<string | null>(null)
  const [loadingId, setLoadingId] = useState<string | null>(null)

  useEffect(() => {
    if (!apiMode || !id || found || tried.current === id) return
    tried.current = id
    setLoadingId(id)
    void reload().catch(() => undefined).finally(() => setLoadingId((current) => (current === id ? null : current)))
  }, [apiMode, id, found, reload])

  if (found) return 'ready'
  if (!apiMode || !id) return 'missing'
  return tried.current !== id || loadingId === id ? 'loading' : 'missing'
}
