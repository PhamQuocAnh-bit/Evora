import type {
  ApiAuditPage, ApiAuthority, ApiCatalogItem, ApiCatalogKind, ApiConsultation, ApiCost, ApiCustomer, ApiCustomerPage, ApiEventReview, ApiDirectoryEntry, ApiNotification, ApiEvaluation, ApiEvent, ApiQuotation, ApiRequest, ApiRequestPage, ApiRole,
  ApiHold, ApiHoldStatus, ApiPlannedResource, ApiPlanSuggestion, ApiAiPlanSuggestion, ApiPlanView, ApiActivityPage, ApiReportOverview, ApiStaffProfile, ApiStatusHistory, ApiTask, ApiUser, TokenPair,
} from './contracts'
import { http } from './http'
import type { ScheduleConflicts, ScheduleProbe } from './schedule'

const page = '?limit=100&offset=0'

/** Chuỗi truy vấn, bỏ qua giá trị rỗng */
function query(params: object): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
  return search.toString()
}

export interface RequestSearchParams {
  /** Giai đoạn vòng đời (app/lifecycle.ts); có thì kết quả kèm số đếm từng giai đoạn */
  stage?: string
  q?: string; status?: string; sort?: string; from?: string; to?: string; min_amount?: number; max_amount?: number; limit: number; offset: number
}

/** `email`: máy chủ gửi mã qua email; `dev_file`: chưa cấu hình SMTP, mã chỉ ghi vào .build/tmp/dev-otp.log */
export type OtpDelivery = 'email' | 'dev_file'
export const DEV_OTP_HINT = 'Máy chủ chưa cấu hình gửi email – mã nằm ở dòng cuối file .build/tmp/dev-otp.log.'

export const authApi = {
  login: (email: string, password: string) => http.post<TokenPair>('auth', '/auth/login', { email, password }, false),
  // Đăng ký 2 bước: gửi OTP về email (202), nhập đúng mã mới tạo tài khoản và nhận token
  register: (input: { email: string; password: string; full_name: string; phone?: string }) =>
    http.post<{ email: string; expires_in_minutes: number; delivery: OtpDelivery }>('auth', '/auth/register', input, false),
  verifyRegistration: (email: string, otp: string) => http.post<TokenPair>('auth', '/auth/verify-registration', { email, otp }, false),
  // Identity tự xác minh access token với Google trước khi cấp phiên
  google: (access_token: string) => http.post<TokenPair>('auth', '/auth/google', { access_token }, false),
  // Identity kiểm tra token với Facebook Graph API (đúng ứng dụng) rồi lấy email
  facebook: (access_token: string) => http.post<TokenPair>('auth', '/auth/facebook', { access_token }, false),
  // Người dùng đang đăng nhập. Thành công: các thiết bị khác bị đăng xuất, thiết bị này nhận cặp token mới
  // Đổi mật khẩu 2 bước: đúng mật khẩu hiện tại → OTP gửi về email; nhập OTP mới áp dụng mật khẩu mới
  changePassword: (current_password: string, new_password: string) =>
    http.post<{ expires_in_minutes: number; delivery: OtpDelivery }>('auth', '/auth/change-password', { current_password, new_password }),
  confirmPasswordChange: (otp: string) => http.post<TokenPair>('auth', '/auth/change-password/confirm', { otp }),
  requestEmailChange: (new_email: string, current_password: string) =>
    http.post<{ new_email: string; expires_in_minutes: number; delivery: OtpDelivery }>('auth', '/auth/change-email', { new_email, current_password }),
  confirmEmailChange: (otp: string) => http.post<TokenPair>('auth', '/auth/change-email/confirm', { otp }),
  logout: (refresh_token: string) => http.post<void>('auth', '/auth/logout', { refresh_token }, false),
  // FR-04: Identity luôn trả 202 dù email có tồn tại hay không
  forgotPassword: (email: string) => http.post<{ delivery: OtpDelivery }>('auth', '/auth/forgot-password', { email }, false),
  resetPassword: (email: string, otp: string, new_password: string) => http.post<void>('auth', '/auth/reset-password', { email, otp, new_password }, false),
}

