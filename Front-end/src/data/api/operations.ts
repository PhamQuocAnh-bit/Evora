// GĐ6 – góp ý GVHD 16/11/2026: mẫu báo giá theo loại sự kiện, milestone, yêu cầu thay đổi khách ↔ đội,
// ghi chú lưu vết trên công việc, ngân sách gói công việc, lịch / Gantt. Máy chủ (Event Service) quyết định quyền.
import type { ApiCost, CostStatus } from './contracts'
import { http } from './http'

export type DetailKind = 'setup' | 'staff' | 'material' | 'equipment'
/** customer_visible: chỉ dòng được đánh dấu mới hiện cho khách (máy chủ lọc) */
export interface ItemDetail { kind: DetailKind; name: string; quantity?: number | null; unit?: string | null; customer_visible?: boolean }
export const DETAIL_KIND: Record<DetailKind, string> = { setup: 'Setup', staff: 'Nhân sự', material: 'Vật tư', equipment: 'Thiết bị' }

export type QuantityMode = 'fixed' | 'per_guest' | 'per_10_guests' | 'per_50_guests'
export interface ApiTemplateItem {
  id: string; line_no: number; category: string; item_name: string; description: string | null; unit: string
  quantity_mode: QuantityMode; quantity: number; days: number; unit_price: number; unit_cost: number; details: ItemDetail[]; note: string | null
}
export interface ApiTemplate {
  code: string; name: string; event_type: string; description: string | null; base_guests: number; min_prep_days: number
  staff_per_100_guests: number; milestones: { offset_days: number; title: string }[]; items: ApiTemplateItem[]
}

export interface ApiMilestone {
  id: string; event_id: string; title: string; due_at: string; status: 'pending' | 'achieved' | 'missed'; note: string | null
  created_by: string; checked_by: string | null; checked_at: string | null; open_tasks: number
  display_status: 'achieved' | 'missed' | 'overdue' | 'due_soon' | 'pending'
}

export type ChangeStatus = 'open' | 'in_review' | 'accepted' | 'rejected' | 'done' | 'cancelled'
export interface ApiChangeRequest {
  id: string; event_id: string; code: string; category: string; title: string; content: string; priority: 'low' | 'medium' | 'high'
  status: ChangeStatus; from_customer: boolean; created_by: string; cost_impact: number | null; schedule_impact: string | null
  decision_note: string | null; decided_by: string | null; decided_at: string | null; created_at: string; updated_at: string
  message_count: number; last_message_at: string | null
  /** T-308 (B): góp ý / thay đổi gắn một công việc (null = cả sự kiện) */
  task_id?: string | null; task_title?: string | null
}
export interface ApiChangeMessage { id: string; change_request_id: string; author_id: string | null; from_customer: boolean; kind: 'message' | 'status'; content: string; created_at: string }

export type NoteKind = 'info' | 'change' | 'issue' | 'need_confirm'
export interface ApiTaskNote {
  id: string; task_id: string; author_id: string; kind: NoteKind; content: string; status: 'open' | 'resolved'
  resolution: string | null; resolved_by: string | null; resolved_at: string | null; created_at: string
  /** T-403: đã chuyển thành vấn đề UC-15 */
  issue_id?: string | null
}

// ------------------------------------------------------------------ T-403 / UC-15: sổ vấn đề
export type IssueSeverity = 'low' | 'medium' | 'high' | 'critical'
export type IssueSource = 'staff_report' | 'customer' | 'manager' | 'supplier' | 'other'
export type IssueStatus = 'unresolved' | 'resolved'
export interface ApiIssue {
  id: string; event_id: string; task_id: string | null; task_title: string | null; title: string; description: string | null
  severity: IssueSeverity; source: IssueSource; status: IssueStatus; reported_by: string; created_at: string; updated_at: string
  resolution_count: number; last_result: 'resolved' | 'in_progress' | null; last_handled_at: string | null
}
export interface ApiIssueResolution {
  id: string; issue_id: string; solution: string; result: 'resolved' | 'in_progress'; performer: string | null; handled_at: string
  note: string | null; recorded_by: string; created_at: string
}
export interface ApiStatusHistory { id: string; old_status: string | null; new_status: string; actor_id: string | null; note: string | null; created_at: string }
export interface ApiIssueDetail extends ApiIssue { resolutions: ApiIssueResolution[]; history: ApiStatusHistory[] }
export const ISSUE_SEVERITY: Record<IssueSeverity, { label: string; tone: 'gray' | 'blue' | 'amber' | 'red' }> = {
  low: { label: 'Thấp', tone: 'gray' }, medium: { label: 'Trung bình', tone: 'blue' }, high: { label: 'Cao', tone: 'amber' }, critical: { label: 'Nghiêm trọng', tone: 'red' },
}
export const ISSUE_SOURCE: Record<IssueSource, string> = {
  staff_report: 'Nhân viên báo', customer: 'Khách hàng', manager: 'QLSK ghi nhận', supplier: 'Nhà cung cấp', other: 'Khác',
}

