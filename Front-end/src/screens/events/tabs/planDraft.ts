import type { ApiPlannedResource, ApiPlanSuggestion, ApiPlanView, ApiQuotationItem, ApiResourceType } from '../../../data/api/contracts'
import type { SavePlanPayload } from '../../../data/api/endpoints'
import { uid } from '../../../utils/format'

// ---- Bản nháp trên giao diện ("Làm rõ phân công công việc" bước 5–11)
export interface ResourceDraft { type: ApiResourceType; name: string; quantity: string; unit: string }
export interface TaskDraft {
  key: string; id?: string; phaseKey: string; title: string; description: string; start: string; due: string
  priority: 'low' | 'medium' | 'high'; visible: boolean; resources: ResourceDraft[]
  hours: string; deliverable: string; note: string; predecessors: string[]; lead: string; collaborators: string[]
  /** EV-S12: việc AI vừa đề xuất, chưa lưu – chỉ để hiện nhãn, không gửi lên máy chủ */
  ai?: boolean
  /** Hạng mục báo giá mà công việc thực hiện; rỗng = việc nội bộ */
  itemId: string
  /** Cần tệp minh chứng khi hoàn thành */
  evidence: boolean
}
export interface PhaseDraft { key: string; name: string; start: string; end: string; objective: string; note: string }
export interface TeamDraft { userId: string; role: string }
/** teamBase: thành viên lúc tải kế hoạch – máy chủ chỉ gỡ người trong danh sách này, không đụng người được thêm sau đó */
export interface PlanDraft { summary: string; teamBase: string[]; team: TeamDraft[]; phases: PhaseDraft[]; tasks: TaskDraft[] }
/** Nhân viên có thể đưa vào Team dự án */
export interface StaffOption { id: string; name: string; title?: string }

export const RESOURCE_TYPES: { value: ApiResourceType; label: string }[] = [
  { value: 'personnel', label: 'Nhân sự' }, { value: 'equipment', label: 'Thiết bị' }, { value: 'vendor', label: 'Nhà cung cấp' },
  { value: 'venue', label: 'Địa điểm' }, { value: 'other', label: 'Khác' },
]
export const PRIORITIES = [{ value: 'high', label: 'Cao' }, { value: 'medium', label: 'Trung bình' }, { value: 'low', label: 'Thấp' }]
export const PROJECT_ROLES = ['Điều phối chung', 'Kỹ thuật âm thanh – ánh sáng', 'Hậu cần', 'Lễ tân – đón tiếp', 'Truyền thông', 'Thiết kế – in ấn', 'Mua sắm – nhà cung cấp', 'Tài chính – kế toán']

/** ISO → giá trị ô datetime-local (giờ máy người dùng) */
export const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : undefined)
const text = (value: string) => value.trim() || undefined

export function draftFromView(view: ApiPlanView): PlanDraft {
  return {
    summary: view.plan?.summary ?? '',
    teamBase: (view.team ?? []).map((m) => m.user_id),
    team: (view.team ?? []).map((m) => ({ userId: m.user_id, role: m.project_role ?? '' })),
    phases: view.phases.map((p) => ({ key: p.id, name: p.name, start: toLocalInput(p.planned_start_at), end: toLocalInput(p.planned_end_at), objective: p.objective ?? '', note: p.note ?? '' })),
    tasks: view.tasks.map((t) => ({
      key: t.id, id: t.id, phaseKey: t.phase_id ?? '', title: t.title, description: t.description ?? '', start: toLocalInput(t.planned_start_at), due: toLocalInput(t.due_date),
      priority: (t.priority as TaskDraft['priority']) ?? 'medium', visible: t.is_customer_visible,
      resources: (t.planned_resources ?? []).map((r) => ({ type: r.type, name: r.name, quantity: String(r.quantity), unit: r.unit })),
      hours: t.estimated_hours ? String(t.estimated_hours) : '', deliverable: t.deliverable ?? '', note: t.plan_note ?? '',
      predecessors: t.predecessor_ids ?? [],
      lead: t.lead_id ?? '', collaborators: t.assignee_ids.filter((id) => id !== t.lead_id), itemId: t.quotation_item_id ?? '', evidence: t.requires_evidence !== false,
    })),
  }
}

