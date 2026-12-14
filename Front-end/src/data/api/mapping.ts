// Chuyển dữ liệu backend (snake_case, trạng thái chữ thường) sang mô hình giao diện (AppData)
import type {
  AppData, Customer, EventCost, EventRecord, EventRequest, EventStatus, EventTask, Feasibility, Priority, Quotation,
  QuotationResponse, QuotationStatus, RequestSource, RequestStatus, RoleCode, TaskPhase, TaskStatus, User,
} from '../../types/models'
import type { ApiCatalogItem, ApiConsultation, ApiCost, ApiDirectoryEntry, ApiEvaluation, ApiEvent, ApiQuotation, ApiRequest, ApiTask, ApiUser } from './contracts'
import { applyCatalogs } from '../catalogs'
import { catalogApi, eventApi, requestApi, userApi } from './endpoints'

// Một người có thể có nhiều vai trò – chọn vai trò cao nhất để hiển thị giao diện
const ROLE_PRIORITY: [string, RoleCode][] = [
  ['admin', 'ADMIN'], ['manager', 'MANAGER'], ['event_manager', 'EVENT_MANAGER'], ['cskh', 'CSKH'], ['sales', 'CSKH'], ['event_staff', 'STAFF'], ['customer', 'CUSTOMER'],
]
export function mapRole(roles: string[]): RoleCode {
  const known = ROLE_PRIORITY.find(([code]) => code !== 'customer' && roles.includes(code))?.[1]
  if (known) return known
  // Chức danh do admin tự thêm (vd. kế toán, trưởng phòng): là nhân viên, quyền lấy theo danh sách quyền thật
  if (roles.some((code) => code !== 'customer')) return 'STAFF'
  return 'CUSTOMER'
}

const REQUEST_STATUS: Record<string, RequestStatus> = {
  new: 'NEW', received: 'RECEIVED', consulting: 'CONSULTING', qualified: 'QUALIFIED', assigned_to_manager: 'QUALIFIED',
  evaluating: 'EVALUATING', awaiting_customer_update: 'AWAITING_CUSTOMER_UPDATE', awaiting_quotation: 'EVALUATED', quotation_rejected: 'REJECTED',
  quoted: 'EVALUATED', revision_requested: 'EVALUATED', awaiting_customer: 'QUOTED', accepted: 'AWAITING_APPROVAL', approved: 'APPROVED',
  event_created: 'EVENT_CREATED', rejected: 'REJECTED', closed: 'CANCELLED',
}
const QUOTATION_STATUS: Record<string, QuotationStatus> = {
  draft: 'DRAFT', sent: 'SENT', accepted: 'ACCEPTED', revision_requested: 'REVISION_REQUESTED', rejected: 'REJECTED', expired: 'EXPIRED',
}
const EVENT_STATUS: Record<string, EventStatus> = {
  // planning ở máy chủ = kế hoạch đã gửi, chờ Quản lý xác nhận
  new: 'WAITING_PLAN', planning: 'PLAN_REVIEW', assigned: 'ASSIGNED', in_progress: 'IN_PROGRESS', paused: 'PAUSED', completed: 'COMPLETED', cancelled: 'CANCELLED',
}
const TASK_STATUS: Record<string, TaskStatus> = { todo: 'TODO', assigned: 'ASSIGNED', in_progress: 'IN_PROGRESS', pending_review: 'REVIEW', issue: 'ISSUE', done: 'DONE' }
export const TASK_STATUS_TO_API: Partial<Record<TaskStatus, string>> = { ASSIGNED: 'assigned', IN_PROGRESS: 'in_progress', REVIEW: 'pending_review', ISSUE: 'issue', DONE: 'done' }

