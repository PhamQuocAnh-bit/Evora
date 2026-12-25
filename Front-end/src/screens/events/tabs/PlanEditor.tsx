import { useState } from 'react'
import { Trash2, UserPlus, Users } from 'lucide-react'
import { Button, IconButton } from '../../../components/ui/Button'
import { Card, CardHeader } from '../../../components/ui/Card'
import { Input, Select, Textarea } from '../../../components/ui/Form'
import type { ApiQuotationItem } from '../../../data/api/contracts'
import { PROJECT_ROLES, type PlanDraft, type StaffOption } from './planDraft'
import { PlanTable } from './PlanTable'

/** Biểu mẫu lập kế hoạch: Team dự án → bảng giai đoạn / công việc đánh số */
export function PlanEditor({ eventId, draft, onChange, staff, memberName, managerId, items }: { eventId?: string; items: ApiQuotationItem[]; draft: PlanDraft; onChange: (next: PlanDraft) => void; staff: StaffOption[]; memberName: (id: string) => string; managerId: string }) {
  // Bỏ thành viên khỏi team thì gỡ luôn khỏi các công việc đang giao
  const removeMember = (userId: string) => onChange({
    ...draft,
    team: draft.team.filter((m) => m.userId !== userId),
    tasks: draft.tasks.map((t) => ({ ...t, lead: t.lead === userId ? '' : t.lead, collaborators: t.collaborators.filter((id) => id !== userId) })),
  })
  const nameOf = (id: string) => staff.find((s) => s.id === id)?.name ?? memberName(id)
  // Quản lý sự kiện có sẵn trong team nhưng không nhận việc (UC-10: chỉ giao cho Nhân viên thực hiện)
  const isManager = (id: string) => id === managerId && !staff.some((s) => s.id === id)
  const team = draft.team.filter((m) => !isManager(m.userId)).map((m) => ({ ...m, name: nameOf(m.userId) }))

  return (
    <div className="space-y-5">
      <TeamEditor draft={draft} onChange={onChange} staff={staff} nameOf={nameOf} isManager={isManager} onRemove={removeMember} />
      <Textarea rows={2} value={draft.summary} onChange={(e) => onChange({ ...draft, summary: e.target.value })} placeholder="Tóm tắt kế hoạch, mục tiêu chung (không bắt buộc)" aria-label="Tóm tắt kế hoạch" />
      <PlanTable eventId={eventId} draft={draft} onChange={onChange} items={items} team={team} />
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
  const members = draft.team.filter((m) => !isManager(m.userId))
  const workload = (userId: string) => draft.tasks.filter((t) => t.lead === userId || t.collaborators.includes(userId)).length
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><Users className="size-4 text-brand-600" />Team dự án</span>} description={`${draft.team.length} thành viên · người được giao công việc phải thuộc team`}
        action={unassigned > 0 && members.length > 0 ? (
          <Select value="" onChange={(e) => e.target.value && assignRest(e.target.value)} placeholder={`Giao ${unassigned} việc còn trống cho…`} options={members.map((m) => ({ value: m.userId, label: nameOf(m.userId) }))} aria-label="Giao các việc chưa có người phụ trách" />
        ) : undefined} />
      <datalist id="project-roles">{PROJECT_ROLES.map((r) => <option key={r} value={r} />)}</datalist>
      <div className="space-y-2 p-4">
        {draft.team.map((m) => isManager(m.userId) ? (
          <p key={m.userId} className="text-sm"><span className="font-medium text-slate-900">{nameOf(m.userId)}</span> <span className="text-slate-500">· Quản lý sự kiện – theo dõi và xác nhận kết quả</span></p>
        ) : (
          <div key={m.userId} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 max-sm:[&>:nth-child(2)]:order-last max-sm:[&>:nth-child(2)]:col-span-full sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto_auto]">
            <span className="truncate text-sm font-medium text-slate-900">{nameOf(m.userId)}</span>
            <Input list="project-roles" value={m.role} onChange={(e) => onChange({ ...draft, team: draft.team.map((x) => (x.userId === m.userId ? { ...x, role: e.target.value } : x)) })} placeholder="Vai trò / bộ phận" aria-label="Vai trò trong dự án" />
            <span className="text-xs text-slate-500 tabular-nums">{workload(m.userId)} việc</span>
            <IconButton label="Bỏ khỏi team" size="sm" onClick={() => onRemove(m.userId)} className="hover:text-red-600"><Trash2 className="size-4" /></IconButton>
          </div>
        ))}
        {!members.length && <p className="text-sm text-amber-700">Chưa có nhân viên thực hiện – thêm vào team để phân công công việc.</p>}
        <div className="flex gap-2 pt-1">
          <div className="flex-1"><Select value={pick} onChange={(e) => setPick(e.target.value)} placeholder={available.length ? '— Chọn nhân viên —' : 'Đã thêm hết nhân viên thực hiện'} options={available.map((s) => ({ value: s.id, label: s.title ? `${s.name} · ${s.title}` : s.name }))} aria-label="Nhân viên" /></div>
          <Button variant="secondary" icon={<UserPlus className="size-4" />} disabled={!pick} onClick={() => { onChange({ ...draft, team: [...draft.team, { userId: pick, role: '' }] }); setPick('') }}>Thêm vào team</Button>
        </div>
      </div>
    </Card>
  )
}