/** Thời gian của giai đoạn bao trọn các công việc bên trong; chưa có công việc thì giữ thời gian đã nhập */
export function phaseSpan(draft: PlanDraft, phase: PhaseDraft) {
  const tasks = draft.tasks.filter((t) => t.phaseKey === phase.key)
  const starts = tasks.map((t) => t.start).filter(Boolean).sort()
  const ends = tasks.map((t) => t.due).filter(Boolean).sort()
  return { start: starts[0] ?? phase.start, end: ends.at(-1) ?? phase.end }
}

/** Thông tin còn thiếu của một công việc – cùng điều kiện máy chủ kiểm khi gửi kế hoạch */
export const taskGaps = (task: TaskDraft) => [
  !task.phaseKey && 'giai đoạn', !task.start && 'ngày bắt đầu', !task.due && 'ngày kết thúc', !task.lead && 'người phụ trách',
  !task.resources.some((r) => r.name.trim()) && 'nguồn lực', !!task.start && !!task.due && task.due < task.start && 'kết thúc đang trước bắt đầu',
].filter((gap): gap is string => !!gap)

export function payloadFromDraft(draft: PlanDraft): SavePlanPayload {
  const keys = new Set(draft.tasks.map((t) => t.key))
  return {
    summary: text(draft.summary),
    team: draft.team.map((m) => ({ user_id: m.userId, project_role: text(m.role) })),
    team_base: draft.teamBase,
    phases: draft.phases.map((p) => { const span = phaseSpan(draft, p); return { key: p.key, name: p.name.trim(), planned_start_at: fromLocalInput(span.start), planned_end_at: fromLocalInput(span.end), objective: text(p.objective), note: text(p.note) } }),
    tasks: draft.tasks.map((t) => ({
      id: t.id, key: t.key, phase_key: t.phaseKey || undefined, title: t.title.trim(), description: text(t.description), planned_start_at: fromLocalInput(t.start), due_date: fromLocalInput(t.due),
      priority: t.priority, is_customer_visible: t.visible,
      planned_resources: t.resources.filter((r) => r.name.trim()).map((r) => ({ type: r.type, name: r.name.trim(), quantity: Number(r.quantity) || 0, unit: r.unit.trim() })),
      estimated_hours: Number(t.hours) || undefined, deliverable: text(t.deliverable), note: text(t.note),
      // Bỏ tiền nhiệm đã bị xóa khỏi kế hoạch
      predecessor_keys: t.predecessors.filter((k) => keys.has(k) && k !== t.key),
      lead_id: t.lead || undefined, collaborator_ids: t.lead ? t.collaborators.filter((id) => id !== t.lead) : [],
      quotation_item_id: t.itemId || undefined, requires_evidence: t.evidence,
    })),
  }
}

export const newTask = (phaseKey: string): TaskDraft => ({
  key: uid('t'), phaseKey, title: '', description: '', start: '', due: '', priority: 'medium', visible: false, resources: [{ type: 'personnel', name: '', quantity: '1', unit: 'người' }],
  hours: '', deliverable: '', note: '', predecessors: [], lead: '', collaborators: [], itemId: '', evidence: true,
})