export const userApi = {
  get: (id: string) => http.get<ApiUser>('users', `/users/${id}`),
  list: () => http.get<ApiUser[]>('users', `/users${page}`),
  directory: () => http.get<ApiDirectoryEntry[]>('users', '/directory'),
  update: (id: string, input: { full_name?: string; phone?: string }) => http.patch<ApiUser>('users', `/users/${id}`, input),
  setStatus: (id: string, status: 'active' | 'inactive' | 'locked') => http.put<ApiUser>('users', `/users/${id}/status`, { status }),
  assignRole: (id: string, role: string) => http.put<void>('users', `/users/${id}/roles/${role}`),
  removeRole: (id: string, role: string) => http.del<void>('users', `/users/${id}/roles/${role}`),
  // Admin tạo nhân viên với đầy đủ thông tin bắt buộc
  createStaff: (input: NewStaffPayload) => http.post<{ user: ApiUser; profile: ApiStaffProfile }>('users', '/users/staff', input),
  staffProfile: (id: string) => http.get<ApiStaffProfile>('users', `/users/${id}/staff-profile`),
  // Chức danh & quyền
  roles: () => http.get<ApiRole[]>('users', '/roles'),
  authorities: () => http.get<ApiAuthority[]>('users', '/authorities'),
  createRole: (input: { code: string; name: string; description?: string }) => http.post<ApiRole>('users', '/roles', input),
  deleteRole: (code: string) => http.del<void>('users', `/roles/${code}`),
  grant: (role: string, authority: string) => http.put<void>('users', `/roles/${role}/authorities/${authority}`),
  revoke: (role: string, authority: string) => http.del<void>('users', `/roles/${role}/authorities/${authority}`),
  // Khách hàng (tài khoản đăng nhập) – lọc, phân trang ở máy chủ
  customers: (params: { q?: string; status?: string; limit: number; offset: number }) => http.get<ApiCustomerPage>('users', `/customers?${query(params)}`),
  createCustomer: (input: CustomerPayload & { email: string }) => http.post<ApiCustomer>('users', '/customers', input),
  updateCustomer: (id: string, input: CustomerPayload) => http.put<ApiCustomer>('users', `/customers/${id}`, input),
  // Nhật ký thao tác quản trị; `action` nhận cả nhóm (user, customer, role)
  audit: (params: { q?: string; action?: string; limit: number; offset: number }) => http.get<ApiAuditPage>('users', `/audit?${query(params)}`),
  setCustomerStatus: (id: string, status: 'active' | 'locked') => http.put<ApiUser>('users', `/customers/${id}/status`, { status }),
}

export interface CustomerPayload {
  full_name: string; phone: string; customer_type: 'individual' | 'company'; company_name?: string; address?: string; note?: string
}

export interface CatalogPayload { name: string; description?: string; tone?: string; sort_order: number; is_active: boolean }
export const catalogApi = {
  list: (all = false) => http.get<ApiCatalogItem[]>('events', `/catalogs${all ? '?all=true' : ''}`),
  create: (input: CatalogPayload & { kind: ApiCatalogKind }) => http.post<ApiCatalogItem>('events', '/catalogs', input),
  update: (id: string, input: CatalogPayload) => http.put<ApiCatalogItem>('events', `/catalogs/${id}`, input),
  remove: (id: string) => http.del<void>('events', `/catalogs/${id}`),
}

export interface DossierPayload {
  requester_name?: string; requester_phone?: string; requester_email?: string; customer_company?: string; customer_address?: string
  customer_id_number?: string; customer_birth_date?: string; customer_gender?: string; customer_occupation?: string
  event_name?: string; expected_duration_hours?: number
  request_scope?: string; support_areas?: string[]; area_details?: Record<string, string[]>
  event_type?: string; expected_start_time?: string; expected_location?: string; guest_count?: number; expected_budget?: number
  objective?: string; concept?: string; organization_format?: string; audience?: string; program_outline?: string
  service_groups?: string[]; setup_requirements?: string; special_requirements?: string; constraints_note?: string
}
export interface EvaluationPayload {
  priority?: string; result?: string; scope_note?: string; conditions?: string; notes?: string; risk_note?: string
  customer_requests?: string; estimated_cost?: number; draft?: boolean
}
export const notificationApi = {
  // T-310: thông báo do Notification Service phục vụ (trước đây Event /notifications) – JSON giữ nguyên
  list: () => http.get<ApiNotification[]>('notifications', ''),
  unreadCount: () => http.get<{ unread: number }>('notifications', '/unread-count'),
  read: (ids: string[] = []) => http.post<void>('notifications', '/read', { ids }),
}

export interface NewStaffPayload {
  full_name: string; email: string; phone: string; date_of_birth: string; id_number: string; address: string; role_code: string; password: string
}

export interface NewRequestPayload {
  /** CSKH tạo thay cho khách đã có tài khoản */
  customer_id?: string
  requester_name: string
  requester_email: string
  requester_phone: string
  event_type: string
  expected_start_time?: string
  expected_location?: string
  guest_count?: number
  expected_budget?: number
  special_requirements?: string
  source?: string
}

