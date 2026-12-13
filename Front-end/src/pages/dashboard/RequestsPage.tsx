import { useState } from 'react'
import { ArrowRight, CalendarDays, Mail, MapPin, Phone, Search, UsersRound, Wallet, X } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { formatDate, formatMoney, requestLabels } from '../../lib/format'
import { useWorkspace } from '../../lib/workspace'
import type { RequestStatus, Role } from '../../lib/types'
import { StatusPill } from '../../ui/StatusPill'

const filters = [
  { value: 'all', label: 'Tất cả' }, { value: 'new', label: 'Mới' },
  { value: 'consulting', label: 'Đang tư vấn' }, { value: 'awaiting_customer', label: 'Chờ khách' },
  { value: 'event_created', label: 'Hoàn tất' },
]

const nextSteps: Partial<Record<RequestStatus, { status: RequestStatus; label: string; roles: Role[] }[]>> = {
  new: [{ status: 'received', label: 'Tiếp nhận', roles: ['admin', 'sales', 'cskh'] }],
  received: [{ status: 'consulting', label: 'Bắt đầu tư vấn', roles: ['admin', 'sales', 'cskh'] }],
  consulting: [{ status: 'qualified', label: 'Xác nhận nhu cầu', roles: ['admin', 'sales', 'cskh'] }],
  qualified: [{ status: 'assigned_to_manager', label: 'Chuyển quản lý sự kiện', roles: ['admin', 'sales', 'cskh'] }],
}

export function RequestsPage() {
  const { requests, session, mode, advanceRequest } = useWorkspace()
  const [params, setParams] = useSearchParams()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const selected = requests.find((item) => item.id === params.get('request'))
  const filter = params.get('filter') || 'all'
  const query = (params.get('q') || '').toLocaleLowerCase('vi')
  const visible = requests.filter((item) => session?.role !== 'customer' || item.requester_email.toLowerCase() === session.email.toLowerCase())
    .filter((item) => filter === 'all' || item.status === filter || filter === 'consulting' && ['received', 'qualified'].includes(item.status) || filter === 'event_created' && item.status === 'accepted')
    .filter((item) => !query || `${item.id} ${item.requester_name} ${item.event_type} ${item.requester_email}`.toLocaleLowerCase('vi').includes(query))
  const updateParam = (key: string, value: string) => { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next) }
  const advance = async (status: RequestStatus) => {
    if (!selected) return
    setBusy(true); setError('')
    try { await advanceRequest(selected.id, status) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không cập nhật được yêu cầu.') }
    finally { setBusy(false) }
  }

  return <div className="records-page animate-rise">
    <div className="dashboard-page-header"><div><p className="dashboard-eyebrow">TIẾP NHẬN & TƯ VẤN</p><h1>Yêu cầu tổ chức</h1><p>Theo dõi từ bản gửi yêu cầu đầu tiên đến khi hình thành sự kiện.</p></div><Link className="button button-teal dashboard-primary" to="/yeu-cau">Gửi yêu cầu <ArrowRight size={17} /></Link></div>
    <div className="record-summary"><strong>{visible.length.toString().padStart(2, '0')}</strong><span>yêu cầu trong danh sách</span><span className="summary-separator" /><strong>{visible.filter((item) => item.status === 'new').length.toString().padStart(2, '0')}</strong><span>chờ tiếp nhận</span></div>
    <div className="records-toolbar"><div className="segmented" role="group" aria-label="Lọc trạng thái yêu cầu">{filters.map((item) => <button key={item.value} className={filter === item.value ? 'active' : ''} onClick={() => updateParam('filter', item.value === 'all' ? '' : item.value)}>{item.label}</button>)}</div><label className="record-search"><Search size={17} /><input value={params.get('q') || ''} onChange={(event) => updateParam('q', event.target.value)} placeholder="Tìm tên, mã yêu cầu..." /></label></div>
    <div className="table-wrap"><table className="data-table"><thead><tr><th>YÊU CẦU</th><th>KHÁCH HÀNG</th><th>NGÀY DỰ KIẾN</th><th>NGÂN SÁCH</th><th>TRẠNG THÁI</th><th><span className="sr-only">Chi tiết</span></th></tr></thead><tbody>{visible.map((item) => <tr key={item.id} onClick={() => updateParam('request', item.id)} className={selected?.id === item.id ? 'selected-row' : ''}><td><span className="record-code">{item.id}</span><strong>{item.event_type}</strong><small><MapPin size={13} /> {item.expected_location || 'Chưa xác định'}</small></td><td><strong>{item.requester_name}</strong><small>{item.requester_email}</small></td><td>{formatDate(item.expected_start_time)}</td><td>{formatMoney(item.expected_budget)}</td><td><StatusPill label={requestLabels[item.status]} status={item.status} /></td><td><button className="icon-button row-arrow" title={`Xem ${item.id}`} aria-label={`Xem ${item.id}`} onClick={(event) => { event.stopPropagation(); updateParam('request', item.id) }}><ArrowRight size={17} /></button></td></tr>)}</tbody></table>{visible.length === 0 && <div className="table-empty">Không có yêu cầu phù hợp với bộ lọc.</div>}</div>
    {selected && <><button className="drawer-scrim" aria-label="Đóng chi tiết" onClick={() => updateParam('request', '')} /><aside className="detail-drawer" aria-label="Chi tiết yêu cầu"><div className="drawer-head"><div><span className="record-code">{selected.id}</span><h2>{selected.event_type}</h2></div><button className="icon-button" aria-label="Đóng" onClick={() => updateParam('request', '')}><X size={20} /></button></div><StatusPill label={requestLabels[selected.status]} status={selected.status} /><div className="drawer-section"><h3>Thông tin khách hàng</h3><div className="detail-row"><UsersRound size={17} /><span>{selected.requester_name}</span></div><div className="detail-row"><Mail size={17} /><span>{selected.requester_email}</span></div><div className="detail-row"><Phone size={17} /><span>{selected.requester_phone}</span></div></div><div className="drawer-section"><h3>Kế hoạch dự kiến</h3><div className="detail-row"><CalendarDays size={17} /><span>{formatDate(selected.expected_start_time)}</span></div><div className="detail-row"><MapPin size={17} /><span>{selected.expected_location || 'Chưa xác định'}</span></div><div className="detail-row"><UsersRound size={17} /><span>{selected.guest_count || 'Chưa rõ'} khách mời</span></div><div className="detail-row"><Wallet size={17} /><span>{formatMoney(selected.expected_budget)}</span></div></div><div className="drawer-section"><h3>Yêu cầu thêm</h3><p className="detail-note">{selected.special_requirements || 'Chưa có ghi chú thêm.'}</p></div>{error && <p className="form-error" role="alert">{error}</p>}<div className="drawer-actions">{nextSteps[selected.status]?.filter((step) => session && step.roles.includes(session.role) && (mode === 'demo' || step.status !== 'assigned_to_manager')).map((step) => <button key={step.status} className="button button-teal" disabled={busy} onClick={() => void advance(step.status)}>{busy ? 'Đang xử lý...' : step.label} <ArrowRight size={17} /></button>)}{session?.role === 'customer' && <Link className="button button-teal" to="/theo-doi">Theo dõi yêu cầu <ArrowRight size={17} /></Link>}</div></aside></>}
  </div>
}
