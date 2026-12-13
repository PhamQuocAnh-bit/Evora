import { useState } from 'react'
import { useNavigate } from 'react-router'
import { can, PERM } from '../../app/permissions'
import { Button } from '../../components/ui/Button'
import { Avatar } from '../../components/ui/Card'
import { Field, Input, Textarea } from '../../components/ui/Form'
import { Modal } from '../../components/ui/Overlay'
import { useToast } from '../../components/ui/Toast'
import { eventApi } from '../../data/api/endpoints'
import { useApi } from '../../data/api/useApi'
import { nextCode, quotationTotal } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { EventRecord, Quotation } from '../../types/models'
import { cn, money, toInputDate, uid } from '../../utils/format'

const COVERS = ['/images/gala-dinner.jpg', '/images/conference-stage.jpg', '/images/celebration.jpg', '/images/audience.jpg', '/images/corporate-banquet.jpg']

/** UC-07: tạo sự kiện chính thức từ báo giá đã chốt và giao Quản lý sự kiện phụ trách */
export function CreateEventModal({ quotation, open, onClose }: { quotation: Quotation; open: boolean; onClose: () => void }) {
  const { data, commit } = useStore()
  const user = useCurrentUser()
  const navigate = useNavigate()
  const toast = useToast()
  const request = data.requests.find((item) => item.id === quotation.event_request_id)!
  // UC-07: chỉ người có chức danh Quản lý sự kiện (danh bạ Identity mang đủ chức danh; demo suy từ vai trò) – máy chủ kiểm tra lại
  const managers = data.users.filter((item) => item.status === 'ACTIVE' && (item.roles ? item.roles.includes('event_manager') : item.role === 'EVENT_MANAGER')
    // Không phải người giám sát thì chỉ được tự phụ trách (máy chủ từ chối giao cho người khác)
    && (can(user, PERM.EVENT_SUPERVISE) || item.id === user.id))
  const workload = (id: string) => data.events.filter((item) => item.event_manager_id === id && !['COMPLETED', 'CANCELLED'].includes(item.status)).length

  const [name, setName] = useState(`${request.event_type} – ${data.customers.find((c) => c.id === request.customer_id)?.name ?? request.requester_name}`)
  const [start, setStart] = useState(toInputDate(request.expected_start_time))
  const [location, setLocation] = useState(request.expected_location)
  const [budget, setBudget] = useState(String(Math.round(quotationTotal(quotation) * 0.72)))
  const [managerId, setManagerId] = useState(managers[0]?.id ?? '')
  const [note, setNote] = useState('')
  const api = useApi()

  const create = () => {
    if (!name.trim() || !start || !managerId) { toast.error('Thiếu thông tin', 'Nhập tên, ngày tổ chức và chọn Quản lý sự kiện.'); return }
    const startIso = new Date(`${start}T${new Date(request.expected_start_time).toTimeString().slice(0, 5)}`).toISOString()
    if (api.apiMode) {
      let createdId = ''
      api.run(async () => {
        const created = await eventApi.create(request.id, {
          quotation_id: quotation.id, name: name.trim(), event_manager_id: managerId, start_time: startIso,
          end_time: new Date(new Date(startIso).getTime() + 4 * 3600000).toISOString(), location, guest_count: request.guest_count || undefined,
          budget: Number(budget.replace(/\D/g, '')) || undefined,
        })
        createdId = created.id
      }, 'Tạo sự kiện thành công', 'Sự kiện đã được giao cho Quản lý sự kiện.').then((ok) => { if (ok) { onClose(); navigate(`/app/events/${createdId}`) } })
      return
    }
    const now = new Date().toISOString()
    const startIsoLocal = new Date(`${start}T${new Date(request.expected_start_time).toTimeString().slice(0, 5)}`).toISOString()
    const record: EventRecord = {
      id: uid('e'), event_code: nextCode('SK', data.events.map((item) => item.event_code)), event_request_id: request.id, quotation_id: quotation.id,
      customer_id: request.customer_id ?? '', name: name.trim(), event_type: request.event_type, location, start_time: startIsoLocal,
      end_time: new Date(new Date(startIsoLocal).getTime() + 4 * 3600000).toISOString(), guest_count: request.guest_count,
      budget: Number(budget.replace(/\D/g, '')) || 0, contract_value: Math.round(quotationTotal(quotation)), manager_id: user.id,
      event_manager_id: managerId, member_ids: [], status: 'WAITING_PLAN', cover: COVERS[data.events.length % COVERS.length], created_at: now,
    }
    commit((draft) => {
      draft.events.unshift(record)
      const req = draft.requests.find((item) => item.id === request.id)
      if (req) { req.status = 'EVENT_CREATED'; req.updated_at = now }
      draft.notifications.unshift({ id: uid('n'), user_role: 'EVENT_MANAGER', title: 'Bạn được giao sự kiện mới', body: `${record.name}${note ? ` – ${note}` : ''}`, link: `/app/events/${record.id}`, read: false, created_at: now })
    }, { entity_type: 'EVENT', entity_id: record.id, action: 'Tạo sự kiện và phân công Quản lý sự kiện', to_status: 'WAITING_PLAN', note })
    toast.success('Tạo sự kiện thành công', `${record.event_code} đã được giao cho Quản lý sự kiện.`)
    onClose()
    navigate(`/app/events/${record.id}`)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Tạo sự kiện chính thức"
      description={`Từ báo giá ${quotation.quotation_code} · v${quotation.version} đã được khách hàng xác nhận.`}
      footer={<><Button variant="secondary" onClick={onClose}>Hủy</Button><Button onClick={create}>Xác nhận tạo sự kiện</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:col-span-2 sm:grid-cols-3">
          <div><p className="text-xs text-slate-500">Hồ sơ yêu cầu</p><p className="font-medium">{request.code} · {request.requester_name}</p></div>
          <div><p className="text-xs text-slate-500">Báo giá đã chốt</p><p className="font-medium">{quotation.quotation_code} · v{quotation.version}</p></div>
          <div><p className="text-xs text-slate-500">Giá trị hợp đồng</p><p className="font-medium">{money(quotationTotal(quotation))}</p></div>
        </div>
        <Field label="Tên sự kiện" required className="sm:col-span-2">
          {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label="Ngày tổ chức" required>
          {(id) => <Input id={id} type="date" value={start} onChange={(e) => setStart(e.target.value)} />}
        </Field>
        <Field label="Ngân sách thực hiện (VNĐ)" hint="Mặc định ~72% giá trị hợp đồng">
          {(id) => <Input id={id} inputMode="numeric" value={Number(budget.replace(/\D/g, '') || 0).toLocaleString('vi-VN')} onChange={(e) => setBudget(e.target.value)} />}
        </Field>
        <Field label="Địa điểm" className="sm:col-span-2">
          {(id) => <Input id={id} value={location} onChange={(e) => setLocation(e.target.value)} />}
        </Field>
        <div className="sm:col-span-2">
          <p className="mb-2 text-sm font-medium text-slate-700">Quản lý sự kiện phụ trách <span className="text-red-500">*</span></p>
          <div className="grid gap-2 sm:grid-cols-2">
            {managers.map((manager) => (
              <button
                key={manager.id}
                type="button"
                onClick={() => setManagerId(manager.id)}
                className={cn('flex items-center gap-3 rounded-lg border p-3 text-left transition', managerId === manager.id ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-slate-300')}
              >
                <Avatar name={manager.full_name} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-900">{manager.full_name}</span>
                  <span className="block text-xs text-slate-500">Đang phụ trách {workload(manager.id)} sự kiện</span>
                </span>
              </button>
            ))}
          </div>
          {!managers.length && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Chưa có nhân viên nào mang chức danh Quản lý sự kiện đang hoạt động – nhờ Quản trị viên gán chức danh trước khi tạo sự kiện.</p>}
        </div>
        <Field label="Ghi chú bàn giao" className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Lưu ý quan trọng cho người phụ trách" />}
        </Field>
      </div>
    </Modal>
  )
}
