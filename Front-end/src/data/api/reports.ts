// Góp ý GVHD 17/12/2026: báo cáo tổng kết (nội bộ + khách), dự toán từng công việc, kết quả công bố cho khách hàng.
import { http } from './http'

export interface ReportContent {
  result_summary: string; done_well: string; not_as_expected: string; cost_note: string; lessons: string
  customer_summary: string; customer_recommendation: string
}
export const EMPTY_REPORT: ReportContent = { result_summary: '', done_well: '', not_as_expected: '', cost_note: '', lessons: '', customer_summary: '', customer_recommendation: '' }

export interface TaskFact {
  id: string; title: string; phase: string; status: string; due_date: string | null; finished_at: string | null
  /** Số ngày trễ so với hạn (0 = đúng hạn) */
  days_late: number
  /** Số lần quản lý trả lại vì chưa đúng yêu cầu */
  returned: number; return_reason: string | null
  budget: number | null; actual: number; customer_output: string | null; customer_visible: boolean
}
export interface CostFact { name: string; category: string | null; estimated: number; actual: number }
export interface ReportFacts {
  tasks_total: number; tasks_done: number; tasks_on_time: number; tasks_late: number; tasks_overdue: number
  accepted_first_time: number; reworked: number; tasks: TaskFact[]
  issues_total: number; issues_open: number; changes_total: number; changes_accepted: number; customer_comments: number
  rating: number | null; rating_comment: string | null
  revenue: number; revenue_net: number; paid_total: number; payment_remaining: number
  estimate_total: number; actual_cost: number; pending_cost: number; profit: number; margin: number | null
  cost_lines: CostFact[]; unassigned_cost: number; as_of: string
}
export type ReportStatus = 'draft' | 'submitted' | 'returned' | 'approved'
export interface EventReport extends ReportContent {
  event_id: string; status: ReportStatus; updated_by: string; updated_at: string; submitted_by: string | null; submitted_at: string | null
  reviewed_by: string | null; reviewed_at: string | null; review_note: string | null
}
export interface ReportView {
  report: EventReport | null; facts: ReportFacts
  /** Đã duyệt ⇒ số liệu chốt lúc duyệt */
  frozen: boolean
  blockers: string[]; warnings: string[]; can_edit: boolean; can_review: boolean
}
export interface CustomerReport {
  approved: boolean; summary: string | null; recommendation: string | null; approved_at: string | null; tasks_total: number; tasks_done: number
  outputs: { task_id: string; title: string; phase: string; output: string; finished_at: string | null }[]
  contract_total: number; change_total: number; paid_total: number; remaining: number
}

export interface CostLine { name: string; quantity: number; unit_price: number }
export interface TaskEstimate {
  id: string; event_id: string; task_id: string; task_title: string; lines: CostLine[]; amount: number; note: string | null
  status: 'pending' | 'approved' | 'rejected' | 'replaced'; proposed_by: string; reviewed_by: string | null; reviewed_at: string | null
  reject_reason: string | null; created_at: string
}
export interface TaskEstimates {
  budget: number | null; suggestion: { amount: number; basis: 'history' | 'quotation'; samples: number } | null
  items: TaskEstimate[]; can_review: boolean
}
export interface TaskOutput { task_id: string; visible: boolean; output: string | null; report_ids: string[] }

export const reportApi = {
  get: (eventId: string) => http.get<ReportView>('events', `/events/${eventId}/report`),
  save: (eventId: string, content: ReportContent) => http.put<ReportView>('events', `/events/${eventId}/report`, content),
  submit: (eventId: string, acknowledge_warnings: boolean) => http.post<ReportView>('events', `/events/${eventId}/report/submit`, { acknowledge_warnings }),
  review: (eventId: string, decision: 'approve' | 'return', note?: string) => http.post<ReportView>('events', `/events/${eventId}/report/review`, { decision, note }),
  customer: (eventId: string) => http.get<CustomerReport>('events', `/events/${eventId}/customer-report`),
}

export const estimateApi = {
  ofEvent: (eventId: string) => http.get<TaskEstimate[]>('events', `/events/${eventId}/task-estimates`),
  ofTask: (taskId: string) => http.get<TaskEstimates>('events', `/tasks/${taskId}/estimates`),
  propose: (taskId: string, lines: CostLine[], note?: string) => http.post<TaskEstimate>('events', `/tasks/${taskId}/estimates`, { lines, note }),
  review: (id: string, decision: 'approve' | 'reject', reason?: string) => http.post<TaskEstimate>('events', `/task-estimates/${id}/review`, { decision, reason }),
}

export const outputApi = {
  get: (taskId: string) => http.get<TaskOutput>('events', `/tasks/${taskId}/output`),
  save: (taskId: string, visible: boolean, output?: string) => http.put<TaskOutput>('events', `/tasks/${taskId}/output`, { visible, output }),
  shareFile: (fileId: string, customer_visible: boolean) => http.put<void>('files', `/${fileId}/sharing`, { customer_visible }),
}
