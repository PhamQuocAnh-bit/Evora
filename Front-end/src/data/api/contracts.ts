// Kiểu dữ liệu đúng theo hợp đồng API của Auth / User / Event Service (snake_case)

export interface ApiUser {
  id: string
  full_name: string
  username: string | null
  email: string
  phone: string | null
  status: 'active' | 'inactive' | 'locked'
  roles: string[]
  authorities: string[]
  created_at: string
  updated_at: string
}

export interface ApiDirectoryEntry { id: string; full_name: string; email: string | null; phone: string | null; roles: string[] }

export interface ApiRequest {
  id: string
  customer_id: string | null
  requester_user_id: string | null
  received_by: string | null
  assigned_manager_id: string | null
  requester_name: string
  requester_email: string
  requester_phone: string
  event_type: string
  expected_start_time: string | null
  expected_location: string | null
  guest_count: number | null
  expected_budget: number | null
  special_requirements: string | null
  source: string
  status: string
  created_at: string
  updated_at: string
  // Hồ sơ sự kiện chi tiết (UC-03) và ưu tiên (UC-04)
  priority: 'low' | 'medium' | 'high' | null
  customer_company: string | null
  customer_address: string | null
  /** Thông tin khách hàng bổ sung: CMND/CCCD, ngày sinh (YYYY-MM-DD), giới tính, nghề nghiệp */
  customer_id_number?: string | null
  customer_birth_date?: string | null
  customer_gender?: 'male' | 'female' | 'other' | null
  customer_occupation?: string | null
  /** Thông tin sự kiện: tên (không bắt buộc), thời gian kéo dài dự kiến (giờ) */
  event_name?: string | null
  expected_duration_hours?: number | null
  objective: string | null
  concept: string | null
  organization_format: string | null
  audience: string | null
  program_outline: string | null
  service_groups: string[]
  setup_requirements: string | null
  constraints_note: string | null
  /** Gói sự kiện cố định đã áp dụng */
  package_id?: string | null
  /** Loại hình yêu cầu (full = trọn gói, partial = từng mảng), các phần cần hỗ trợ, mục con chi tiết theo từng phần */
  request_scope?: 'full' | 'partial' | null
  support_areas?: string[]
  area_details?: Record<string, string[]>
  status_reason: string | null
  closed_by: string | null
}

export interface ApiConsultation {
  id: string
  event_request_id: string
  staff_id: string
  content: string | null
  contacted_at: string | null
  channel: 'phone' | 'email' | 'zalo' | 'meeting' | 'other' | null
  result: 'reached' | 'unreachable' | null
  customer_feedback: string | null
  next_action: string | null
  next_follow_up_at: string | null
  created_at: string
}

export interface ApiEvaluation {
  id: string
  event_request_id: string
  evaluated_by: string
  feasibility: string
  scope_note: string | null
  resource_note: string | null
  risk_note: string | null
  estimated_cost: number | null
  conclusion: string | null
  created_at: string
  priority: 'low' | 'medium' | 'high' | null
  result: 'accept' | 'need_customer' | 'reject' | null
  conditions: string | null
  notes: string | null
  customer_requests: string | null
  is_draft: boolean
  updated_at: string
}

export interface ApiQuotationItem {
  id: string; item_name: string; description: string | null; quantity: number; unit_price: number; total_price: number; note: string | null; unit: string | null
  // GĐ6 – unit_cost chỉ có khi nhân sự nội bộ xem
  category?: string | null; days?: number; unit_cost?: number; details?: import('./operations').ItemDetail[]
}

export interface ApiQuotation {
  id: string
  event_request_id: string
  customer_id: string | null
  created_by: string
  quotation_code: string
  version: number
  total_amount: number
  discount_amount: number
  vat_rate: number
  valid_until: string | null
  payment_terms: string | null
  note: string | null
  status: string
  items: ApiQuotationItem[]
  created_at: string
  updated_at: string
  template_code?: string | null
  cost_total?: number
  // Giai đoạn 2 (UC-05..06)
  payment_method: string | null
  payment_schedule: string | null
  service_conditions: string | null
  customer_notes: string | null
  sent_at: string | null
  responded_at: string | null
  /** Yêu cầu điều chỉnh theo từng hạng mục ở lần phản hồi gần nhất */
  revision_requests: ApiRevisionRequest[]
  /** Lời nhắn / lý do từ chối ở lần phản hồi gần nhất */
  response_message: string | null
  /** Chi phí tổng hợp (chịu VAT), các khoản điều chỉnh (sau VAT), chi phí đã / chưa bao gồm */
  extra_charges?: { name: string; mode: 'amount' | 'percent'; value: number; amount: number }[]
  charges_total?: number
  adjustments?: { name: string; amount: number }[]
  adjustments_total?: number
  included_costs?: string | null
  excluded_costs?: string | null
}
export interface ApiRevisionRequest { id: string; quotation_item_id: string | null; item_name: string; request: string; created_at: string }

