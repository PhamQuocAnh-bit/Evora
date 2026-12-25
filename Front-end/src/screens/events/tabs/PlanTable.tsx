// Bảng kế hoạch đánh số như mục lục: 1. Địa điểm → 1.1 Thuê hội trường | Bắt đầu | Kết thúc | Ưu tiên | Người phụ trách.
// Mỗi công việc một dòng, sửa ngay trong bảng; thông tin ít dùng (phối hợp, nguồn lực, tiền nhiệm…) nằm ở khung chi tiết bên phải.
import { useState, type ReactNode } from 'react'
import { AlertTriangle, ChevronDown, Paperclip, Plus, SlidersHorizontal, Trash2 } from 'lucide-react'
import { Badge } from '../../../components/ui/Badge'
import { Button, IconButton } from '../../../components/ui/Button'
import { Card } from '../../../components/ui/Card'
import { Checkbox, Input, Segmented, Select, Textarea } from '../../../components/ui/Form'
import { Drawer } from '../../../components/ui/Overlay'
import type { ApiPlanView, ApiQuotationItem, ApiResourceType } from '../../../data/api/contracts'
import { describeBusy, probeKey, useScheduleConflicts, type ScheduleConflicts, type ScheduleProbe } from '../../../data/api/schedule'
import { cn, dateTime, uid } from '../../../utils/format'
import { newTask, phaseSpan, PRIORITIES, RESOURCE_TYPES, taskGaps, taskItemSummary, type PhaseDraft, type PlanDraft, type ResourceDraft, type TaskDraft, type TeamDraft } from './planDraft'

type Member = TeamDraft & { name: string }
type Filter = 'all' | 'unassigned' | 'missing'

/** Cột của bảng (từ màn 1280px); màn nhỏ hơn mỗi công việc là một khối có nhãn từng ô */
const COLS = 'xl:grid-cols-[minmax(0,1fr)_10.5rem_10.5rem_7rem_9.5rem_4rem] min-[1400px]:grid-cols-[minmax(0,1fr)_11.5rem_11.5rem_7rem_11rem_4.5rem]'
/** Ô nhập trong bảng: chỉ hiện khung khi rê chuột / đang nhập để bảng đỡ rối */
const CELL = 'h-9 w-full min-w-0 rounded-md border-0 bg-white px-2 text-sm text-slate-900 ring-1 ring-inset ring-slate-300 transition hover:ring-slate-300 focus:ring-2 focus:ring-brand-500 focus:outline-none xl:bg-transparent xl:ring-transparent xl:focus:bg-white'
const EMPTY = '!bg-amber-50 !text-amber-800 !ring-amber-300'
const PRIORITY_TEXT: Record<string, string> = { high: '!text-red-700', medium: '!text-amber-700', low: '!text-slate-500' }
const PRIORITY_TONE = { high: 'red', medium: 'amber', low: 'gray' } as const

function HeadRow() {
  return (
    <div className={cn('hidden gap-2 rounded-t-xl border-b border-slate-200 bg-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-600 xl:sticky xl:top-16 xl:z-10 xl:grid', COLS)}>
      <span>Hạng mục / công việc</span><span className="px-2">Bắt đầu</span><span className="px-2">Kết thúc</span><span className="px-2">Ưu tiên</span><span className="px-2">Người phụ trách</span><span />
    </div>
  )
}