export const requestApi = {
  list: () => http.get<ApiRequest[]>('events', `/requests${page}`),
  // T-705: báo giá + tư vấn + đánh giá của mọi hồ sơ trong phạm vi – 1 lời gọi (thay N+1)
  related: () => http.get<{ quotations: ApiQuotation[]; consultations: ApiConsultation[]; evaluations: ApiEvaluation[] }>('events', `/requests/related${page}`),
  // Danh sách theo thời gian gửi / số tiền: lọc, sắp xếp, phân trang ở máy chủ
  search: (params: RequestSearchParams) => http.get<ApiRequestPage>('events', `/requests/search?${query(params)}`),
  create: (input: NewRequestPayload) => http.post<ApiRequest>('events', '/requests', input),
  get: (id: string) => http.get<ApiRequest>('events', `/requests/${id}`),
  // Giữ xác minh hồ sơ (như giữ ghế khi đặt vé)
  holds: () => http.get<ApiHold[]>('events', '/requests/holds'),
  holdStatus: (id: string) => http.get<ApiHoldStatus>('events', `/requests/${id}/hold`),
  hold: (id: string) => http.post<ApiHoldStatus>('events', `/requests/${id}/hold`, {}),
  extendHold: (id: string) => http.post<ApiHoldStatus>('events', `/requests/${id}/hold/extend`, {}),
  releaseHold: (id: string) => http.del<ApiHoldStatus>('events', `/requests/${id}/hold`),
  transition: (id: string, input: { status: string; note?: string; assigned_manager_id?: string }) => http.put<ApiRequest>('events', `/requests/${id}/status`, input),
  // UC Tiếp nhận yêu cầu: chỉ yêu cầu Mới; người tiếp nhận thành người phụ trách
  receive: (id: string, note?: string) => http.post<ApiRequest>('events', `/requests/${id}/receive`, { note }),
  history: (id: string) => http.get<ApiStatusHistory[]>('events', `/requests/${id}/history`),
  // UC-03: hoàn thiện hồ sơ, ghi nhận liên hệ, chuyển đánh giá
  updateDossier: (id: string, input: DossierPayload) => http.patch<ApiRequest>('events', `/requests/${id}/dossier`, input),
  addContact: (id: string, input: { contacted_at: string; channel: string; result: string; note?: string }) => http.post<ApiConsultation>('events', `/requests/${id}/contacts`, input),
  submitEvaluation: (id: string, manager_id: string, note?: string) => http.post<ApiRequest>('events', `/requests/${id}/submit-evaluation`, { manager_id, note }),
  /** 06/12/2026 – Quản lý: duyệt hồ sơ khách đã đồng ý / trả về CSKH bổ sung / từ chối (kèm lý do) */
  approve: (id: string) => http.post<ApiRequest>('events', `/requests/${id}/approve`, {}),
  returnToSales: (id: string, note: string) => http.post<ApiRequest>('events', `/requests/${id}/return`, { note }),
  rejectByManager: (id: string, note: string) => http.post<ApiRequest>('events', `/requests/${id}/reject`, { note }),
  // UC-04: phiếu đánh giá (lưu nháp / xác nhận)
  evaluate: (id: string, input: EvaluationPayload) => http.post<ApiEvaluation>('events', `/requests/${id}/evaluations`, input),
  evaluationDraft: (id: string) => http.get<ApiEvaluation | null>('events', `/requests/${id}/evaluation-draft`),
  consultations: (id: string) => http.get<ApiConsultation[]>('events', `/requests/${id}/consultations`),
  addConsultation: (id: string, input: { content: string; customer_feedback?: string; next_action?: string; next_follow_up_at?: string }) =>
    http.post<ApiConsultation>('events', `/requests/${id}/consultations`, input),
  evaluations: (id: string) => http.get<ApiEvaluation[]>('events', `/requests/${id}/evaluations`),
  addEvaluation: (id: string, input: { feasibility: string; scope_note?: string; resource_note?: string; risk_note?: string; estimated_cost?: number; conclusion?: string }) =>
    http.post<ApiEvaluation>('events', `/requests/${id}/evaluations`, input),
  quotations: (id: string) => http.get<ApiQuotation[]>('events', `/requests/${id}/quotations`),
}