export type MarginLevel = 'no_cost' | 'loss' | 'low' | 'target' | 'high'
export interface ApiFinanceCheck { net_revenue: number; cost_total: number; margin_bp: number | null; level: MarginLevel; cost_cap: number; reserve: number; expected_profit: number }
export interface ApiPackageBudget { task_id: string; title: string; status: string; due_date: string | null; assignee_ids: string[]; budget: number | null; actual: number }
export interface ApiBudgetView {
  event_id: string; contract_net: number; contract_total: number; quoted_cost: number; package_budget_total: number
  actual_total: number; unassigned_actual: number; planned: ApiFinanceCheck; actual: ApiFinanceCheck; packages: ApiPackageBudget[]
}
export interface ApiTaskCosts { budget: number | null; actual: number; pending: number; costs: ApiCost[] }

// ---- T-401 / UC-13: khoản chi đủ thông tin + minh chứng + duyệt; dự toán theo hạng mục
export type PaymentMethod = 'cash' | 'bank_transfer' | 'card' | 'e_wallet' | 'other'
export const PAYMENT_METHOD: Record<PaymentMethod, string> = { cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản', card: 'Thẻ', e_wallet: 'Ví điện tử', other: 'Khác' }
export const COST_STATUS: Record<CostStatus, { label: string; tone: 'amber' | 'green' | 'red' }> = {
  pending: { label: 'Chờ duyệt', tone: 'amber' }, approved: { label: 'Đã duyệt', tone: 'green' }, rejected: { label: 'Bị từ chối', tone: 'red' },
}
export interface CostInput {
  cost_name: string; amount: number; note?: string; cost_type?: 'actual' | 'extra'
  paid_at: string; payment_method: PaymentMethod; payee?: string
  evidence_report_id: string; evidence_file_id: string; cost_estimate_item_id?: string | null; idempotency_key?: string
}
export interface ApiEstimateItem {
  id: string; event_id: string; quotation_item_id: string | null; parent_id: string | null; name: string; category: string | null
  estimated_amount: number; is_extra: boolean; change_request_id: string | null; sort_order: number; created_at: string; updated_at: string
}
export interface ApiEstimateLine extends ApiEstimateItem { actual: number; pending: number; cost_count: number; rollup_estimate: number; rollup_actual: number; variance: number }
export interface ApiPhaseCost { phase_id: string | null; name: string; actual: number; pending: number }
export interface ApiCostEstimate {
  event_id: string; contract_net: number; estimate_total: number; actual_total: number; pending_total: number; pending_count: number
  variance: number; unassigned_actual: number; planned: ApiFinanceCheck; actual: ApiFinanceCheck; items: ApiEstimateLine[]; phases: ApiPhaseCost[]
}

export interface ApiScheduleEvent {
  id: string; event_code: string; name: string; event_type: string; status: string; start_time: string | null; end_time: string | null
  location: string | null; guest_count: number | null; event_manager_id: string; created_at: string; task_total: number; task_done: number
  progress: number; phases: { name: string; planned_start_at: string | null; planned_end_at: string | null }[]
  milestones: { title: string; due_at: string; status: string }[]
}
export interface ApiScheduleRequest { id: string; event_type: string; requester_name: string; expected_start_time: string | null; guest_count: number | null; status: string; assigned_manager_id: string | null }
export interface ApiSchedule { from: string; to: string; events: ApiScheduleEvent[]; requests: ApiScheduleRequest[] }

const q = (params: Record<string, string | undefined>) => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value) search.set(key, value)
  return search.toString()
}