/** Ô có nhãn trên màn nhỏ; trên bảng nhãn đã nằm ở tiêu đề cột */
function Cell({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <div className={cn('min-w-0', className)}><span className="mb-0.5 block text-xs text-slate-500 xl:hidden">{label}</span>{children}</div>
}

export function PlanTable({ eventId, draft, onChange, items, team }: {
  eventId?: string; draft: PlanDraft; onChange: (next: PlanDraft) => void; items: ApiQuotationItem[]; team: Member[]
}) {
  const [collapsed, setCollapsed] = useState<string[]>([])
  const [filter, setFilter] = useState<Filter>('all')
  const [openTask, setOpenTask] = useState<string | null>(null)

  const setPhase = (key: string, patch: Partial<PhaseDraft>) => onChange({ ...draft, phases: draft.phases.map((p) => (p.key === key ? { ...p, ...patch } : p)) })
  const setTask = (key: string, patch: Partial<TaskDraft>) => onChange({ ...draft, tasks: draft.tasks.map((t) => (t.key === key ? { ...t, ...patch } : t)) })
  const removePhase = (key: string) => onChange({ ...draft, phases: draft.phases.filter((p) => p.key !== key), tasks: draft.tasks.map((t) => (t.phaseKey === key ? { ...t, phaseKey: '' } : t)) })
  const removeTask = (key: string) => onChange({ ...draft, tasks: draft.tasks.filter((t) => t.key !== key).map((t) => ({ ...t, predecessors: t.predecessors.filter((k) => k !== key) })) })
  const assignPhase = (key: string, lead: string) => onChange({ ...draft, tasks: draft.tasks.map((t) => (t.phaseKey === key ? withLead(t, lead) : t)) })
  const addTask = (phaseKey: string) => { const task = newTask(phaseKey); onChange({ ...draft, tasks: [...draft.tasks, task] }); setFilter('all'); setOpenTask(task.key) }
  const addPhase = () => onChange({ ...draft, phases: [...draft.phases, { key: uid('p'), name: '', start: '', end: '', objective: '', note: '' }] })

  // Số thứ tự cố định theo cả kế hoạch, không đổi khi lọc
  const numbers = new Map<string, string>()
  const groups = [...draft.phases.map((phase, i) => ({ key: phase.key, phase: phase as PhaseDraft | undefined, no: String(i + 1) })), { key: '', phase: undefined, no: '–' }]
    .map((group) => ({ ...group, tasks: draft.tasks.filter((t) => (draft.phases.some((p) => p.key === t.phaseKey) ? t.phaseKey : '') === group.key) }))
  for (const group of groups) group.tasks.forEach((task, i) => numbers.set(task.key, `${group.no}.${i + 1}`))
  const passes: Record<Filter, (t: TaskDraft) => boolean> = { all: () => true, unassigned: (t) => !t.lead, missing: (t) => taskGaps(t).length > 0 }
  const count = (key: Filter) => draft.tasks.filter(passes[key]).length
  const editing = draft.tasks.find((t) => t.key === openTask)
  const allCollapsed = draft.phases.length > 0 && draft.phases.every((p) => collapsed.includes(p.key))
  // EV-S11: người được giao đang có việc ở sự kiện khác trùng khoảng thời gian – chỉ cảnh báo
  const { conflicts, failed } = useScheduleConflicts(eventId, schedulePlan(draft.tasks))
  const clashOf = (task: TaskDraft) => taskPeople(task).map((user) => conflicts.get(probeKey(task.key, user))).filter((c): c is ScheduleConflicts => !!c)
  const clashing = draft.tasks.filter((t) => clashOf(t).length > 0).length

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented value={filter} onChange={setFilter} options={[
          { value: 'all', label: 'Tất cả', count: count('all') }, { value: 'unassigned', label: 'Chưa giao', count: count('unassigned') }, { value: 'missing', label: 'Còn thiếu thông tin', count: count('missing') },
        ]} />
        <Button size="sm" variant="ghost" onClick={() => setCollapsed(allCollapsed ? [] : draft.phases.map((p) => p.key))}>{allCollapsed ? 'Mở tất cả' : 'Thu gọn tất cả'}</Button>
      </div>
      {clashing > 0 && <p role="status" className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{clashing} công việc có người đang được giao việc ở sự kiện khác cùng thời gian. Vẫn lưu được; xem từng dòng để quyết định.</p>}
      {failed && <p role="status" className="text-sm text-slate-600">Chưa kiểm được trùng lịch nhân sự (máy chủ không trả lời). Kế hoạch vẫn lưu được.</p>}
      <Card>
        <HeadRow />
        {groups.map(({ key, phase, no, tasks }) => {
          const shown = tasks.filter(passes[filter])
          if ((!phase && !tasks.length) || (filter !== 'all' && !shown.length)) return null
          const open = !collapsed.includes(key)
          const span = phase ? phaseSpan(draft, phase) : undefined
          return (
            <section key={key || 'none'} className="border-b border-slate-200 last:border-b-0">
              <div className={cn('grid grid-cols-2 items-center gap-2 bg-slate-50 px-4 py-2', COLS)}>
                <div className="col-span-2 flex min-w-0 items-center gap-1 xl:col-span-1">
                  <IconButton size="sm" label={open ? 'Thu gọn giai đoạn' : 'Mở giai đoạn'} aria-expanded={open} onClick={() => setCollapsed((list) => (open ? [...list, key] : list.filter((k) => k !== key)))} className="-ml-2"><ChevronDown className={cn('size-4 transition-transform', !open && '-rotate-90')} /></IconButton>
                  {phase ? <>
                    <span className="shrink-0 font-semibold text-slate-900 tabular-nums">{no}.</span>
                    <input value={phase.name} onChange={(e) => setPhase(key, { name: e.target.value })} placeholder="Tên giai đoạn *" aria-label={`Tên giai đoạn ${no}`} className={cn(CELL, 'px-1.5 font-semibold', !phase.name.trim() && EMPTY)} />
                    <span className="shrink-0 text-xs whitespace-nowrap text-slate-500">{tasks.length} việc</span>
                    <IconButton size="sm" label={`Xóa giai đoạn ${phase.name}`} onClick={() => removePhase(key)} className="hover:text-red-600 xl:hidden"><Trash2 className="size-4" /></IconButton>
                  </> : <span className="text-sm font-semibold text-amber-700">Chưa gắn giai đoạn – mở chi tiết để chọn</span>}
                </div>
                <span className="text-xs text-slate-600 xl:px-2 xl:text-sm">{span?.start && <><span className="xl:hidden">Từ </span>{dateTime(span.start)}</>}</span>
                <span className="text-xs text-slate-600 xl:px-2 xl:text-sm">{span?.end && <><span className="xl:hidden">đến </span>{dateTime(span.end)}</>}</span>
                <span className="hidden xl:block" />
                {phase && tasks.length > 0 ? (
                  <select value="" disabled={!team.length} onChange={(e) => assignPhase(key, e.target.value)} aria-label={`Giao cả mục ${phase.name}`} className={cn(CELL, 'col-span-2 text-slate-600 xl:col-span-1')}>
                    <option value="">Giao cả mục cho…</option>
                    {team.map((m) => <option key={m.userId} value={m.userId}>{memberLabel(m)}</option>)}
                  </select>
                ) : <span className="hidden xl:block" />}
                <span className="hidden justify-end xl:flex">{phase && <IconButton size="sm" label={`Xóa giai đoạn ${phase.name}`} onClick={() => removePhase(key)} className="hover:text-red-600"><Trash2 className="size-4" /></IconButton>}</span>
              </div>
              {open && <ul className="divide-y divide-slate-100">
                {shown.map((task) => (
                  <TaskRow key={task.key} no={numbers.get(task.key)!} task={task} team={team} item={items.find((i) => i.id === task.itemId)} fromQuote={items.length > 0} clashes={clashOf(task)}
                    onChange={(patch) => setTask(task.key, patch)} onOpen={() => setOpenTask(task.key)} onRemove={() => removeTask(task.key)} />
                ))}
              </ul>}
              {open && phase && filter === 'all' && <div className="px-4 py-1.5 xl:pl-10"><Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => addTask(key)}>Thêm công việc vào mục {no}</Button></div>}
            </section>
          )
        })}
        {filter !== 'all' && !count(filter) && <p className="px-4 py-8 text-center text-sm text-slate-500">{filter === 'unassigned' ? 'Mọi công việc đã có người phụ trách.' : 'Mọi công việc đã đủ thông tin.'}</p>}
      </Card>
      <Button variant="secondary" icon={<Plus className="size-4" />} onClick={addPhase}>Thêm giai đoạn</Button>

      <Drawer open={!!editing} onClose={() => setOpenTask(null)} title={editing ? `${numbers.get(editing.key)} ${editing.title || 'Công việc mới'}` : ''}
        description="Thay đổi vào bản nháp ngay; bấm Lưu nháp ở đầu trang để lưu lại." footer={<Button onClick={() => setOpenTask(null)}>Xong</Button>}>
        {editing && <TaskDetail task={editing} phases={draft.phases.map((p, i) => ({ value: p.key, label: `${i + 1}. ${p.name || 'Giai đoạn chưa đặt tên'}` }))} team={team} items={items}
          others={draft.tasks.filter((t) => t.key !== editing.key).map((t) => ({ key: t.key, title: `${numbers.get(t.key)} ${t.title || '(chưa đặt tên)'}` }))}
          onChange={(patch) => setTask(editing.key, patch)} />}
      </Drawer>
    </div>
  )
}

