// Danh mục do Admin quản lý (loại sự kiện, dịch vụ, trạng thái). Hằng số trong `constants/status.ts` là giá trị dự phòng
// khi chưa tải được; tải xong thì thay nội dung tại chỗ để mọi màn hình dùng chung một nguồn.
import { EVENT_STATUS, EVENT_TYPES, QUOTATION_STATUS, REQUEST_STATUS, SERVICE_GROUPS, TASK_STATUS, type StatusMeta, type Tone } from '../constants/status'
import type { ApiCatalogItem } from './api/contracts'

const STATUS_MAPS: Record<string, Record<string, StatusMeta>> = {
  request: REQUEST_STATUS, quotation: QUOTATION_STATUS, event: EVENT_STATUS, task: TASK_STATUS,
}

export function applyCatalogs(items: ApiCatalogItem[]) {
  for (const [kind, target] of [['event_type', EVENT_TYPES], ['service', SERVICE_GROUPS]] as const) {
    const names = items.filter((item) => item.kind === kind && item.is_active).map((item) => item.name)
    if (names.length) target.splice(0, target.length, ...names)
  }
  for (const item of items) {
    const meta = item.kind === 'status' ? STATUS_MAPS[item.group_code]?.[item.code] : undefined
    if (meta) Object.assign(meta, { label: item.name, tone: (item.tone as Tone | null) ?? meta.tone })
  }
}
