// Mô hình dữ liệu bám theo ERD & Data Dictionary v1.0
export type RoleCode = 'ADMIN' | 'CSKH' | 'MANAGER' | 'EVENT_MANAGER' | 'STAFF' | 'CUSTOMER'
export type UserStatus = 'ACTIVE' | 'INACTIVE' | 'LOCKED'

export interface User {
  id: string
  role: RoleCode
  full_name: string
  email: string
  phone: string
  status: UserStatus
  title?: string
  created_at: string
  /** Mã quyền từ Identity Service (chế độ API); chế độ demo suy ra từ vai trò */
  permissions?: string[]
  /** Toàn bộ chức danh (chế độ API) – một người có thể vừa là Quản lý vừa là Quản lý sự kiện */
  roles?: string[]
}

export type CustomerType = 'INDIVIDUAL' | 'COMPANY'
export interface Customer {
  id: string
  user_id?: string
  customer_type: CustomerType
  name: string
  contact_name?: string
  email: string
  phone: string
  address?: string
  note?: string
  created_by: string
  created_at: string
}

export type RequestSource = 'WEBSITE' | 'PHONE' | 'EMAIL' | 'FANPAGE' | 'DIRECT'
export type RequestStatus =
  | 'NEW' | 'RECEIVED' | 'CONSULTING' | 'QUALIFIED' | 'EVALUATING' | 'AWAITING_CUSTOMER_UPDATE' | 'EVALUATED'
  | 'QUOTED' | 'AWAITING_APPROVAL' | 'APPROVED' | 'EVENT_CREATED' | 'REJECTED' | 'CANCELLED'

export interface EventRequest {
  id: string
  code: string
  /** Gói sự kiện cố định CSKH đã áp dụng (nếu có) */
  package_id?: string
  /** Lý do hủy / từ chối (khách hàng xem được) */
  status_reason?: string
  /** Người hủy / từ chối */
  closed_by?: string
  customer_id?: string
  received_by?: string
  assigned_manager_id?: string
  requester_name: string
  requester_email: string
  requester_phone: string
  event_type: string
  expected_start_time: string
  expected_location: string
  guest_count: number
  expected_budget: number
  special_requirements?: string
  source: RequestSource
  status: RequestStatus
  /** Mức ưu tiên do Quản lý xác định khi đánh giá (UC-04); chưa đánh giá = undefined */
  priority?: Priority
  created_at: string
  updated_at: string
}

export interface ConsultationLog {
  id: string
  event_request_id: string
  staff_id: string
  content: string
  /** Ghi nhận liên hệ (UC-03): thời điểm, kênh, kết quả */
  contacted_at?: string
  channel?: 'phone' | 'email' | 'zalo' | 'meeting' | 'other'
  result?: 'reached' | 'unreachable'
  customer_feedback?: string
  next_action?: string
  next_follow_up_at?: string
  created_at: string
}

export type Feasibility = 'FEASIBLE' | 'NEED_MORE_INFO' | 'NOT_FEASIBLE'
export interface RequestEvaluation {
  id: string
  event_request_id: string
  evaluated_by: string
  feasibility: Feasibility
  scope_note: string
  resource_note: string
  risk_note: string
  estimated_cost: number
  conclusion: string
  created_at: string
}

export type QuotationStatus = 'DRAFT' | 'SENT' | 'ACCEPTED' | 'REVISION_REQUESTED' | 'REJECTED' | 'EXPIRED'
export interface QuotationItem {
  id: string
  name: string
  description?: string
  unit: string
  quantity: number
  unit_price: number
  /** GĐ6: nhóm hạng mục, số ngày (thành tiền = SL × ngày × đơn giá), đơn giá vốn NỘI BỘ (khách không nhận), chi tiết setup / nhân sự / vật tư */
  category?: string
  days?: number
  unit_cost?: number
  details?: import('../data/api/operations').ItemDetail[]
  note?: string
}
export interface Quotation {
  id: string
  quotation_code: string
  event_request_id: string
  customer_id?: string
  created_by: string
  version: number
  items: QuotationItem[]
  discount: number
  vat_rate: number
  valid_until: string
  payment_terms: string
  note?: string
  status: QuotationStatus
  sent_at?: string
  created_at: string
  /** UC-05: phương thức thanh toán, các giai đoạn thanh toán, điều kiện cung cấp, nội dung khách cần lưu ý */
  payment_method?: string
  payment_schedule?: string
  service_conditions?: string
  customer_notes?: string
  /** UC-06 11a: yêu cầu điều chỉnh theo từng hạng mục của khách */
  revision_requests?: QuotationRevisionRequest[]
  responded_at?: string
  /** GĐ6: mẫu báo giá đã dùng, tổng giá vốn (chỉ nội bộ) */
  template_code?: string
  cost_total?: number
  /** Chi phí tổng hợp (chịu VAT) và các khoản điều chỉnh khác (cộng sau VAT) */
  extra_charges?: QuoteCharge[]
  adjustments?: QuoteAdjustment[]
  included_costs?: string
  excluded_costs?: string
}
export interface QuoteCharge { name: string; mode: 'amount' | 'percent'; value: number; amount?: number }
export interface QuoteAdjustment { name: string; amount: number }
export interface QuotationRevisionRequest { id: string; item_id?: string; item_name: string; request: string; created_at: string }
export interface QuotationResponse {
  id: string
  quotation_id: string
  response_type: 'ACCEPTED' | 'REVISION_REQUESTED' | 'REJECTED'
  content?: string
  created_at: string
}