export const opsApi = {
  templates: () => http.get<ApiTemplate[]>('events', '/templates'),
  schedule: (from?: string, to?: string) => http.get<ApiSchedule>('events', `/schedule?${q({ from, to })}`),
  milestones: (eventId: string) => http.get<ApiMilestone[]>('events', `/events/${eventId}/milestones`),
  addMilestone: (eventId: string, input: { title: string; due_at: string; note?: string }) => http.post<ApiMilestone[]>('events', `/events/${eventId}/milestones`, input),
  defaultMilestones: (eventId: string) => http.post<ApiMilestone[]>('events', `/events/${eventId}/milestones/defaults`),
  updateMilestone: (id: string, input: { title?: string; due_at?: string; status?: string; note?: string }) => http.patch<ApiMilestone>('events', `/milestones/${id}`, input),
  deleteMilestone: (id: string) => http.del<void>('events', `/milestones/${id}`),
  changeRequests: (eventId: string) => http.get<ApiChangeRequest[]>('events', `/events/${eventId}/change-requests`),
  createChangeRequest: (eventId: string, input: { category: string; title: string; content: string; priority?: string; task_id?: string }) => http.post<ApiChangeRequest>('events', `/events/${eventId}/change-requests`, input),
  changeMessages: (id: string) => http.get<ApiChangeMessage[]>('events', `/change-requests/${id}/messages`),
  sendChangeMessage: (id: string, content: string) => http.post<ApiChangeMessage>('events', `/change-requests/${id}/messages`, { content }),
  decideChange: (id: string, input: { status: ChangeStatus; note?: string; cost_impact?: number; schedule_impact?: string }) => http.post<ApiChangeRequest>('events', `/change-requests/${id}/decision`, input),
  taskNotes: (taskId: string) => http.get<ApiTaskNote[]>('events', `/tasks/${taskId}/notes`),
  addTaskNote: (taskId: string, input: { kind: NoteKind; content: string }) => http.post<ApiTaskNote>('events', `/tasks/${taskId}/notes`, input),
  resolveTaskNote: (id: string, resolution: string) => http.post<ApiTaskNote>('events', `/task-notes/${id}/resolve`, { resolution }),
  promoteTaskNote: (id: string, input: { title?: string; severity?: IssueSeverity }) => http.post<{ issue: ApiIssue; note: ApiTaskNote }>('events', `/task-notes/${id}/promote`, input),
  issues: (eventId: string, status?: IssueStatus) => http.get<ApiIssue[]>('events', `/events/${eventId}/issues${status ? `?status=${status}` : ''}`),
  issue: (id: string) => http.get<ApiIssueDetail>('events', `/issues/${id}`),
  createIssue: (eventId: string, input: { title: string; description?: string; severity: IssueSeverity; source: IssueSource; task_id?: string }) => http.post<ApiIssue>('events', `/events/${eventId}/issues`, input),
  updateIssue: (id: string, severity: IssueSeverity) => http.patch<ApiIssue>('events', `/issues/${id}`, { severity }),
  addResolution: (id: string, input: { solution: string; result: 'resolved' | 'in_progress'; performer?: string; handled_at: string; note?: string }) => http.post<ApiIssue>('events', `/issues/${id}/resolutions`, input),
  budget: (eventId: string) => http.get<ApiBudgetView>('events', `/events/${eventId}/budget`),
  setBudgets: (eventId: string, items: { task_id: string; budget: number | null }[]) => http.put<ApiBudgetView>('events', `/events/${eventId}/budget`, { items }),
  taskCosts: (taskId: string) => http.get<ApiTaskCosts>('events', `/tasks/${taskId}/costs`),
  addTaskCost: (taskId: string, input: CostInput) => http.post<ApiCost>('events', `/tasks/${taskId}/costs`, input),
  resubmitCost: (id: string, input: CostInput) => http.put<ApiCost>('events', `/costs/${id}`, input),
  reviewCost: (id: string, decision: 'approve' | 'reject', reason?: string) => http.post<ApiCost>('events', `/costs/${id}/review`, { decision, reason }),
  assignCostItem: (id: string, itemId: string | null) => http.patch<ApiCost>('events', `/costs/${id}/item`, { cost_estimate_item_id: itemId }),
  costEstimate: (eventId: string) => http.get<ApiCostEstimate>('events', `/events/${eventId}/cost-estimate`),
  generateEstimate: (eventId: string) => http.post<ApiCostEstimate>('events', `/events/${eventId}/cost-estimate/generate`),
  addEstimateItem: (eventId: string, input: { name: string; estimated_amount: number; parent_id?: string | null }) => http.post<ApiEstimateItem>('events', `/events/${eventId}/cost-estimate/items`, input),
  updateEstimateItem: (id: string, input: { name?: string; estimated_amount?: number }) => http.patch<ApiEstimateItem>('events', `/cost-estimate-items/${id}`, input),
  extraFromChange: (changeId: string) => http.post<ApiEstimateItem>('events', `/change-requests/${changeId}/cost-item`),
}