/** Nội dung báo giá (UC-05) – dùng cho cả lập mới và sửa bản nháp */
export interface QuotationPayload {
  valid_until?: string; payment_terms?: string; note?: string; discount_amount: number; vat_rate: number
  payment_method?: string; payment_schedule?: string; service_conditions?: string; customer_notes?: string
  items: {
    item_name: string; description?: string; quantity: number; unit_price: number; unit?: string; note?: string
    // GĐ6: nhóm, số ngày, đơn giá vốn (nội bộ), chi tiết setup / nhân sự / vật tư
    category?: string; days?: number; unit_cost?: number; details?: import('./operations').ItemDetail[]
  }[]
  template_code?: string
  extra_charges?: { name: string; mode: 'amount' | 'percent'; value: number }[]
  adjustments?: { name: string; amount: number }[]
  included_costs?: string
  excluded_costs?: string
}
export type QuotationResponseType = 'accepted' | 'revision_requested' | 'rejected'
export interface QuotationResponsePayload {
  response_type: QuotationResponseType
  /** Bắt buộc khi từ chối (lý do) */
  message?: string
  /** Bắt buộc khi yêu cầu điều chỉnh: hạng mục + nội dung điều chỉnh */
  revisions?: { quotation_item_id: string | null; request: string }[]
}

export const quotationApi = {
  create: (requestId: string, input: QuotationPayload) => http.post<ApiQuotation>('events', `/requests/${requestId}/quotations`, input),
  // UC-05 8a: sửa báo giá còn ở trạng thái nháp
  update: (id: string, input: QuotationPayload) => http.put<ApiQuotation>('events', `/quotations/${id}`, input),
  send: (id: string) => http.post<ApiQuotation>('events', `/quotations/${id}/send`),
  // UC-06: khách đồng ý / yêu cầu điều chỉnh theo hạng mục / từ chối (bắt buộc lý do)
  respond: (id: string, input: QuotationResponsePayload) => http.post<unknown>('events', `/quotations/${id}/responses`, input),
}

export const eventApi = {
  list: () => http.get<ApiEvent[]>('events', `/events${page}`),
  // T-705: công việc + chi phí của mọi sự kiện trong phạm vi – 1 lời gọi (thay N+1)
  related: () => http.get<{ tasks: ApiTask[]; costs: ApiCost[] }>('events', `/events/related${page}`),
  create: (requestId: string, input: { quotation_id: string; name: string; event_manager_id?: string; start_time?: string; end_time?: string; location?: string; guest_count?: number; budget?: number }) =>
    http.post<ApiEvent>('events', `/requests/${requestId}/events`, input),
  // Khách đánh giá sau khi sự kiện hoàn thành (mỗi sự kiện một lần)
  getReview: (id: string) => http.get<ApiEventReview | null>('events', `/events/${id}/review`),
  review: (id: string, input: { rating: number; comment?: string }) => http.post<ApiEventReview>('events', `/events/${id}/review`, input),
  transition: (id: string, status: string, note?: string) => http.put<ApiEvent>('events', `/events/${id}/status`, { status, note }),
  /** Đội ngũ sự kiện; Quản lý / QLSK phụ trách thêm nhân viên thực hiện vào sự kiện */
  team: (id: string) => http.get<{ user_id: string; project_role: string | null; joined_at: string }[]>('events', `/events/${id}/team`),
  addMember: (id: string, userId: string, projectRole?: string) => http.post<void>('events', `/events/${id}/members`, { user_id: userId, project_role: projectRole || undefined }),
  // UC-10: Hoàn tất phân công (mọi công việc đã có người thực hiện)
  completeStaffing: (id: string) => http.post<ApiEvent>('events', `/events/${id}/assignments/complete`),
  history: (id: string) => http.get<ApiStatusHistory[]>('events', `/events/${id}/history`),
  tasks: (id: string) => http.get<ApiTask[]>('events', `/events/${id}/tasks`),
  createTask: (id: string, input: { title: string; description?: string; phase: string; priority: string; due_date?: string; is_customer_visible: boolean }) =>
    http.post<ApiTask>('events', `/events/${id}/tasks`, input),
  // EV-S11: cảnh báo trùng lịch nhân sự với sự kiện khác (chỉ cảnh báo, không chặn giao việc)
  scheduleConflicts: (input: { event_id: string; items: ScheduleProbe[] }) => http.post<ScheduleConflicts[]>('events', '/schedule-conflicts', input),
  assignTask: (taskId: string, user_id: string) => http.post<void>('events', `/tasks/${taskId}/assignees`, { user_id }),
  // UC-11 (T-304): tiến độ 0–99 + nội dung đã thực hiện (bắt buộc); KHÔNG đổi trạng thái qua đây
  updateTaskProgress: (taskId: string, input: { progress_percent: number; note: string; interim_result?: string }) => http.put<ApiTask>('events', `/tasks/${taskId}/progress`, input),
  startTask: (taskId: string, note?: string) => http.post<ApiTask>('events', `/tasks/${taskId}/start`, { note }),
  reportTaskIssue: (taskId: string, input: { content: string; cause?: string; support_needed?: string }) => http.post<{ id: string }>('events', `/tasks/${taskId}/issues`, input),
  // Báo cáo nháp ⇒ report_id để tải minh chứng (File: entity_type task_progress); gửi xác nhận cần ≥ 1 minh chứng (T-306 làm màn hình)
  createTaskReport: (taskId: string, result?: string) => http.post<{ report_id: string; task_id: string }>('events', `/tasks/${taskId}/reports`, { result }),
  submitTask: (taskId: string, input: { report_id?: string; result: string }) => http.post<ApiTask>('events', `/tasks/${taskId}/submit-completion`, input),
  // UC-12 (T-305): QLSK theo dõi & xác nhận – màn hình ở T-306
  eventProgress: (eventId: string) => http.get<unknown>('events', `/events/${eventId}/progress`),
  reviewTask: (taskId: string, input: { decision: 'approve' | 'request_revision'; note?: string; items?: string[] }) => http.post<ApiTask>('events', `/tasks/${taskId}/review`, input),
  remindTask: (taskId: string, note?: string) => http.post<ApiTask>('events', `/tasks/${taskId}/reminders`, { note }),
  changeTaskDue: (taskId: string, input: { due_date: string; reason: string }) => http.put<ApiTask>('events', `/tasks/${taskId}/due-date`, input),
  reassignTask: (taskId: string, input: { from_user_id: string; to_user_id: string; reason: string }) => http.post<ApiTask>('events', `/tasks/${taskId}/reassign`, input),
  costs: (id: string) => http.get<ApiCost[]>('events', `/events/${id}/costs`),
  recordCost: (id: string, input: { cost_name: string; cost_type: string; amount: number; note?: string }) => http.post<ApiCost>('events', `/events/${id}/costs`, input),
}

