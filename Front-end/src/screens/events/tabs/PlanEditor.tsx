import { useState } from 'react'
import { ChevronDown, Plus, Trash2, UserPlus, Users } from 'lucide-react'
import { Button, IconButton } from '../../../components/ui/Button'
import { Card, CardHeader } from '../../../components/ui/Card'
import { Checkbox, Input, Select, Textarea } from '../../../components/ui/Form'
import type { ApiPlanSuggestion, ApiPlanView, ApiResourceType } from '../../../data/api/contracts'
import type { SavePlanPayload } from '../../../data/api/endpoints'
import { cn, uid } from '../../../utils/format'

// ---- Bản nháp trên giao diện ("Làm rõ phân công công việc" bước 5–11)
export interface ResourceDraft { type: ApiResourceType; name: string; quantity: string; unit: string }
export interface TaskDraft {
  key: string; id?: string; phaseKey: string; title: string; description: string; start: string; due: string
  priority: 'low' | 'medium' | 'high'; visible: boolean; resources: ResourceDraft[]
  hours: string; deliverable: string; note: string; predecessors: string[]; lead: string; collaborators: string[]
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
      lead: t.lead_id ?? '', collaborators: t.assignee_ids.filter((id) => id !== t.lead_id),
    })),
  }
}

export function payloadFromDraft(draft: PlanDraft): SavePlanPayload {
  const keys = new Set(draft.tasks.map((t) => t.key))
  return {
    summary: text(draft.summary),
    team: draft.team.map((m) => ({ user_id: m.userId, project_role: text(m.role) })),
    team_base: draft.teamBase,
    phases: draft.phases.map((p) => ({ key: p.key, name: p.name.trim(), planned_start_at: fromLocalInput(p.start), planned_end_at: fromLocalInput(p.end), objective: text(p.objective), note: text(p.note) })),
    tasks: draft.tasks.map((t) => ({
      id: t.id, key: t.key, phase_key: t.phaseKey || undefined, title: t.title.trim(), description: text(t.description), planned_start_at: fromLocalInput(t.start), due_date: fromLocalInput(t.due),
      priority: t.priority, is_customer_visible: t.visible,
      planned_resources: t.resources.filter((r) => r.name.trim()).map((r) => ({ type: r.type, name: r.name.trim(), quantity: Number(r.quantity) || 0, unit: r.unit.trim() })),
      estimated_hours: Number(t.hours) || undefined, deliverable: text(t.deliverable), note: text(t.note),
      // Bỏ tiền nhiệm đã bị xóa khỏi kế hoạch
      predecessor_keys: t.predecessors.filter((k) => keys.has(k) && k !== t.key),
      lead_id: t.lead || undefined, collaborator_ids: t.lead ? t.collaborators.filter((id) => id !== t.lead) : [],
    })),
  }
}

const newTask = (phaseKey: string): TaskDraft => ({
  key: uid('t'), phaseKey, title: '', description: '', start: '', due: '', priority: 'medium', visible: false, resources: [{ type: 'personnel', name: '', quantity: '1', unit: 'người' }],
  hours: '', deliverable: '', note: '', predecessors: [], lead: '', collaborators: [],
})

/** Bước 6: nối gợi ý đã chọn vào bản nháp (giai đoạn trùng tên thì dùng lại) */
export function applySuggestion(draft: PlanDraft, suggestion: ApiPlanSuggestion, pickedTasks: number[]): PlanDraft {
  const phases = [...draft.phases]
  const phaseKeys = suggestion.phases.map((p) => {
    const same = phases.find((x) => x.name.trim().toLowerCase() === p.name.trim().toLowerCase())
    if (same) return same.key
    const key = uid('p')
    phases.push({ key, name: p.name, start: toLocalInput(p.planned_start_at), end: toLocalInput(p.planned_end_at), objective: p.objective ?? '', note: '' })
    return key
  })
  const tasks = suggestion.tasks.filter((_, i) => pickedTasks.includes(i)).map((t) => ({
    ...newTask(phaseKeys[t.phase_index] ?? ''), title: t.title, description: t.description ?? '', start: toLocalInput(t.planned_start_at), due: toLocalInput(t.due_date),
    priority: t.priority, deliverable: t.deliverable ?? '',
    // Hạng mục khách đã mua ⇒ mặc định khách theo dõi được (UC-17); bỏ chọn ở chi tiết công việc nếu cần giữ nội bộ
    visible: t.source !== 'template',
    resources: t.planned_resources.map((r) => ({ type: r.type, name: r.name, quantity: String(r.quantity), unit: r.unit })),
  }))
  return { ...draft, phases, tasks: [...draft.tasks, ...tasks] }
}