// ------------------------------------------------------------------ luật dùng chung (đồng bộ domain/operations.rs)
export const MARGIN_MIN = 20
export const MARGIN_MAX = 30
export const RESERVE_RATE = 10

/** Số lượng theo quy mô khách (như scripts/templates/event_templates.py) */
export function templateQuantity(mode: QuantityMode, quantity: number, guests: number) {
  const g = Math.max(1, guests || 1)
  if (mode === 'per_guest') return quantity * g
  if (mode === 'per_10_guests') return quantity * Math.ceil(g / 10)
  if (mode === 'per_50_guests') return quantity * Math.ceil(g / 50)
  return quantity
}

/** Mẫu phù hợp loại sự kiện theo từ khóa (đồng bộ template_code_for ở domain/operations.rs) */
export function templateCodeFor(eventType?: string | null): string | undefined {
  const t = (eventType ?? '').toLowerCase()
  const rules: [string, string[]][] = [
    ['KHAI_TRUONG', ['khai trương', 'khánh thành', 'động thổ']],
    ['RA_MAT', ['ra mắt', 'launch']],
    ['TRIEN_LAM', ['triển lãm', 'hội chợ', 'expo']],
    ['TEAM_BUILDING', ['team building', 'teambuilding', 'du lịch', 'dã ngoại']],
    ['HOI_NGHI', ['hội nghị', 'hội thảo', 'seminar', 'conference', 'diễn đàn', 'tọa đàm']],
    ['GALA', ['gala', 'tất niên', 'year end', 'tri ân', 'kỷ niệm', 'tiệc']],
  ]
  return rules.find(([, words]) => words.some((w) => t.includes(w)))?.[0]
}

export interface FinanceCheck { net: number; cost: number; margin: number | null; level: MarginLevel; cap: number; reserve: number; profit: number }
export function financeCheck(net: number, cost: number): FinanceCheck {
  const margin = net > 0 ? ((net - cost) / net) * 100 : null
  const level: MarginLevel = cost <= 0 ? 'no_cost' : margin === null || margin <= 0 ? 'loss' : margin < MARGIN_MIN ? 'low' : margin <= MARGIN_MAX ? 'target' : 'high'
  const reserve = Math.floor((Math.max(0, net) * RESERVE_RATE) / 100)
  return { net, cost, margin, level, cap: Math.floor((Math.max(0, net) * (100 - MARGIN_MIN)) / 100), reserve, profit: net - cost - reserve }
}

export const MARGIN_LEVEL: Record<MarginLevel, { label: string; tone: 'gray' | 'red' | 'amber' | 'green' | 'blue' }> = {
  no_cost: { label: 'Chưa nhập giá vốn', tone: 'gray' },
  loss: { label: 'Lỗ', tone: 'red' },
  low: { label: `Biên < ${MARGIN_MIN}% – không đạt`, tone: 'red' },
  target: { label: `Đạt ${MARGIN_MIN}–${MARGIN_MAX}%`, tone: 'green' },
  high: { label: `Biên > ${MARGIN_MAX}% – xem lại tính cạnh tranh`, tone: 'amber' },
}