/** Lưu nháp kế hoạch: thay toàn bộ giai đoạn + công việc. Giai đoạn đã có dùng chính id làm `key`. */
export interface SavePlanPayload {
  summary?: string
  team?: { user_id: string; project_role?: string }[]
  team_base?: string[]
  phases: { key: string; name: string; planned_start_at?: string; planned_end_at?: string; objective?: string; note?: string }[]
  tasks: {
    id?: string; key?: string; phase_key?: string; title: string; description?: string; planned_start_at?: string; due_date?: string
    priority: 'low' | 'medium' | 'high'; is_customer_visible: boolean; planned_resources: ApiPlannedResource[]
    estimated_hours?: number; deliverable?: string; note?: string; predecessor_keys: string[]; lead_id?: string; collaborator_ids: string[]
    quotation_item_id?: string; requires_evidence: boolean
  }[]
}
export const planApi = {
  get: (eventId: string) => http.get<ApiPlanView>('events', `/events/${eventId}/plan`),
  save: (eventId: string, input: SavePlanPayload) => http.put<ApiPlanView>('events', `/events/${eventId}/plan`, input),
  submit: (eventId: string) => http.post<unknown>('events', `/events/${eventId}/plan/submit`),
  suggestions: (eventId: string) => http.get<ApiPlanSuggestion>('events', `/events/${eventId}/plan/suggestions`),
  // EV-S12: AI bổ sung việc còn thiếu – POST vì mỗi lần gọi tốn phí
  aiSuggestions: (eventId: string) => http.postSlow<ApiAiPlanSuggestion>('events', `/events/${eventId}/plan/ai-suggestions`, 130_000),
  review: (eventId: string, decision: 'approve' | 'request_revision', note?: string) => http.post<unknown>('events', `/events/${eventId}/plan/review`, { decision, note }),
}

export const reportApi = {
  // Quản lý / Admin: toàn bộ; QLSK: sự kiện mình phụ trách (máy chủ quyết định phạm vi)
  overview: (params: { from?: string; to?: string } = {}) => http.get<ApiReportOverview>('events', `/reports/overview?${query(params)}`),
  // T-703: hoạt động gần đây (status_histories), mới nhất trước; cùng phạm vi với overview
  activity: (params: { limit?: number; offset?: number; request_id?: string; entity_type?: string; q?: string; from?: string; to?: string } = {}) => http.get<ApiActivityPage>('events', `/reports/activity?${query(params)}`),
}