const toIso = (value: string) => (value ? new Date(value).toISOString() : undefined)
const taskPeople = (task: TaskDraft) => [task.lead, ...task.collaborators].filter(Boolean)
/** Một dòng kiểm cho mỗi người của mỗi công việc đã có hạn */
const schedulePlan = (tasks: TaskDraft[]): ScheduleProbe[] =>
  tasks.filter((t) => t.due).flatMap((t) => taskPeople(t).map((user) => ({ key: probeKey(t.key, user), user_id: user, start: toIso(t.start), end: toIso(t.due) })))

/** Dòng cảnh báo dưới công việc: ai đang trùng, ở đâu; chi tiết khi rê chuột */
function ClashNote({ clashes, team }: { clashes: ScheduleConflicts[]; team: Member[] }) {
  if (!clashes.length) return null
  const nameOf = (id: string) => team.find((m) => m.userId === id)?.name ?? 'Một người'
  const detail = clashes.flatMap((c) => c.conflicts.map((t) => `${nameOf(c.user_id)}: ${describeBusy(t, dateTime)}`)).join('\n')
  return (
    <p className="flex items-start gap-1 px-1.5 text-xs text-amber-800" title={detail}>
      <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden />
      <span>Trùng lịch: {clashes.map((c) => `${nameOf(c.user_id)} (${c.total} việc ở ${c.conflicts[0].event_name}${c.conflicts.length > 1 || c.total > 1 ? '…' : ''})`).join('; ')}</span>
    </p>
  )
}