/** Biểu mẫu lập kế hoạch: Team dự án → giai đoạn → công việc (thời gian, phụ thuộc, phân công, nguồn lực) */
export function PlanEditor({ draft, onChange, staff, memberName, managerId }: { draft: PlanDraft; onChange: (next: PlanDraft) => void; staff: StaffOption[]; memberName: (id: string) => string; managerId: string }) {
  const setPhase = (key: string, patch: Partial<PhaseDraft>) => onChange({ ...draft, phases: draft.phases.map((p) => (p.key === key ? { ...p, ...patch } : p)) })
  const setTask = (key: string, patch: Partial<TaskDraft>) => onChange({ ...draft, tasks: draft.tasks.map((t) => (t.key === key ? { ...t, ...patch } : t)) })
  const removePhase = (key: string) => onChange({ ...draft, phases: draft.phases.filter((p) => p.key !== key), tasks: draft.tasks.map((t) => (t.phaseKey === key ? { ...t, phaseKey: '' } : t)) })
  const removeTask = (key: string) => onChange({ ...draft, tasks: draft.tasks.filter((t) => t.key !== key).map((t) => ({ ...t, predecessors: t.predecessors.filter((k) => k !== key) })) })
  // Bỏ thành viên khỏi team thì gỡ luôn khỏi các công việc đang giao
  const removeMember = (userId: string) => onChange({
    ...draft,
    team: draft.team.filter((m) => m.userId !== userId),
    tasks: draft.tasks.map((t) => ({ ...t, lead: t.lead === userId ? '' : t.lead, collaborators: t.collaborators.filter((id) => id !== userId) })),
  })
  const phaseOptions = draft.phases.map((p, i) => ({ value: p.key, label: p.name || `Giai đoạn ${i + 1}` }))
  const groups = [...draft.phases.map((p) => ({ key: p.key, phase: p as PhaseDraft | undefined })), { key: '', phase: undefined }]
  const nameOf = (id: string) => staff.find((s) => s.id === id)?.name ?? memberName(id)
  // Quản lý sự kiện có sẵn trong team nhưng không nhận việc (UC-10: chỉ giao cho Nhân viên thực hiện)
  const isManager = (id: string) => id === managerId && !staff.some((s) => s.id === id)
  const team = draft.team.filter((m) => !isManager(m.userId)).map((m) => ({ ...m, name: nameOf(m.userId) }))

  return (
    <div className="space-y-5">
      <TeamEditor draft={draft} onChange={onChange} staff={staff} nameOf={nameOf} isManager={isManager} onRemove={removeMember} />
      <Textarea rows={2} value={draft.summary} onChange={(e) => onChange({ ...draft, summary: e.target.value })} placeholder="Tóm tắt kế hoạch, mục tiêu chung (không bắt buộc)" aria-label="Tóm tắt kế hoạch" />
      {groups.map(({ key, phase }, index) => {
        const tasks = draft.tasks.filter((t) => t.phaseKey === key)
        if (!phase && !tasks.length) return null
        return (
          <Card key={key || 'none'} className="overflow-hidden">
            <div className="space-y-3 border-b border-slate-100 bg-slate-50/70 p-4">
              {phase ? (
                <>
                  <div className="flex items-center gap-2">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">{index + 1}</span>
                    <Input value={phase.name} onChange={(e) => setPhase(key, { name: e.target.value })} placeholder="Tên giai đoạn *" aria-label="Tên giai đoạn" className="font-medium" />
                    <IconButton label="Xóa giai đoạn" onClick={() => removePhase(key)} className="hover:text-red-600"><Trash2 className="size-4" /></IconButton>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs text-slate-500">Bắt đầu dự kiến *<Input type="datetime-local" value={phase.start} onChange={(e) => setPhase(key, { start: e.target.value })} /></label>
                    <label className="text-xs text-slate-500">Kết thúc dự kiến *<Input type="datetime-local" value={phase.end} onChange={(e) => setPhase(key, { end: e.target.value })} /></label>
                    <Textarea rows={2} value={phase.objective} onChange={(e) => setPhase(key, { objective: e.target.value })} placeholder="Mục tiêu chính" aria-label="Mục tiêu giai đoạn" />
                    <Textarea rows={2} value={phase.note} onChange={(e) => setPhase(key, { note: e.target.value })} placeholder="Ghi chú" aria-label="Ghi chú giai đoạn" />
                  </div>
                </>
              ) : <p className="text-sm font-medium text-amber-700">Công việc chưa gắn giai đoạn – chọn giai đoạn trước khi gửi kế hoạch</p>}
            </div>
            <div className="divide-y divide-slate-100">
              {tasks.map((task) => (
                <TaskEditor key={task.key} task={task} phases={phaseOptions} team={team}
                  others={draft.tasks.filter((t) => t.key !== task.key).map((t) => ({ key: t.key, title: t.title || '(chưa đặt tên)' }))}
                  onChange={(patch) => setTask(task.key, patch)} onRemove={() => removeTask(task.key)} />
              ))}
            </div>
            {phase && <div className="p-3"><Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => onChange({ ...draft, tasks: [...draft.tasks, newTask(key)] })}>Thêm công việc</Button></div>}
          </Card>
        )
      })}
      <Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => onChange({ ...draft, phases: [...draft.phases, { key: uid('p'), name: '', start: '', end: '', objective: '', note: '' }] })}>Thêm giai đoạn</Button>
    </div>
  )
}