export interface ApiEvent {
  id: string
  customer_id: string | null
  customer_user_id: string | null
  event_request_id: string
  quotation_id: string
  event_manager_id: string
  event_code: string
  name: string
  event_type: string
  start_time: string | null
  end_time: string | null
  location: string | null
  guest_count: number | null
  budget: number | null
  status: string
  created_at: string
  updated_at: string
  status_reason: string | null
  closed_by: string | null
  /** UC-10: có giá trị = đã Hoàn tất phân công */
  staffing_completed_at?: string | null
  /** Thành viên dự án, gồm cả người chưa được giao việc (khách hàng nhận rỗng) */
  member_ids?: string[]
}

export interface ApiTask {
  id: string
  event_id: string
  title: string
  description: string | null
  phase: string
  priority: string
  due_date: string | null
  progress_percent: number
  status: string
  is_customer_visible: boolean
  /** Phải có tệp minh chứng mới hoàn thành được (máy chủ cũ không trả = cần) */
  requires_evidence?: boolean
  assignee_ids: string[]
  created_at: string
  updated_at: string
  /** UC-12 7b (T-305): quá hạn, chưa xong / chưa chờ xác nhận – "overdue" ở display_status để hiện nhãn "Trễ hạn" */
  is_overdue?: boolean
  display_status?: string
}

export type CostStatus = 'pending' | 'approved' | 'rejected'
export interface ApiCost {
  id: string; event_id: string; recorded_by: string; cost_name: string; cost_type: string; amount: number; note: string | null; created_at: string
  // T-401 / UC-13
  task_id?: string | null; cost_estimate_item_id?: string | null; paid_at?: string | null; payment_method?: string | null; payee?: string | null
  evidence_report_id?: string | null; evidence_file_id?: string | null
  status?: CostStatus; reviewed_by?: string | null; reviewed_at?: string | null; reject_reason?: string | null
}

export interface TokenPair { access_token: string; refresh_token: string; token_type: string; expires_in: number }

export interface ApiRole { id: string; code: string; name: string; description: string | null; authorities: string[] }
export interface ApiAuthority { id: string; code: string; name: string; description: string | null; module: string; sort_order: number }
export interface ApiStaffProfile {
  id: string; user_id: string; employee_code: string; position: string | null; status: string; joined_at: string | null
  date_of_birth: string | null; id_number: string | null; address: string | null
}
export interface ApiCustomer {
  id: string; full_name: string; email: string; phone: string | null; status: 'active' | 'inactive' | 'locked'
  auth_provider: 'password' | 'google' | 'facebook'; last_login_at: string | null; created_at: string
  customer_type: 'individual' | 'company'; company_name: string | null; address: string | null; note: string | null
}
export interface ApiAuditEntry { id: string; actor_id: string | null; actor_name: string | null; action: string; target_id: string | null; target_label: string | null; detail: string | null; created_at: string }
export interface ApiAuditPage { items: ApiAuditEntry[]; total: number }
export type ApiCatalogKind = 'event_type' | 'service' | 'status'
export interface ApiCatalogItem {
  id: string; kind: ApiCatalogKind; group_code: string; code: string; name: string; description: string | null; tone: string | null
  sort_order: number; is_active: boolean; updated_at: string
}
export interface ApiEventReview { id: string; event_id: string; customer_user_id: string; rating: number; comment: string | null; created_at: string }
export interface ApiCustomerPage { items: ApiCustomer[]; total: number; active: number; locked: number }
/** Sự kiện đã tạo từ hồ sơ – phần hiện trên danh sách */
export interface ApiLifecycleEvent {
  id: string; event_code: string; name: string; status: string; staffing_completed_at: string | null; event_manager_id: string
  start_time: string | null; location: string | null; guest_count: number | null; progress: number
}
export type ApiRequestListItem = ApiRequest & { quoted_amount: number | null; stage: string; event: ApiLifecycleEvent | null }
export interface ApiRequestPage { items: ApiRequestListItem[]; total: number; stages?: Record<string, number> }
export interface ApiStatusHistory { id: string; old_status: string | null; new_status: string; actor_id: string | null; note: string | null; created_at: string }
export interface ApiNotification { id: string; title: string; body: string | null; link: string | null; read: boolean; created_at: string }
export interface ApiHold { request_id: string; user_id: string; until: string; extensions: number }
export interface ApiHoldStatus { hold: ApiHold | null; mine: boolean; hold_seconds: number; max_extensions: number }