export type EventStatus =
  | 'WAITING_PLAN' | 'PLANNING' | 'PLAN_REVIEW' | 'ASSIGNED' | 'STAFFED'
  | 'IN_PROGRESS' | 'PAUSED' | 'COMPLETED' | 'CANCELLED'

export interface EventRecord {
  id: string
  /** Lý do hủy / tạm dừng và người thực hiện */
  status_reason?: string
  closed_by?: string
  event_code: string
  event_request_id: string
  quotation_id: string
  customer_id: string
  name: string
  event_type: string
  location: string
  start_time: string
  end_time: string
  guest_count: number
  budget: number
  contract_value: number
  manager_id: string
  event_manager_id: string
  member_ids: string[]
  status: EventStatus
  cover: string
  summary?: EventSummary
  created_at: string
}

export interface EventSummary {
  result: string
  lessons: string
  rating: number
  completed_at: string
}

export type TaskPhase = 'BEFORE_EVENT' | 'DURING_EVENT' | 'AFTER_EVENT'
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH'
export type TaskStatus = 'TODO' | 'ASSIGNED' | 'IN_PROGRESS' | 'REVIEW' | 'ISSUE' | 'DONE'

export interface TaskComment {
  id: string
  author_id: string
  content: string
  created_at: string
}
export interface TaskEvidence {
  id: string
  file_name: string
  file_type: 'IMAGE' | 'PDF' | 'EXCEL'
  size: string
  uploaded_by: string
  created_at: string
}
export interface EventTask {
  id: string
  event_id: string
  title: string
  description?: string
  phase: TaskPhase
  priority: Priority
  start_date: string
  due_date: string
  assignee_ids: string[]
  progress: number
  status: TaskStatus
  flagged: boolean
  evidences: TaskEvidence[]
  comments: TaskComment[]
  updated_at: string
  /** Chế độ API (T-305/T-306): máy chủ tính "Trễ hạn" (display_status = overdue) + giai đoạn kế hoạch */
  overdue?: boolean
  phase_id?: string
  /** Tên + thứ tự giai đoạn kế hoạch (= mục trong chi tiết báo giá) */
  phase_name?: string
  phase_order?: number
  /** Người phụ trách chính; việc con (checklist) đã xong / tổng */
  lead_id?: string
  /** Phải có tệp minh chứng mới hoàn thành được */
  requires_evidence?: boolean
  checklist_total?: number
  /** Số góp ý trao đổi với khách hàng (chế độ API) */
  comment_count?: number
  checklist_done?: number
}

export type CostType = 'ESTIMATED' | 'ACTUAL' | 'EXTRA'
export interface EventCost {
  id: string
  event_id: string
  task_id?: string
  category: string
  description: string
  cost_type: CostType
  amount: number
  receipt?: string
  recorded_by: string
  created_at: string
}

export type PaymentStatus = 'PENDING' | 'PAID' | 'OVERDUE'
export interface Payment {
  id: string
  event_id: string
  name: string
  amount: number
  due_date: string
  paid_at?: string
  method?: string
  status: PaymentStatus
}

export type IssueSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
export interface EventIssue {
  id: string
  event_id: string
  task_id?: string
  title: string
  description: string
  severity: IssueSeverity
  solution?: string
  result?: string
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED'
  reported_by: string
  created_at: string
}

export type EntityType = 'EVENT_REQUEST' | 'QUOTATION' | 'EVENT' | 'TASK' | 'USER'
export interface ActivityLog {
  id: string
  entity_type: EntityType
  entity_id: string
  actor_id: string
  action: string
  from_status?: string
  to_status?: string
  note?: string
  created_at: string
}

export interface Notification {
  id: string
  user_role: RoleCode | 'ALL'
  title: string
  body: string
  link: string
  read: boolean
  created_at: string
}

export interface AppData {
  users: User[]
  customers: Customer[]
  requests: EventRequest[]
  consultations: ConsultationLog[]
  evaluations: RequestEvaluation[]
  quotations: Quotation[]
  quotationResponses: QuotationResponse[]
  events: EventRecord[]
  tasks: EventTask[]
  costs: EventCost[]
  payments: Payment[]
  issues: EventIssue[]
  activities: ActivityLog[]
  notifications: Notification[]
}