/** "2 bộ × 3 ngày · Loa full 4 chiếc, Kỹ thuật 2 người" – khối lượng đã báo giá của một hạng mục */
export function itemSummary(item: ApiQuotationItem) {
  const details = (item.details ?? []).map((d) => [d.name, d.quantity, d.unit].filter(Boolean).join(' '))
  return [`${item.quantity} ${item.unit ?? 'gói'}${(item.days ?? 1) > 1 ? ` × ${item.days} ngày` : ''}`, ...(details.length ? [details.join(', ')] : [])].join(' · ')
}
/** Một hạng mục có thể chia nhiều công việc: nêu tên hạng mục khi khác tên công việc */
export const taskItemSummary = (title: string, item: ApiQuotationItem) => (title.trim() === item.item_name.trim() ? itemSummary(item) : `${item.item_name} · ${itemSummary(item)}`)
/** Cộng nguồn lực của cả kế hoạch. Một hạng mục chia nhiều việc (đặt thuê, lắp đặt, trực) dùng chung một bộ thiết bị / nhân sự ⇒ chỉ tính một lần */
export function totalResources(tasks: ApiPlanView['tasks']) {
  const perItem = new Map<string, ApiPlannedResource>()
  for (const t of tasks) for (const r of t.planned_resources ?? []) {
    const key = [r.name === 'Nhân sự phụ trách' ? '' : t.quotation_item_id ?? t.id, r.type, r.name, r.unit].join('|')
    const seen = perItem.get(key)
    if (!seen || seen.quantity < r.quantity) perItem.set(key, r)
  }
  const total = new Map<string, ApiPlannedResource>()
  for (const r of perItem.values()) {
    const key = [r.type, r.name, r.unit].join('|')
    total.set(key, { ...r, quantity: (total.get(key)?.quantity ?? 0) + r.quantity })
  }
  return [...total.values()]
}
/** Hạng mục báo giá chưa có công việc nào thực hiện */
export const uncoveredItems = (items: ApiQuotationItem[], itemIds: (string | null | undefined)[]) => items.filter((item) => !itemIds.includes(item.id))

/** Đưa hạng mục báo giá vào bản nháp: mục = giai đoạn (trùng tên thì dùng lại), mỗi hạng mục = các công việc để cung cấp nó. `onlyItems`: chỉ thêm các hạng mục này */
/** EV-S12: chỉ lấy việc AI đề xuất mà bản nháp chưa có (so theo tên) */
export function aiAdditions(draft: PlanDraft, suggestion: ApiPlanSuggestion): ApiPlanSuggestion {
  const norm = (title: string) => title.trim().replace(/\s+/g, ' ').toLowerCase()
  const have = new Set(draft.tasks.map((t) => norm(t.title)))
  return { ...suggestion, tasks: suggestion.tasks.filter((t) => t.source === 'ai' && !have.has(norm(t.title))) }
}

export function applySuggestion(draft: PlanDraft, suggestion: ApiPlanSuggestion, onlyItems?: string[]): PlanDraft {
  const picked = suggestion.tasks.filter((t) => !onlyItems || (t.quotation_item_id && onlyItems.includes(t.quotation_item_id)))
  const phases = [...draft.phases]
  const phaseKeys = suggestion.phases.map((p, index) => {
    if (!picked.some((t) => t.phase_index === index)) return ''
    const same = phases.find((x) => x.name.trim().toLowerCase() === p.name.trim().toLowerCase())
    if (same) return same.key
    const key = uid('p')
    phases.push({ key, name: p.name, start: toLocalInput(p.planned_start_at), end: toLocalInput(p.planned_end_at), objective: p.objective ?? '', note: '' })
    return key
  })
  const tasks = picked.map((t) => ({
    ...newTask(phaseKeys[t.phase_index] ?? ''), title: t.title, description: t.description ?? '', start: toLocalInput(t.planned_start_at), due: toLocalInput(t.due_date),
    priority: t.priority, deliverable: t.deliverable ?? '',
    // Hạng mục khách đã mua ⇒ mặc định khách theo dõi được (UC-16); bỏ chọn ở chi tiết công việc nếu cần giữ nội bộ
    // Việc AI đề xuất giữ nội bộ cho đến khi QLSK chủ động cho khách theo dõi (EV-S9)
    visible: t.source === 'ai' ? false : t.source === 'package' ? !!t.quotation_item_id : t.source !== 'template',
    hours: t.estimated_hours ? String(t.estimated_hours) : '',
    // Việc không có kết quả bàn giao (trực, đón khách…) thì không cần tệp minh chứng
    evidence: !!t.deliverable,
    itemId: t.quotation_item_id ?? '',
    ai: t.source === 'ai',
    resources: t.planned_resources.map((r) => ({ type: r.type, name: r.name, quantity: String(r.quantity), unit: r.unit })),
  }))
  return { ...draft, phases, tasks: [...draft.tasks, ...tasks] }
}