// ---- UC-08/09: kế hoạch tổ chức (T-301, T-302)
export type ApiResourceType = 'personnel' | 'equipment' | 'vendor' | 'venue' | 'other'
export interface ApiPlannedResource { type: ApiResourceType; name: string; quantity: number; unit: string; note?: string | null }
export type ApiPlanStatus = 'draft' | 'pending_approval' | 'approved' | 'revision_requested'
export interface ApiPlanPhase {
  id: string; event_id: string; name: string; sort_order: number
  planned_start_at: string | null; planned_end_at: string | null; objective: string | null; note: string | null
}
export interface ApiPlanTask extends ApiTask {
  phase_id: string | null; phase_name?: string | null; phase_order?: number | null; planned_start_at: string | null; planned_resources: ApiPlannedResource[]
  /** Thời lượng ước tính (giờ), kết quả bàn giao, ghi chú, công việc tiền nhiệm, người phụ trách chính */
  estimated_hours?: number | null; deliverable?: string | null; plan_note?: string | null; predecessor_ids?: string[]; lead_id?: string | null
  /** Hạng mục báo giá mà công việc thực hiện (null = việc nội bộ) */
  quotation_item_id?: string | null
}
/** Team dự án: thành viên + vai trò / bộ phận tham gia */
export interface ApiTeamMember { user_id: string; project_role: string | null; joined_at: string }
/** Gợi ý kế hoạch: mẫu theo loại hình sự kiện + hạng mục báo giá đã xác nhận */
export interface ApiPlanSuggestion {
  template_code: string | null; template_name: string | null
  phases: { name: string; planned_start_at: string; planned_end_at: string; objective: string | null }[]
  tasks: {
    title: string; description: string | null; phase_index: number; planned_start_at: string; due_date: string; priority: 'low' | 'medium' | 'high'
    planned_resources: ApiPlannedResource[]; deliverable: string | null; source: 'quotation' | 'template' | 'package' | 'dossier' | 'ai'; quotation_item_id: string | null; estimated_hours: number | null
  }[]
  milestones: { title: string; due_at: string }[]
}
/** EV-S12: gợi ý theo luật + việc AI bổ sung (source = 'ai') */
export interface ApiAiPlanSuggestion extends ApiPlanSuggestion { ai_added: number; ai_rejected: number }
export interface ApiEventPlan {
  id: string; event_id: string; version: number; status: ApiPlanStatus; summary: string | null; resources: ApiPlannedResource[]
  submitted_by: string | null; submitted_at: string | null; reviewed_by: string | null; reviewed_at: string | null; review_note: string | null
  created_at: string; updated_at: string
}
export interface ApiPlanView { plan: ApiEventPlan | null; team: ApiTeamMember[]; phases: ApiPlanPhase[]; tasks: ApiPlanTask[]; editable: boolean
  /** Báo giá đã chốt – căn cứ lập kế hoạch */
  quotation: { id: string; version: number; items: ApiQuotationItem[] } }

// ---- FR-30 báo cáo tổng quan (T-701)
export interface ApiStatusCount { status: string; count: number }
export interface ApiMonthPoint { month: string; requests: number; quotations: number; events: number; revenue: number }
/** T-703: `GET /reports/activity` – một dòng status_histories */
export interface ApiActivity {
  id: string
  entity_type: 'event_request' | 'quotation' | 'event' | 'event_plan' | 'task' | string
  entity_id: string
  entity_label: string | null
  request_id: string | null
  event_id: string | null
  old_status: string | null
  new_status: string
  note: string | null
  /** null = hệ thống */
  actor_id: string | null
  created_at: string
}
export interface ApiActivityPage { items: ApiActivity[]; total: number; limit: number; offset: number; scope: 'all' | 'own' }

export interface ApiReportOverview {
  from: string; to: string; scope: 'all' | 'own'
  new_requests: number; quotations_awaiting: number; events_active: number; plans_awaiting: number
  requests_by_status: ApiStatusCount[]; quotations_by_status: ApiStatusCount[]; events_by_status: ApiStatusCount[]
  funnel_requests: number; funnel_quoted: number; funnel_accepted: number; funnel_events: number
  win_rate: number; revenue: number; actual_cost: number; profit: number
  monthly: ApiMonthPoint[]
}
