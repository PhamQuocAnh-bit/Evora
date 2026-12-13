// T-501 / UC-17, UC-18 (T-502): bản tin cập nhật, theo dõi sự kiện (khách), tổng quan + hoàn tất sự kiện.
import type { ApiEvent } from './contracts'
import { http } from './http'
import type { ApiFinanceCheck, ApiMilestone } from './operations'

export interface ApiEventUpdate { id: string; event_id: string; title: string; content: string; posted_by: string; created_at: string }
export interface ApiEventClosure {
  event_id: string; result_note: string; revenue: number; revenue_net: number; total_cost: number; warnings: string[]
  completed_by: string; completed_at: string; previous_status: string
}
export interface ApiOpenTask { id: string; title: string; status: string; due_date: string | null; assignee_ids: string[] }
export interface ApiClosureCheck {
  event_id: string; event_name: string; status: string; start_time: string | null; end_time: string | null; ended: boolean
  task_total: number; task_done: number; open_tasks: ApiOpenTask[]; tasks_with_report: number
  unresolved_issues: { id: string; title: string; severity: string }[]
  actual_cost: number; pending_cost: number; pending_cost_count: number
  revenue: number; revenue_net: number; finance: ApiFinanceCheck; paid_total: number; payment_remaining: number; overdue_installments: number
  open_change_requests: number; blockers: string[]; warnings: string[]; can_complete: boolean; closure: ApiEventClosure | null
}
export interface ApiServiceItem { item_name: string; category: string | null; quantity: number; days: number; unit_price: number; total_price: number; details: { kind: string; name: string; quantity?: number; unit?: string }[] }
export interface ApiTracking {
  event_id: string; event_code: string; name: string; event_type: string; start_time: string | null; end_time: string | null
  location: string | null; guest_count: number | null; status: string; status_reason: string | null
  service_scope: ApiServiceItem[]; overall_percent: number | null; phases: { name: string; percent: number }[]
  shared_tasks: { id: string; title: string; status: string; progress_percent: number; due_date: string | null }[]
  milestones: ApiMilestone[]; updates: ApiEventUpdate[]; completed_at: string | null; as_of: string
}

export const closureApi = {
  updates: (eventId: string) => http.get<ApiEventUpdate[]>('events', `/events/${eventId}/updates`),
  postUpdate: (eventId: string, title: string, content: string) => http.post<ApiEventUpdate>('events', `/events/${eventId}/updates`, { title, content }),
  tracking: (eventId: string) => http.get<ApiTracking>('events', `/events/${eventId}/tracking`),
  check: (eventId: string) => http.get<ApiClosureCheck>('events', `/events/${eventId}/closure-check`),
  complete: (eventId: string, note: string | undefined, acknowledgeWarnings: boolean) => http.post<ApiEvent>('events', `/events/${eventId}/complete`, { note, acknowledge_warnings: acknowledgeWarnings }),
}