export const CHANGE_CATEGORY: Record<string, string> = {
  program: 'Chương trình / kịch bản', time: 'Thời gian', venue: 'Địa điểm', guest_count: 'Số lượng khách', decor: 'Trang trí / thiết kế',
  catering: 'Ẩm thực', technical: 'Kỹ thuật (âm thanh, ánh sáng, LED…)', staffing: 'Nhân sự', other: 'Khác',
}
export const CHANGE_STATUS: Record<ChangeStatus, { label: string; tone: 'gray' | 'blue' | 'indigo' | 'amber' | 'green' | 'red' }> = {
  open: { label: 'Mới gửi', tone: 'blue' },
  in_review: { label: 'Đang xem xét', tone: 'amber' },
  accepted: { label: 'Đã chấp nhận', tone: 'indigo' },
  rejected: { label: 'Từ chối', tone: 'red' },
  done: { label: 'Đã thực hiện', tone: 'green' },
  cancelled: { label: 'Đã hủy', tone: 'gray' },
}
export const NOTE_KIND: Record<NoteKind, { label: string; tone: 'gray' | 'blue' | 'red' | 'amber' }> = {
  info: { label: 'Ghi chú', tone: 'gray' },
  change: { label: 'Thay đổi', tone: 'blue' },
  issue: { label: 'Báo vướng mắc', tone: 'red' },
  need_confirm: { label: 'Cần xác nhận', tone: 'amber' },
}

// ---- Gói sự kiện cố định (docs/superpowers/specs/2026-11-29-goi-su-kien-design.md)
export interface ApiPackageItem {
  id?: string; line_no?: number; category: string | null; item_name: string; description: string | null; unit: string | null
  quantity: number; days: number; unit_price: number; unit_cost?: number; details: ItemDetail[]; note: string | null
}
export interface ApiPackageTask {
  id?: string | null; line_no?: number; /** Hạng mục báo giá của gói (line_no); trống = việc chung */ item_line_no?: number | null; phase_name: string; title: string; description: string | null
  start_offset_days: number; due_offset_days: number; priority: 'low' | 'medium' | 'high'; estimated_hours: number | null
  deliverable: string | null; planned_resources: { type: string; name: string; quantity: number; unit: string; note?: string | null }[]
}
export interface ApiPackage {
  id: string; code: string; name: string; event_type: string; description: string | null; guest_count: number; duration_hours: number
  vat_rate: number; service_groups: string[]; is_active: boolean; sort_order: number; price_total: number
  items: ApiPackageItem[]; tasks: ApiPackageTask[]; created_at: string; updated_at: string
}
export interface PackagePayload {
  code: string; name: string; event_type: string; description?: string; guest_count: number; duration_hours: number; vat_rate: number
  service_groups: string[]; is_active: boolean; sort_order: number
  items: { item_name: string; description?: string; quantity: number; unit_price: number; unit?: string; note?: string; category?: string; days: number; unit_cost: number; details: ItemDetail[] }[]
  tasks: ApiPackageTask[]
}
export const packageApi = {
  list: () => http.get<ApiPackage[]>('events', '/packages'),
  get: (id: string) => http.get<ApiPackage>('events', `/packages/${id}`),
  create: (input: PackagePayload) => http.post<ApiPackage>('events', '/packages', input),
  update: (id: string, input: PackagePayload) => http.put<ApiPackage>('events', `/packages/${id}`, input),
  apply: (requestId: string, packageId: string | null) => http.put<unknown>('events', `/requests/${requestId}/package`, { package_id: packageId }),
  /** Khách đồng ý gói đã áp dụng: bỏ qua đánh giá – hồ sơ "Chờ lập báo giá", báo giá nháp tạo từ gói, giao Quản lý gửi */
  accept: (requestId: string, managerId: string) => http.post<unknown>('events', `/requests/${requestId}/package/accept`, { manager_id: managerId }),
}

/** Mức chênh tối đa giữa giá gói và ngân sách khách nêu (khớp PACKAGE_BUDGET_GAP ở máy chủ) */
export const PACKAGE_BUDGET_GAP = 50_000_000
/** Cùng luật máy chủ (package_matches): cùng loại sự kiện, số khách lệch ≤ 30%, giá gói chênh ngân sách ≤ 50 triệu; thiếu số liệu thì bỏ qua tiêu chí đó */
export function packageMatches(p: ApiPackage, eventType?: string | null, guests?: number | null, budget?: number | null) {
  const norm = (t: string) => t.trim().toLowerCase()
  if (!eventType?.trim()) return false
  const sameType = norm(p.event_type) === norm(eventType) || (!!templateCodeFor(p.event_type) && templateCodeFor(p.event_type) === templateCodeFor(eventType))
  const guestsOk = !guests || Math.abs(p.guest_count - guests) * 100 <= guests * 30
  const budgetOk = !budget || Math.abs(p.price_total - budget) <= PACKAGE_BUDGET_GAP
  return sameType && guestsOk && budgetOk
}