/** Bước 5: thiết lập Team dự án – thêm nhân viên công ty, xác định vai trò / bộ phận tham gia */
function TeamEditor({ draft, onChange, staff, nameOf, isManager, onRemove }: { draft: PlanDraft; onChange: (next: PlanDraft) => void; staff: StaffOption[]; nameOf: (id: string) => string; isManager: (id: string) => boolean; onRemove: (userId: string) => void }) {
  const [pick, setPick] = useState('')
  const available = staff.filter((s) => !draft.team.some((m) => m.userId === s.id))
  // Giao nhanh: dồn mọi công việc chưa có người phụ trách cho một thành viên, rồi chỉnh lại từng việc nếu cần
  const unassigned = draft.tasks.filter((t) => !t.lead).length
  const assignRest = (userId: string) => onChange({ ...draft, tasks: draft.tasks.map((t) => (t.lead ? t : { ...t, lead: userId, collaborators: t.collaborators.filter((id) => id !== userId) })) })
  const workload = (userId: string) => draft.tasks.filter((t) => t.lead === userId || t.collaborators.includes(userId)).length
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><Users className="size-4 text-brand-600" />Team dự án</span>} description={`${draft.team.length} thành viên · người được giao công việc phải thuộc team`} />
      <datalist id="project-roles">{PROJECT_ROLES.map((r) => <option key={r} value={r} />)}</datalist>
      <div className="space-y-2 p-4">
        {draft.team.map((m) => isManager(m.userId) ? (
          <p key={m.userId} className="text-sm"><span className="font-medium text-slate-900">{nameOf(m.userId)}</span> <span className="text-slate-500">· Quản lý sự kiện – theo dõi và xác nhận kết quả</span></p>
        ) : (
          <div key={m.userId} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 max-sm:[&>:nth-child(2)]:order-last max-sm:[&>:nth-child(2)]:col-span-full sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto_auto]">
            <span className="truncate text-sm font-medium text-slate-900">{nameOf(m.userId)}</span>
            <Input list="project-roles" value={m.role} onChange={(e) => onChange({ ...draft, team: draft.team.map((x) => (x.userId === m.userId ? { ...x, role: e.target.value } : x)) })} placeholder="Vai trò / bộ phận" aria-label="Vai trò trong dự án" />
            <span className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
              {workload(m.userId)} việc
              {unassigned > 0 && <Button size="sm" variant="secondary" onClick={() => assignRest(m.userId)}>Giao {unassigned} việc còn trống</Button>}
            </span>
            <IconButton label="Bỏ khỏi team" size="sm" onClick={() => onRemove(m.userId)} className="hover:text-red-600"><Trash2 className="size-4" /></IconButton>
          </div>
        ))}
        {!draft.team.some((m) => !isManager(m.userId)) && <p className="text-sm text-amber-700">Chưa có nhân viên thực hiện – thêm vào team để phân công công việc.</p>}
        <div className="flex gap-2 pt-1">
          <div className="flex-1"><Select value={pick} onChange={(e) => setPick(e.target.value)} placeholder={available.length ? '— Chọn nhân viên —' : 'Đã thêm hết nhân viên thực hiện'} options={available.map((s) => ({ value: s.id, label: s.title ? `${s.name} · ${s.title}` : s.name }))} aria-label="Nhân viên" /></div>
          <Button variant="secondary" icon={<UserPlus className="size-4" />} disabled={!pick} onClick={() => { onChange({ ...draft, team: [...draft.team, { userId: pick, role: '' }] }); setPick('') }}>Thêm vào team</Button>
        </div>
      </div>
    </Card>
  )
}

