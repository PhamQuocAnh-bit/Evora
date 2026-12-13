import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Building2, Mail, Phone, UserPlus } from 'lucide-react'
import { Button } from '../../../components/ui/Button'
import { Field, Input, Select } from '../../../components/ui/Form'
import { Modal } from '../../../components/ui/Overlay'
import { useToast } from '../../../components/ui/Toast'
import { eventApi } from '../../../data/api/endpoints'
import { Avatar, Card, CardHeader, DescriptionList } from '../../../components/ui/Card'
import { ROLES } from '../../../constants/roles'
import { isOverdue, userName } from '../../../data/selectors'
import { useStore } from '../../../data/store'
import type { EventRecord } from '../../../types/models'
import { dateTime, money } from '../../../utils/format'
import { canBeAssigned } from '../../../constants/roles'

export function OverviewTab({ event, showFinance, canAddMember = false }: { event: EventRecord; showFinance: boolean; canAddMember?: boolean }) {
  const { data, apiMode, reload } = useStore()
  const toast = useToast()
  // Đội ngũ thật của sự kiện (event_members) – gồm cả người Quản lý thêm vào nhưng chưa được giao việc
  const [roster, setRoster] = useState<{ user_id: string; project_role: string | null }[] | null>(null)
  const loadRoster = useCallback(() => { if (apiMode) eventApi.team(event.id).then(setRoster).catch(() => setRoster(null)) }, [apiMode, event.id])
  useEffect(() => { loadRoster() }, [loadRoster])
  const [adding, setAdding] = useState(false)
  const [pick, setPick] = useState({ userId: '', role: '' })
  const [saving, setSaving] = useState(false)
  const tasks = data.tasks.filter((task) => task.event_id === event.id)
  const customer = data.customers.find((item) => item.id === event.customer_id)
  const request = data.requests.find((item) => item.id === event.event_request_id)
  const quote = data.quotations.find((item) => item.id === event.quotation_id)
  const roleOf = (id: string) => roster?.find((m) => m.user_id === id)?.project_role
  const team = roster
    ? [...new Set([event.manager_id, event.event_manager_id, ...roster.map((m) => m.user_id), ...event.member_ids])]
    : [event.manager_id, event.event_manager_id, ...event.member_ids]
  const candidates = data.users.filter((u) => canBeAssigned(u) && !team.includes(u.id))
  const addMember = async () => {
    const userId = pick.userId || candidates[0]?.id
    if (!userId) return
    setSaving(true)
    try {
      await eventApi.addMember(event.id, userId, pick.role.trim())
      toast.success('Đã thêm vào sự kiện', userName(data, userId))
      setAdding(false)
      setPick({ userId: '', role: '' })
      loadRoster()
      void reload().catch(() => undefined)
    } catch (e) {
      toast.error('Không thêm được', (e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const upcoming = tasks.filter((task) => task.status !== 'DONE').sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 5)

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="space-y-6 xl:col-span-2">
        <Card>
          <CardHeader title="Thông tin sự kiện" />
          <div className="p-5">
            <DescriptionList columns={3} items={[
              { label: 'Loại sự kiện', value: event.event_type },
              { label: 'Bắt đầu', value: dateTime(event.start_time) },
              { label: 'Kết thúc', value: dateTime(event.end_time) },
              { label: 'Yêu cầu gốc', value: request && <Link to={`/app/requests/${request.id}`} className="text-brand-600 hover:underline">{request.code}</Link> },
              ...(showFinance ? [
                { label: 'Giá trị hợp đồng', value: <b>{money(event.contract_value)}</b> },
                { label: 'Ngân sách thực hiện', value: money(event.budget) },
                { label: 'Báo giá', value: quote && <Link to={`/app/quotations/${quote.id}`} className="text-brand-600 hover:underline">{quote.quotation_code} · v{quote.version}</Link> },
              ] : []),
            ]} />
            {request?.special_requirements && <p className="mt-5 rounded-lg bg-slate-50 p-4 text-sm text-slate-700"><b className="text-slate-900">Yêu cầu đặc biệt:</b> {request.special_requirements}</p>}
          </div>
        </Card>

        <Card>
          <CardHeader title="Công việc sắp đến hạn" />
          {!upcoming.length ? <p className="px-5 py-6 text-sm text-slate-500">Không còn công việc mở.</p> : (
            <ul className="divide-y divide-slate-100">
              {upcoming.map((task) => (
                <li key={task.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                  <span className="min-w-0 truncate text-slate-800">{task.title}</span>
                  <span className={isOverdue(task) ? 'shrink-0 text-xs font-semibold text-red-600' : 'shrink-0 text-xs text-slate-500'}>{new Date(task.due_date).toLocaleDateString('vi-VN')}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader title="Khách hàng" />
          <div className="space-y-3 p-5 text-sm">
            <p className="flex items-center gap-2 font-semibold text-slate-900"><Building2 className="size-4 text-slate-400" />{customer?.name}</p>
            <p className="text-slate-600">{customer?.contact_name}</p>
            <p className="flex items-center gap-2 text-slate-600"><Mail className="size-4 text-slate-400" />{customer?.email}</p>
            <p className="flex items-center gap-2 text-slate-600"><Phone className="size-4 text-slate-400" />{customer?.phone}</p>
          </div>
        </Card>

        <Card>
          <CardHeader title="Đội ngũ thực hiện" description={`${team.length} thành viên`}
            action={canAddMember && apiMode && !['COMPLETED', 'CANCELLED'].includes(event.status) && <Button size="sm" variant="secondary" icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)}>Thêm người</Button>} />
          <ul className="space-y-3 p-5">
            {team.map((id, index) => {
              const member = data.users.find((u) => u.id === id)
              return (
                <li key={`${id}-${index}`} className="flex items-center gap-3">
                  <Avatar name={userName(data, id)} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{userName(data, id)}</p>
                    <p className="truncate text-xs text-slate-500">{index === 0 ? 'Quản lý' : index === 1 ? 'Quản lý sự kiện (phụ trách)' : roleOf(id) ?? member?.title ?? ROLES.STAFF.label}</p>
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
        <Modal open={adding} onClose={() => setAdding(false)} title="Thêm người vào sự kiện" description={event.name}
          footer={<><Button variant="secondary" onClick={() => setAdding(false)}>Hủy</Button><Button icon={<UserPlus className="size-4" />} loading={saving} disabled={!candidates.length} onClick={() => void addMember()}>Thêm vào sự kiện</Button></>}>
          {!candidates.length ? <p className="text-sm text-slate-500">Mọi nhân viên thực hiện đang hoạt động đã ở trong sự kiện.</p> : (
            <div className="space-y-4">
              <Field label="Nhân viên thực hiện">
                {(fid) => <Select id={fid} value={pick.userId || candidates[0]?.id || ''} onChange={(e) => setPick((s) => ({ ...s, userId: e.target.value }))} options={candidates.map((u) => ({ value: u.id, label: u.title ? `${u.full_name} · ${u.title}` : u.full_name }))} />}
              </Field>
              <Field label="Vai trò trong sự kiện" hint="Không bắt buộc">
                {(fid) => <Input id={fid} maxLength={100} value={pick.role} onChange={(e) => setPick((s) => ({ ...s, role: e.target.value }))} placeholder="VD: Trưởng nhóm hậu cần, Kỹ thuật âm thanh" />}
              </Field>
              <p className="text-xs text-slate-500">Người được thêm xuất hiện trong Team dự án của kế hoạch để QLSK giao việc.</p>
            </div>
          )}
        </Modal>
      </div>
    </div>
  )
}
