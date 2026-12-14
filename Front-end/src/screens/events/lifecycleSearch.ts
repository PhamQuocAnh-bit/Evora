// Nguồn dữ liệu của trang "Sự kiện": một dòng = một sự kiện trong cả vòng đời (chưa tạo sự kiện thì là hồ sơ yêu cầu).
import { stageOfStatus, type LifecycleStage } from '../../app/lifecycle'
import type { ApiRequestListItem } from '../../data/api/contracts'
import { requestApi } from '../../data/api/endpoints'
import { eventStatusOf, toRequest } from '../../data/api/mapping'
import { eventProgress, latestQuotations, quotationTotal, visibleRequests } from '../../data/selectors'
import type { AppData, EventStatus, RequestStatus, User } from '../../types/models'
import { normalize } from '../../utils/format'

export const PAGE_SIZE = 20

export interface LifecycleRow {
  requestId: string
  code: string
  name: string
  customer: string
  contact: string
  startAt?: string
  location?: string
  guests?: number
  amount: number
  /** Số tiền lấy từ báo giá đã gửi (false = ngân sách dự kiến) */
  quoted: boolean
  sentAt: string
  requestStatus: RequestStatus
  ownerId?: string
  event?: { id: string; status: EventStatus; progress: number; managerId: string }
}
export interface LifecycleQuery { q: string; stage: LifecycleStage; sort: string; from: string; to: string; min?: number; max?: number; page: number }
export const EMPTY_QUERY: LifecycleQuery = { q: '', stage: 'all', sort: 'newest', from: '', to: '', page: 1 }
export interface LifecycleResult { rows: LifecycleRow[]; total: number; counts: Partial<Record<LifecycleStage, number>> }

/** Lọc, sắp xếp, phân trang và đếm theo giai đoạn ở máy chủ */
export async function searchServer(input: LifecycleQuery, limit = PAGE_SIZE): Promise<LifecycleResult> {
  const found = await requestApi.search({
    q: input.q || undefined,
    stage: input.stage,
    sort: input.sort,
    // Ngày theo giờ Việt Nam: từ 00:00 ngày "từ" đến hết ngày "đến"
    from: input.from ? new Date(`${input.from}T00:00:00+07:00`).toISOString() : undefined,
    to: input.to ? new Date(new Date(`${input.to}T00:00:00+07:00`).getTime() + 86_400_000).toISOString() : undefined,
    min_amount: input.min,
    max_amount: input.max,
    limit,
    offset: (input.page - 1) * limit,
  })
  return { rows: found.items.map(toRow), total: found.total, counts: found.stages ?? {} }
}

function toRow(item: ApiRequestListItem): LifecycleRow {
  const request = toRequest(item, [])
  const { event } = item
  return {
    requestId: item.id,
    code: event?.event_code ?? request.code,
    name: event?.name ?? (item.event_name || item.event_type),
    customer: item.customer_company || item.requester_name,
    contact: item.requester_email,
    startAt: event?.start_time ?? item.expected_start_time ?? undefined,
    location: event?.location ?? item.expected_location ?? undefined,
    guests: event?.guest_count ?? item.guest_count ?? undefined,
    amount: item.quoted_amount ?? item.expected_budget ?? 0,
    quoted: item.quoted_amount !== null,
    sentAt: item.created_at,
    requestStatus: request.status,
    ownerId: event?.event_manager_id ?? item.assigned_manager_id ?? item.received_by ?? undefined,
    event: event ? { id: event.id, status: eventStatusOf(event), progress: event.progress, managerId: event.event_manager_id } : undefined,
  }
}

/** Chế độ demo cục bộ (không có máy chủ): cùng cách lọc trên dữ liệu trong bộ nhớ */
export function searchLocal(data: AppData, user: User, input: LifecycleQuery): LifecycleResult {
  const q = normalize(input.q)
  const day = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 10)
  const stageOf = (row: LifecycleRow) => stageOfStatus(row.requestStatus, row.event?.status)
  const all = visibleRequests(data, user).map((request): LifecycleRow => {
    const event = data.events.find((e) => e.event_request_id === request.id)
    const quote = latestQuotations(data.quotations.filter((item) => item.event_request_id === request.id && item.status !== 'DRAFT'))[0]
    return {
      requestId: request.id,
      code: event?.event_code ?? request.code,
      name: event?.name ?? request.event_type,
      customer: request.requester_name,
      contact: request.requester_email,
      startAt: event?.start_time ?? request.expected_start_time,
      location: event?.location ?? request.expected_location,
      guests: event?.guest_count ?? request.guest_count,
      amount: quote ? quotationTotal(quote) : request.expected_budget,
      quoted: !!quote,
      sentAt: request.created_at,
      requestStatus: request.status,
      ownerId: event?.event_manager_id ?? request.assigned_manager_id ?? request.received_by,
      event: event && { id: event.id, status: event.status, progress: eventProgress(data.tasks.filter((t) => t.event_id === event.id)), managerId: event.event_manager_id },
    }
  }).filter((r) => (!q || normalize(`${r.code} ${r.name} ${r.customer} ${r.contact} ${r.location ?? ''}`).includes(q))
    && (!input.from || day(r.sentAt) >= input.from) && (!input.to || day(r.sentAt) <= input.to)
    && (input.min === undefined || r.amount >= input.min) && (input.max === undefined || r.amount <= input.max))
  const counts: LifecycleResult['counts'] = {}
  for (const row of all) { const stage = stageOf(row); counts[stage] = (counts[stage] ?? 0) + 1 }
  const order: Record<string, (a: LifecycleRow, b: LifecycleRow) => number> = {
    oldest: (a, b) => a.sentAt.localeCompare(b.sentAt),
    event_date: (a, b) => (a.startAt ?? '9').localeCompare(b.startAt ?? '9'),
    amount_desc: (a, b) => b.amount - a.amount,
    amount_asc: (a, b) => a.amount - b.amount,
  }
  const matched = all.filter((row) => input.stage === 'all' || stageOf(row) === input.stage)
    .sort(order[input.sort] ?? ((a, b) => b.sentAt.localeCompare(a.sentAt)))
  return { rows: matched.slice((input.page - 1) * PAGE_SIZE, input.page * PAGE_SIZE), total: matched.length, counts }
}