const COVERS = ['/images/gala-dinner.jpg', '/images/conference-stage.jpg', '/images/celebration.jpg', '/images/conference-hero.jpg', '/images/corporate-banquet.jpg', '/images/audience.jpg']
const cover = (id: string) => COVERS[[...id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % COVERS.length]
const shortCode = (prefix: string, id: string) => `${prefix}-${id.replace(/-/g, '').slice(0, 6).toUpperCase()}`
const customerKey = (r: Pick<ApiRequest, 'requester_user_id' | 'customer_id' | 'requester_email'>) => r.requester_user_id ?? r.customer_id ?? `email:${r.requester_email.toLowerCase()}`

export function toUser(user: ApiUser | ApiDirectoryEntry): User {
  const full = user as Partial<ApiUser>
  return {
    id: user.id,
    role: mapRole(user.roles),
    full_name: user.full_name,
    email: user.email ?? '',
    phone: user.phone ?? '',
    status: (full.status?.toUpperCase() as User['status']) ?? 'ACTIVE',
    created_at: full.created_at ?? new Date().toISOString(),
    // Danh bạ không có quyền; chỉ hồ sơ đầy đủ (/users/{id}) mới mang quyền
    permissions: full.authorities,
    roles: user.roles,
  }
}

export function toRequest(r: ApiRequest, evaluations: ApiEvaluation[]): EventRequest {
  let status = REQUEST_STATUS[r.status] ?? 'NEW'
  // Quản lý đã đánh giá khả thi nhưng chưa lập báo giá → "Chờ lập báo giá"
  if (r.status === 'assigned_to_manager' && evaluations.some((e) => e.event_request_id === r.id && e.feasibility === 'feasible')) status = 'EVALUATED'
  return {
    id: r.id,
    code: shortCode('YC', r.id),
    customer_id: customerKey(r),
    received_by: r.received_by ?? undefined,
    assigned_manager_id: r.assigned_manager_id ?? undefined,
    requester_name: r.requester_name,
    requester_email: r.requester_email,
    requester_phone: r.requester_phone,
    event_type: r.event_type,
    expected_start_time: r.expected_start_time ?? r.created_at,
    expected_location: r.expected_location ?? '',
    guest_count: r.guest_count ?? 0,
    expected_budget: r.expected_budget ?? 0,
    special_requirements: r.special_requirements ?? '',
    source: (r.source.toUpperCase() as RequestSource) ?? 'WEBSITE',
    status,
    // Chỉ có sau khi Quản lý đánh giá (UC-04) – chưa đánh giá thì để trống, không gán mặc định
    priority: r.priority ? (r.priority.toUpperCase() as Priority) : undefined,
    created_at: r.created_at,
    updated_at: r.updated_at,
    status_reason: r.status_reason ?? undefined,
    package_id: r.package_id ?? undefined,
    closed_by: r.closed_by ?? undefined,
  }
}

function toQuotation(q: ApiQuotation): Quotation {
  return {
    id: q.id,
    quotation_code: quotationCode(q.event_request_id),
    event_request_id: q.event_request_id,
    customer_id: q.customer_id ?? undefined,
    created_by: q.created_by,
    version: q.version,
    items: q.items.map((item) => ({ id: item.id, name: item.item_name, description: item.description ?? undefined, unit: item.unit ?? 'Gói', quantity: item.quantity, unit_price: item.unit_price, category: item.category ?? undefined, days: item.days ?? 1, unit_cost: item.unit_cost, details: item.details ?? [], note: item.note ?? undefined })),
    template_code: q.template_code ?? undefined,
    cost_total: q.cost_total,
    discount: q.discount_amount,
    vat_rate: q.vat_rate,
    valid_until: q.valid_until ? new Date(`${q.valid_until}T23:59:00`).toISOString() : q.created_at,
    payment_terms: q.payment_terms ?? '',
    note: q.note ?? undefined,
    status: QUOTATION_STATUS[q.status] ?? 'DRAFT',
    sent_at: q.sent_at ?? (q.status === 'draft' ? undefined : q.updated_at),
    created_at: q.created_at,
    payment_method: q.payment_method ?? undefined,
    payment_schedule: q.payment_schedule ?? undefined,
    service_conditions: q.service_conditions ?? undefined,
    customer_notes: q.customer_notes ?? undefined,
    revision_requests: (q.revision_requests ?? []).map((r) => ({ id: r.id, item_id: r.quotation_item_id ?? undefined, item_name: r.item_name, request: r.request, created_at: r.created_at })),
    responded_at: q.responded_at ?? undefined,
    extra_charges: q.extra_charges ?? [],
    adjustments: q.adjustments ?? [],
    included_costs: q.included_costs ?? undefined,
    excluded_costs: q.excluded_costs ?? undefined,
  }
}

const RESPONSE_TYPE: Record<string, QuotationResponse['response_type']> = { accepted: 'ACCEPTED', revision_requested: 'REVISION_REQUESTED', rejected: 'REJECTED' }

/** Phản hồi gần nhất của khách trên mỗi báo giá (máy chủ trả kèm báo giá: responded_at, response_message, revision_requests) */
function toResponses(q: ApiQuotation): QuotationResponse[] {
  const type = RESPONSE_TYPE[q.status]
  if (!type || !q.responded_at) return []
  // Hạng mục cần điều chỉnh hiển thị riêng từ quote.revision_requests
  const content = q.response_message ?? undefined
  return [{ id: `${q.id}-response`, quotation_id: q.id, response_type: type, content, created_at: q.responded_at }]
}

/** UC-10: 'assigned' tách thành Chờ phân công / Đã phân công theo staffing_completed_at */
export const eventStatusOf = (e: { status: string; staffing_completed_at?: string | null }): EventStatus =>
  e.status === 'assigned' && e.staffing_completed_at ? 'STAFFED' : EVENT_STATUS[e.status] ?? 'WAITING_PLAN'

function toEvent(e: ApiEvent, requests: ApiRequest[], quotes: ApiQuotation[], tasks: ApiTask[]): EventRecord {
  const request = requests.find((r) => r.id === e.event_request_id)
  const quote = quotes.find((q) => q.id === e.quotation_id)
  const members = [...new Set([...(e.member_ids ?? []), ...tasks.filter((t) => t.event_id === e.id).flatMap((t) => t.assignee_ids)])]
  return {
    id: e.id,
    event_code: e.event_code,
    event_request_id: e.event_request_id,
    quotation_id: e.quotation_id,
    customer_id: request ? customerKey(request) : e.customer_user_id ?? '',
    name: e.name,
    event_type: e.event_type,
    location: e.location ?? '',
    start_time: e.start_time ?? e.created_at,
    end_time: e.end_time ?? e.start_time ?? e.created_at,
    guest_count: e.guest_count ?? 0,
    budget: e.budget ?? 0,
    contract_value: quote?.total_amount ?? 0,
    manager_id: request?.assigned_manager_id ?? e.event_manager_id,
    event_manager_id: e.event_manager_id,
    member_ids: members,
    status: eventStatusOf(e),
    cover: cover(e.id),
    created_at: e.created_at,
    status_reason: e.status_reason ?? undefined,
    closed_by: e.closed_by ?? undefined,
  }
}

export function toTask(t: ApiTask): EventTask {
  return {
    id: t.id,
    event_id: t.event_id,
    title: t.title,
    description: t.description ?? undefined,
    phase: (t.phase.toUpperCase() as TaskPhase) ?? 'BEFORE_EVENT',
    priority: (t.priority.toUpperCase() as Priority) ?? 'MEDIUM',
    start_date: (t as { planned_start_at?: string | null }).planned_start_at ?? t.created_at,
    due_date: t.due_date ?? t.created_at,
    assignee_ids: t.assignee_ids ?? [],
    progress: t.progress_percent,
    status: TASK_STATUS[t.status] ?? 'TODO',
    flagged: t.status === 'issue',
    evidences: [],
    comments: [],
    updated_at: t.updated_at,
    overdue: t.display_status === 'overdue',
    phase_id: (t as { phase_id?: string | null }).phase_id ?? undefined,
    phase_name: (t as { phase_name?: string | null }).phase_name ?? undefined,
    phase_order: (t as { phase_order?: number | null }).phase_order ?? undefined,
    lead_id: (t as { lead_id?: string | null }).lead_id ?? undefined,
    requires_evidence: t.requires_evidence !== false,
    comment_count: (t as { comment_count?: number }).comment_count ?? 0,
    checklist_total: (t as { checklist_total?: number }).checklist_total ?? 0,
    checklist_done: (t as { checklist_done?: number }).checklist_done ?? 0,
  }
}

function toCost(c: ApiCost): EventCost {
  return { id: c.id, event_id: c.event_id, category: c.note || 'Khác', description: c.cost_name, cost_type: c.cost_type.toUpperCase() as EventCost['cost_type'], amount: c.amount, recorded_by: c.recorded_by, created_at: c.created_at }
}

/** Gọi lời gọi phụ, bỏ qua nếu vai trò không có quyền (403) để không chặn cả trang */
async function optional<T>(call: () => Promise<T>, fallback: T): Promise<T> {
  try { return await call() } catch { return fallback }
}

// T-705: StrictMode / nhiều nơi cùng gọi tải lại trong lúc đang tải → dùng chung một lượt tải cho cùng người dùng
let inflight: { key: string; promise: Promise<AppData> } | null = null

/** Tải toàn bộ dữ liệu người dùng được phép xem, theo phạm vi quyền của backend */
export function loadWorkspace(me: ApiUser): Promise<AppData> {
  if (inflight?.key === me.id) return inflight.promise
  const promise = loadWorkspaceOnce(me).finally(() => {
    if (inflight?.promise === promise) inflight = null
  })
  inflight = { key: me.id, promise }
  return promise
}

async function loadWorkspaceOnce(me: ApiUser): Promise<AppData> {
  const role = mapRole(me.roles)
  const staff = role !== 'CUSTOMER'
  const [requests, events, directory, allUsers, catalogs] = await Promise.all([
    role === 'STAFF' ? Promise.resolve<ApiRequest[]>([]) : requestApi.list(),
    eventApi.list(),
    optional(() => userApi.directory(), [] as ApiDirectoryEntry[]),
    role === 'ADMIN' ? optional(() => userApi.list(), [] as ApiUser[]) : Promise.resolve<ApiUser[]>([]),
    optional(() => catalogApi.list(), [] as ApiCatalogItem[]),
  ])
  applyCatalogs(catalogs)
  // T-705: 2 lời gọi gom thay vì N+1 (mỗi hồ sơ 3 lời gọi, mỗi sự kiện 2 lời gọi) – tránh 429 khi F5
  const noRequests = { quotations: [] as ApiQuotation[], consultations: [] as ApiConsultation[], evaluations: [] as ApiEvaluation[] }
  const [requestRelated, eventRelated] = await Promise.all([
    role === 'STAFF' ? Promise.resolve(noRequests) : optional(() => requestApi.related(), noRequests),
    optional(() => eventApi.related(), { tasks: [] as ApiTask[], costs: [] as ApiCost[] }),
  ])
  const quotes = requestRelated.quotations
  const evaluations = staff ? requestRelated.evaluations : []
  const tasks = eventRelated.tasks
  const consultGroups = [staff ? requestRelated.consultations : []]
  const costGroups = [eventRelated.costs]

  const users = new Map<string, User>()
  for (const entry of [...directory, ...allUsers, me]) users.set(entry.id, toUser(entry))

  const customers = new Map<string, Customer>()
  for (const r of requests) {
    const key = customerKey(r)
    if (!customers.has(key)) {
      customers.set(key, { id: key, user_id: r.requester_user_id ?? r.customer_id ?? undefined, customer_type: 'INDIVIDUAL', name: r.requester_name, contact_name: r.requester_name, email: r.requester_email, phone: r.requester_phone, created_by: r.received_by ?? key, created_at: r.created_at })
    }
  }
  if (role === 'CUSTOMER' && ![...customers.values()].some((c) => c.user_id === me.id)) {
    customers.set(me.id, { id: me.id, user_id: me.id, customer_type: 'INDIVIDUAL', name: me.full_name, contact_name: me.full_name, email: me.email, phone: me.phone ?? '', created_by: me.id, created_at: me.created_at })
  }

  return {
    users: [...users.values()],
    customers: [...customers.values()],
    requests: requests.map((r) => toRequest(r, evaluations)),
    consultations: consultGroups.flat().map((c) => ({ id: c.id, event_request_id: c.event_request_id, staff_id: c.staff_id, content: c.content ?? '', contacted_at: c.contacted_at ?? undefined, channel: c.channel ?? undefined, result: c.result ?? undefined, customer_feedback: c.customer_feedback ?? undefined, next_action: c.next_action ?? undefined, next_follow_up_at: c.next_follow_up_at ?? undefined, created_at: c.created_at })),
    evaluations: evaluations.map((e) => ({ id: e.id, event_request_id: e.event_request_id, evaluated_by: e.evaluated_by, feasibility: e.feasibility.toUpperCase() as Feasibility, scope_note: e.scope_note ?? '', resource_note: e.resource_note ?? '', risk_note: e.risk_note ?? '', estimated_cost: e.estimated_cost ?? 0, conclusion: e.conclusion ?? '', created_at: e.created_at })),
    quotations: quotes.map(toQuotation),
    quotationResponses: quotes.flatMap(toResponses),
    events: events.map((e) => toEvent(e, requests, quotes, tasks)),
    tasks: tasks.map(toTask),
    // T-401 (Q-T401-3): chỉ khoản đã duyệt tính vào thực chi / lợi nhuận
    costs: costGroups.flat().filter((c) => (c.status ?? 'approved') === 'approved').map(toCost),
    payments: [],
    issues: [],
    activities: [],
    notifications: [],
  }
}

/** Mã trạng thái máy chủ → trạng thái giao diện (dùng cho lịch sử trạng thái) */
export const mapRequestStatus = (value: string): RequestStatus => REQUEST_STATUS[value] ?? 'NEW'
export const mapEventStatus = (value: string): EventStatus => EVENT_STATUS[value] ?? 'WAITING_PLAN'
export const mapQuotationStatus = (value: string): QuotationStatus | undefined => QUOTATION_STATUS[value]
export const mapTaskStatus = (value: string): TaskStatus | undefined => TASK_STATUS[value]
/** Mã hồ sơ / báo giá hiển thị (cùng quy tắc với danh sách): YC-xxxxxx, BG-xxxxxx theo id hồ sơ */
export const requestCode = (requestId: string) => shortCode('YC', requestId)
export const quotationCode = (requestId: string) => shortCode('BG', requestId)