/** Chọn nhiều bằng nút bật/tắt (người phối hợp, công việc tiền nhiệm) */
function ChipPicker({ options, value, onChange, empty }: { options: { value: string; label: string }[]; value: string[]; onChange: (next: string[]) => void; empty: string }) {
  if (!options.length) return <p className="text-xs text-slate-500">{empty}</p>
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.value)
        return (
          <button key={o.value} type="button" onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
            className={cn('max-w-full truncate rounded-full px-2.5 py-1 text-xs ring-1 ring-inset', on ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-50')}>
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

function TaskEditor({ task, phases, team, others, onChange, onRemove }: {
  task: TaskDraft; phases: { value: string; label: string }[]; team: (TeamDraft & { name: string })[]; others: { key: string; title: string }[]
  onChange: (patch: Partial<TaskDraft>) => void; onRemove: () => void
}) {
  const setResource = (index: number, patch: Partial<ResourceDraft>) => onChange({ resources: task.resources.map((r, i) => (i === index ? { ...r, ...patch } : r)) })
  const label = (m: TeamDraft & { name: string }) => (m.role ? `${m.name} · ${m.role}` : m.name)
  // Thu gọn: mỗi công việc một dòng (tên, người phụ trách, thời hạn) – kế hoạch nhiều việc vẫn nhìn hết được; việc mới tạo mở sẵn để nhập
  const [open, setOpen] = useState(!task.title)
  const missing = [!task.phaseKey && 'giai đoạn', !task.start && 'ngày bắt đầu', !task.resources.some((r) => r.name.trim()) && 'nguồn lực'].filter(Boolean).join(', ')
  return (
    <div className="space-y-3 p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_13rem_auto_auto]">
        <Input value={task.title} onChange={(e) => onChange({ title: e.target.value })} placeholder="Tên công việc *" aria-label="Tên công việc" className="font-medium" />
        <div className="max-lg:order-last max-lg:col-span-full">
          <Select value={task.lead} aria-label="Người chịu trách nhiệm chính" onChange={(e) => onChange({ lead: e.target.value, collaborators: task.collaborators.filter((id) => id !== e.target.value) })}
            placeholder={team.length ? '— Người phụ trách * —' : 'Thêm thành viên vào Team dự án trước'} options={team.map((m) => ({ value: m.userId, label: label(m) }))} />
        </div>
        <div className="max-lg:order-last max-lg:col-span-full">
          <Input type="datetime-local" value={task.due} onChange={(e) => onChange({ due: e.target.value })} aria-label="Thời hạn hoàn thành" title="Thời hạn hoàn thành" />
        </div>
        <IconButton label={open ? 'Thu gọn công việc' : 'Xem chi tiết công việc'} aria-expanded={open} onClick={() => setOpen(!open)}><ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} /></IconButton>
        <IconButton label="Xóa công việc" onClick={onRemove} className="hover:text-red-600"><Trash2 className="size-4" /></IconButton>
      </div>
      {!open && missing && <p className="text-xs text-amber-700">Còn thiếu: {missing}</p>}
      {open && <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-slate-500">Giai đoạn *<Select value={task.phaseKey} onChange={(e) => onChange({ phaseKey: e.target.value })} placeholder="— Chọn —" options={phases} /></label>
        <label className="text-xs text-slate-500">Ưu tiên *<Select value={task.priority} onChange={(e) => onChange({ priority: e.target.value as TaskDraft['priority'] })} options={PRIORITIES} /></label>
        <label className="text-xs text-slate-500">Bắt đầu dự kiến *<Input type="datetime-local" value={task.start} onChange={(e) => onChange({ start: e.target.value })} /></label>
        <label className="text-xs text-slate-500">Thời lượng ước tính (giờ)<Input inputMode="numeric" value={task.hours} onChange={(e) => onChange({ hours: e.target.value.replace(/\D/g, '').slice(0, 5) })} placeholder="VD: 16" /></label>
      </div>
      <Textarea rows={2} value={task.description} onChange={(e) => onChange({ description: e.target.value })} placeholder="Mô tả công việc, yêu cầu" aria-label="Mô tả công việc" />

      <div className="rounded-lg bg-brand-50/40 p-3">
        <div className="text-xs font-semibold text-slate-600">Người phối hợp
          <div className="mt-1.5">
            <ChipPicker options={team.filter((m) => m.userId !== task.lead).map((m) => ({ value: m.userId, label: label(m) }))} value={task.collaborators}
              onChange={(collaborators) => onChange({ collaborators })} empty={task.lead ? 'Team chưa có thêm thành viên' : 'Chọn người phụ trách chính trước'} />
          </div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="text-xs text-slate-500">Công việc tiền nhiệm (phải xong trước khi bắt đầu việc này)
          <div className="mt-1.5"><ChipPicker options={others.map((o) => ({ value: o.key, label: o.title }))} value={task.predecessors} onChange={(predecessors) => onChange({ predecessors })} empty="Chưa có công việc khác" /></div>
        </div>
        <label className="text-xs text-slate-500">Kết quả cần bàn giao<Input value={task.deliverable} onChange={(e) => onChange({ deliverable: e.target.value })} placeholder="VD: Biên bản nghiệm thu âm thanh, file thiết kế đã duyệt" /></label>
      </div>

      <div className="rounded-lg bg-slate-50 p-3">
        <p className="mb-2 text-xs font-semibold text-slate-600">Nguồn lực cần thiết *</p>
        <div className="space-y-2">
          {task.resources.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[140px_1fr_90px_100px_auto]">
              <Select value={r.type} onChange={(e) => setResource(i, { type: e.target.value as ApiResourceType })} options={RESOURCE_TYPES} aria-label="Loại nguồn lực" className="col-span-2 sm:col-span-1" />
              <Input value={r.name} onChange={(e) => setResource(i, { name: e.target.value })} placeholder="Tên (vd. Kỹ thuật âm thanh)" aria-label="Tên nguồn lực" className="col-span-2 sm:col-span-1" />
              <Input inputMode="numeric" value={r.quantity} onChange={(e) => setResource(i, { quantity: e.target.value.replace(/\D/g, '') })} placeholder="SL" aria-label="Số lượng" />
              <Input value={r.unit} onChange={(e) => setResource(i, { unit: e.target.value })} placeholder="Đơn vị" aria-label="Đơn vị" />
              <IconButton label="Xóa nguồn lực" size="sm" onClick={() => onChange({ resources: task.resources.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></IconButton>
            </div>
          ))}
        </div>
        <Button size="sm" variant="ghost" className="mt-2" icon={<Plus className="size-4" />} onClick={() => onChange({ resources: [...task.resources, { type: 'equipment', name: '', quantity: '1', unit: 'bộ' }] })}>Thêm nguồn lực</Button>
      </div>
      <Textarea rows={1} value={task.note} onChange={(e) => onChange({ note: e.target.value })} placeholder="Ghi chú" aria-label="Ghi chú công việc" />
      <Checkbox label="Khách hàng được xem tiến độ công việc này" checked={task.visible} onChange={(visible) => onChange({ visible })} />
      </>}
    </div>
  )
}
