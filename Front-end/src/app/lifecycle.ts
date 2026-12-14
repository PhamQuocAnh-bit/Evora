// Vòng đời một sự kiện, từ lúc khách gửi yêu cầu tới khi kết thúc – bộ lọc của danh sách "Sự kiện".
// Máy chủ phân giai đoạn (LIFECYCLE_STAGES, GET /requests/search?stage=…); giai đoạn đang xem nằm trên đường dẫn ?giai-doan=…
import type { EventStatus, RequestStatus } from '../types/models'

export const LIFECYCLE = {
  all: 'Tất cả',
  requested: 'Đợi tiếp nhận',
  contacting: 'Đang liên hệ',
  quoting: 'Đang báo giá',
  approving: 'Chờ duyệt',
  running: 'Đang triển khai',
  completed: 'Hoàn thành',
  closed: 'Đã hủy',
} as const

export type LifecycleStage = keyof typeof LIFECYCLE
export const LIFECYCLE_KEYS = Object.keys(LIFECYCLE) as LifecycleStage[]
export const STAGE_PARAM = 'giai-doan'
export const stageLink = (stage: LifecycleStage) => (stage === 'all' ? '/app/events' : `/app/events?${STAGE_PARAM}=${stage}`)

/** Đọc giai đoạn từ query string; giá trị lạ → "Tất cả" */
export function stageFrom(search: URLSearchParams): LifecycleStage {
  // "planning": đường dẫn cũ, nay gộp vào Đang triển khai
  const value = search.get(STAGE_PARAM) === 'planning' ? 'running' : search.get(STAGE_PARAM)
  return value && value in LIFECYCLE ? (value as LifecycleStage) : 'all'
}

/** Cùng quy tắc với máy chủ – dùng cho chế độ demo cục bộ */
export function stageOfStatus(request: RequestStatus, event?: EventStatus): LifecycleStage {
  if (event) {
    if (event === 'COMPLETED') return 'completed'
    // Lập kế hoạch, phân công, đang chạy, tạm dừng
    return event === 'CANCELLED' ? 'closed' : 'running'
  }
  if (request === 'NEW') return 'requested'
  if (['RECEIVED', 'CONSULTING', 'AWAITING_CUSTOMER_UPDATE'].includes(request)) return 'contacting'
  if (['AWAITING_APPROVAL', 'APPROVED', 'EVENT_CREATED'].includes(request)) return 'approving'
  return request === 'REJECTED' || request === 'CANCELLED' ? 'closed' : 'quoting'
}

/** Liên kết cũ /app/requests?nhom=… */
const OLD_GROUPS: Record<string, LifecycleStage> = { new: 'requested', consulting: 'contacting', manager: 'quoting', quote: 'quoting', approve: 'approving', closed: 'closed' }
export function lifecycleLink(oldGroup?: string | null) {
  const stage = oldGroup ? OLD_GROUPS[oldGroup] : undefined
  return stageLink(stage ?? 'all')
}
