import { useEffect, useState } from 'react'
import { closureApi } from '../../data/api/closure'
import { eventProgress } from '../../data/selectors'
import { useStore } from '../../data/store'

/**
 * Tiến độ khách thấy ở trang chủ / danh sách = cùng con số với trang chi tiết (`GET /events/{id}/tracking`, tính trên mọi công việc).
 * Tính từ `data.tasks` sẽ lệch vì khách chỉ nhận các công việc được phép xem. Chưa tải được ⇒ dùng tạm số tính tại chỗ.
 */
export function useEventProgress(eventIds: string[]): (id: string) => number {
  const { data, apiMode } = useStore()
  const [percent, setPercent] = useState<Record<string, number>>({})
  const key = eventIds.join(',')
  useEffect(() => {
    if (!apiMode || !key) return
    let alive = true
    for (const id of key.split(',')) {
      closureApi.tracking(id)
        .then((t) => { if (alive && t.overall_percent != null) setPercent((p) => ({ ...p, [id]: t.overall_percent! })) })
        .catch(() => undefined)
    }
    return () => { alive = false }
  }, [apiMode, key])
  return (id) => percent[id] ?? eventProgress(data.tasks.filter((task) => task.event_id === id))
}