const memberLabel = (m: Member) => (m.role ? `${m.name} · ${m.role}` : m.name)
const withLead = (task: TaskDraft, lead: string): TaskDraft => ({ ...task, lead, collaborators: task.collaborators.filter((id) => id !== lead) })

function TaskRow({ no, task, team, item, fromQuote, clashes, onChange, onOpen, onRemove }: {
  no: string; task: TaskDraft; team: Member[]; item?: ApiQuotationItem; fromQuote: boolean; clashes: ScheduleConflicts[]
  onChange: (patch: Partial<TaskDraft>) => void; onOpen: () => void; onRemove: () => void
}) {
  // Ngày / người phụ trách còn trống đã tô màu ngay tại ô; dòng nhắc chỉ nêu phần nằm trong khung chi tiết
  const gaps = taskGaps(task).filter((g) => !['người phụ trách', 'ngày bắt đầu', 'ngày kết thúc'].includes(g))
  const wrongOrder = !!task.start && !!task.due && task.due < task.start
  return (
    <li className={cn('grid grid-cols-2 items-center gap-2 px-4 py-3 hover:bg-brand-50/30 xl:py-1.5', COLS)}>
      <div className="col-span-2 flex min-w-0 items-start gap-1 xl:col-span-1 min-[1400px]:pl-6">
        <span className="w-9 shrink-0 pt-2 text-sm text-slate-500 tabular-nums">{no}</span>
        <div className="min-w-0 flex-1">
          {/* Tự cao theo nội dung để tên dài không bị cắt */}
          <textarea rows={1} value={task.title} onChange={(e) => onChange({ title: e.target.value.replace(/\n/g, ' ') })} placeholder="Tên công việc *" aria-label={`Tên công việc ${no}`}
            className={cn(CELL, 'block !h-auto min-h-9 resize-none !px-1.5 py-2 leading-5 font-medium [field-sizing:content]', !task.title.trim() && EMPTY)} />
          <div className="flex min-w-0 items-center gap-2 px-1.5 text-xs">
            <button type="button" role="switch" aria-checked={task.evidence} aria-label={`Cần minh chứng ${no}`} onClick={() => onChange({ evidence: !task.evidence })} title="Bấm để đổi: công việc có cần tệp minh chứng khi hoàn thành không"
              className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-medium ring-1 ring-inset', task.evidence ? 'bg-brand-50 text-brand-700 ring-brand-200 hover:bg-brand-100' : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-50')}>
              {task.evidence && <Paperclip className="size-3" />}{task.evidence ? 'Cần minh chứng' : 'Không cần minh chứng'}
            </button>
            {fromQuote && <span className="truncate text-slate-500" title={item ? taskItemSummary(task.title, item) : undefined}>{item ? taskItemSummary(task.title, item) : 'Việc nội bộ'}</span>}
          </div>
          {gaps.length > 0 && <p className="px-1.5 text-xs text-amber-700">Còn thiếu: {gaps.join(', ')}</p>}
          <ClashNote clashes={clashes} team={team} />
        </div>
      </div>
      <Cell label="Bắt đầu" className="max-sm:col-span-2"><input type="datetime-local" value={task.start} onChange={(e) => onChange({ start: e.target.value })} aria-label={`Bắt đầu ${no}`} className={cn(CELL, 'xl:px-1 xl:text-[13px]', !task.start && EMPTY)} /></Cell>
      <Cell label="Kết thúc" className="max-sm:col-span-2"><input type="datetime-local" value={task.due} min={task.start || undefined} onChange={(e) => onChange({ due: e.target.value })} aria-label={`Kết thúc ${no}`} title={wrongOrder ? 'Kết thúc phải sau khi bắt đầu' : undefined} className={cn(CELL, 'xl:px-1 xl:text-[13px]', !task.due && EMPTY, wrongOrder && '!text-red-700 !ring-red-400')} /></Cell>
      <Cell label="Ưu tiên">
        <select value={task.priority} onChange={(e) => onChange({ priority: e.target.value as TaskDraft['priority'] })} aria-label={`Ưu tiên ${no}`} className={cn(CELL, 'font-medium', PRIORITY_TEXT[task.priority])}>
          {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </Cell>
      <Cell label="Người phụ trách">
        <select value={task.lead} onChange={(e) => onChange(withLead(task, e.target.value))} aria-label={`Người phụ trách ${no}`} className={cn(CELL, !task.lead && EMPTY)}>
          <option value="">{team.length ? 'Chưa giao' : 'Thêm team trước'}</option>
          {team.map((m) => <option key={m.userId} value={m.userId}>{memberLabel(m)}</option>)}
        </select>
        {task.collaborators.length > 0 && <p className="px-2 text-xs text-slate-500">+{task.collaborators.length} người phối hợp</p>}
      </Cell>
      <div className="col-span-2 flex items-center justify-end gap-1 xl:col-span-1 xl:gap-0">
        <IconButton size="sm" label={`Chi tiết công việc ${no}`} onClick={onOpen}><SlidersHorizontal className="size-4" /></IconButton>
        <IconButton size="sm" label={`Xóa công việc ${no}`} onClick={onRemove} className="hover:text-red-600"><Trash2 className="size-4" /></IconButton>
      </div>
    </li>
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
          <button key={o.value} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
            className={cn('max-w-full truncate rounded-full px-2.5 py-1 text-xs ring-1 ring-inset', on ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-50')}>
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

const Labeled = ({ label, children }: { label: string; children: ReactNode }) => <label className="block space-y-1 text-sm font-medium text-slate-700"><span>{label}</span><div className="font-normal">{children}</div></label>

function TaskDetail({ task, phases, team, others, items, onChange }: {
  task: TaskDraft; phases: { value: string; label: string }[]; team: Member[]; others: { key: string; title: string }[]; items: ApiQuotationItem[]
  onChange: (patch: Partial<TaskDraft>) => void
}) {
  const setResource = (index: number, patch: Partial<ResourceDraft>) => onChange({ resources: task.resources.map((r, i) => (i === index ? { ...r, ...patch } : r)) })
  return (
    <div className="space-y-5">
      <Labeled label="Tên công việc *"><Input value={task.title} onChange={(e) => onChange({ title: e.target.value })} /></Labeled>
      <Labeled label="Mô tả, yêu cầu"><Textarea rows={2} value={task.description} onChange={(e) => onChange({ description: e.target.value })} /></Labeled>
      <div className="grid gap-4 sm:grid-cols-2">
        <Labeled label="Giai đoạn *"><Select value={task.phaseKey} onChange={(e) => onChange({ phaseKey: e.target.value })} placeholder="— Chọn —" options={phases} /></Labeled>
        <Labeled label="Thời lượng ước tính (giờ)"><Input inputMode="numeric" value={task.hours} onChange={(e) => onChange({ hours: e.target.value.replace(/\D/g, '').slice(0, 5) })} placeholder="VD: 16" /></Labeled>
      </div>
      {items.length > 0 && <Labeled label="Thực hiện hạng mục báo giá"><Select value={task.itemId} onChange={(e) => onChange({ itemId: e.target.value })} placeholder="Không – việc nội bộ" options={items.map((i) => ({ value: i.id, label: i.category ? `${i.category} – ${i.item_name}` : i.item_name }))} /></Labeled>}
      <div className="space-y-1.5"><p className="text-sm font-medium text-slate-700">Người phối hợp</p>
        <ChipPicker options={team.filter((m) => m.userId !== task.lead).map((m) => ({ value: m.userId, label: memberLabel(m) }))} value={task.collaborators}
          onChange={(collaborators) => onChange({ collaborators })} empty={task.lead ? 'Team chưa có thêm thành viên' : 'Chọn người phụ trách chính trước'} />
      </div>
      <div className="space-y-2"><p className="text-sm font-medium text-slate-700">Nguồn lực cần thiết *</p>
        {task.resources.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_4.5rem_5rem_auto] items-center gap-2 rounded-lg bg-slate-50 p-2">
            <div className="col-span-4 grid gap-2 sm:grid-cols-[8.5rem_1fr]">
              <Select value={r.type} onChange={(e) => setResource(i, { type: e.target.value as ApiResourceType })} options={RESOURCE_TYPES} aria-label="Loại nguồn lực" />
              <Input value={r.name} onChange={(e) => setResource(i, { name: e.target.value })} placeholder="Tên (vd. Kỹ thuật âm thanh)" aria-label="Tên nguồn lực" />
            </div>
            <span className="text-right text-xs text-slate-500">Số lượng</span>
            <Input inputMode="numeric" value={r.quantity} onChange={(e) => setResource(i, { quantity: e.target.value.replace(/\D/g, '') })} aria-label="Số lượng" />
            <Input value={r.unit} onChange={(e) => setResource(i, { unit: e.target.value })} placeholder="Đơn vị" aria-label="Đơn vị" />
            <IconButton label="Xóa nguồn lực" size="sm" onClick={() => onChange({ resources: task.resources.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></IconButton>
          </div>
        ))}
        <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => onChange({ resources: [...task.resources, { type: 'equipment', name: '', quantity: '1', unit: 'bộ' }] })}>Thêm nguồn lực</Button>
      </div>
      <div className="space-y-1.5"><p className="text-sm font-medium text-slate-700">Phải xong trước khi bắt đầu việc này</p>
        <ChipPicker options={others.map((o) => ({ value: o.key, label: o.title }))} value={task.predecessors} onChange={(predecessors) => onChange({ predecessors })} empty="Chưa có công việc khác" />
      </div>
      <Labeled label="Kết quả cần bàn giao"><Input value={task.deliverable} onChange={(e) => onChange({ deliverable: e.target.value })} placeholder="VD: Biên bản nghiệm thu âm thanh" /></Labeled>
      <Labeled label="Ghi chú"><Textarea rows={2} value={task.note} onChange={(e) => onChange({ note: e.target.value })} /></Labeled>
      <Checkbox label="Cần tệp minh chứng khi hoàn thành" checked={task.evidence} onChange={(evidence) => onChange({ evidence })} />
      <Checkbox label="Cho khách thấy tên và tiến độ công việc này (cách làm vẫn giữ nội bộ)" checked={task.visible} onChange={(visible) => onChange({ visible })} />
    </div>
  )
}

/** Bản chỉ xem (Quản lý duyệt, hoặc kế hoạch đã gửi): cùng bảng, bấm một dòng để mở phần chi tiết */
export function PlanTableView({ view, nameOf }: { view: ApiPlanView; nameOf: (id: string) => string }) {
  const [open, setOpen] = useState<string[]>([])
  const groups = [...view.phases.map((phase, i) => ({ no: String(i + 1), phase: phase as ApiPlanView['phases'][number] | undefined, tasks: view.tasks.filter((t) => t.phase_id === phase.id) })),
    { no: '–', phase: undefined, tasks: view.tasks.filter((t) => !view.phases.some((p) => p.id === t.phase_id)) }].filter((g) => g.phase || g.tasks.length)
  const label = new Map(groups.flatMap((g) => g.tasks.map((t, i) => [t.id, `${g.no}.${i + 1} ${t.title}`] as const)))
  const when = (value?: string | null) => (value ? dateTime(value) : '—')
  return (
    <Card>
      <HeadRow />
      {groups.map(({ no, phase, tasks }) => (
        <section key={phase?.id ?? 'none'} className="border-b border-slate-200 last:border-b-0">
          <div className={cn('grid grid-cols-2 items-center gap-2 bg-slate-50 px-4 py-2.5 text-sm', COLS)}>
            <p className="col-span-2 font-semibold text-slate-900 xl:col-span-1">{phase ? `${no}. ${phase.name}` : 'Chưa gắn giai đoạn'} <span className="text-xs font-normal text-slate-500">· {tasks.length} việc</span></p>
            <span className="text-xs text-slate-600 xl:px-2 xl:text-sm">{when(phase?.planned_start_at)}</span><span className="text-xs text-slate-600 xl:px-2 xl:text-sm">{when(phase?.planned_end_at)}</span>
          </div>
          <ul className="divide-y divide-slate-100">
            {tasks.map((t, i) => {
              const item = view.quotation?.items.find((x) => x.id === t.quotation_item_id)
              const expanded = open.includes(t.id)
              const helpers = t.assignee_ids.filter((id) => id !== t.lead_id)
              const details: [string, ReactNode][] = [
                ['Theo báo giá', item && taskItemSummary(t.title, item)], ['Mô tả', !item && t.description], ['Phối hợp', helpers.map(nameOf).join(', ')],
                ['Minh chứng', t.requires_evidence === false ? 'Không cần' : 'Cần tệp minh chứng khi hoàn thành'], ['Phải xong trước', (t.predecessor_ids ?? []).map((id) => label.get(id) ?? '—').join('; ')], ['Bàn giao', t.deliverable], ['Thời lượng', t.estimated_hours && `${t.estimated_hours} giờ`],
                ['Nguồn lực', (t.planned_resources ?? []).map((r) => `${r.name} (${r.quantity} ${r.unit})`).join(', ')], ['Ghi chú', t.plan_note],
              ]
              return (
                <li key={t.id}>
                  <button type="button" aria-expanded={expanded} onClick={() => setOpen((list) => (expanded ? list.filter((id) => id !== t.id) : [...list, t.id]))} className={cn('grid w-full grid-cols-2 items-center gap-2 px-4 py-2.5 text-left text-sm hover:bg-slate-50', COLS)}>
                    <span className="col-span-2 flex min-w-0 gap-1 xl:col-span-1 xl:pl-2"><span className="w-9 shrink-0 text-slate-500 tabular-nums">{no}.{i + 1}</span><span className="font-medium text-slate-900">{t.title}</span></span>
                    <span className="text-slate-700 xl:px-2"><span className="block text-xs text-slate-500 xl:hidden">Bắt đầu</span>{when(t.planned_start_at)}</span>
                    <span className="text-slate-700 xl:px-2"><span className="block text-xs text-slate-500 xl:hidden">Kết thúc</span>{when(t.due_date)}</span>
                    <span className="xl:px-2"><Badge tone={PRIORITY_TONE[t.priority as keyof typeof PRIORITY_TONE] ?? 'gray'}>{PRIORITIES.find((p) => p.value === t.priority)?.label ?? t.priority}</Badge></span>
                    <span className="text-slate-900 xl:px-2">{t.lead_id ? nameOf(t.lead_id) : <span className="text-amber-700">Chưa giao</span>}{helpers.length > 0 && <span className="text-xs text-slate-500"> +{helpers.length}</span>}</span>
                    <ChevronDown className={cn('hidden size-4 justify-self-end text-slate-400 transition-transform xl:block', expanded && 'rotate-180')} />
                  </button>
                  {expanded && <dl className="grid gap-x-4 gap-y-1 bg-slate-50/60 px-4 py-3 text-sm sm:grid-cols-[8rem_1fr] xl:pl-15">
                    {details.filter(([, value]) => value).map(([name, value]) => <div key={name} className="contents"><dt className="text-slate-500">{name}</dt><dd className="text-slate-800 max-sm:mb-1">{value}</dd></div>)}
                  </dl>}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </Card>
  )
}
