import { useState } from 'react'
import { ArrowRight, CalendarDays, FileText, Search, Wallet, X } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { formatDate, formatMoney, quoteLabels } from '../../lib/format'
import { useWorkspace } from '../../lib/workspace'
import { StatusPill } from '../../ui/StatusPill'

export function QuotationsPage() {
  const { quotations, requests, session, respondQuote } = useWorkspace()
  const [params, setParams] = useSearchParams()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const selected = quotations.find((item) => item.id === params.get('quote'))
  const filter = params.get('filter') || 'all'
  const query = (params.get('q') || '').toLocaleLowerCase('vi')
  const setParam = (key: string, value: string) => { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next) }
  const visible = quotations.filter((item) => session?.role !== 'customer' || requests.some((request) => request.id === item.event_request_id && request.requester_email.toLowerCase() === session.email.toLowerCase()))
    .filter((item) => filter === 'all' || item.status === filter)
    .filter((item) => !query || `${item.quotation_code} ${item.customer} ${item.event_type}`.toLocaleLowerCase('vi').includes(query))
  const respond = async (response: 'accepted' | 'revision_requested' | 'rejected') => {
    if (!selected) return
    setBusy(true); setError('')
    try { await respondQuote(selected.id, response) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không gửi được phản hồi.') }
    finally { setBusy(false) }
  }

  return <div className="records-page animate-rise"><div className="dashboard-page-header"><div><p className="dashboard-eyebrow">ĐỀ XUẤT & PHÊ DUYỆT</p><h1>Báo giá</h1><p>Quản lý phiên bản báo giá và phản hồi của khách hàng theo từng yêu cầu.</p></div></div>
    <div className="quote-stats"><div><span>Báo giá</span><strong>{visible.length.toString().padStart(2, '0')}</strong></div><div><span>Chờ phản hồi</span><strong>{visible.filter((item) => item.status === 'sent').length.toString().padStart(2, '0')}</strong></div><div><span>Đã chấp nhận</span><strong>{visible.filter((item) => item.status === 'accepted').length.toString().padStart(2, '0')}</strong></div></div>
    <div className="records-toolbar"><div className="segmented" role="group" aria-label="Lọc báo giá">{[{ value: 'all', label: 'Tất cả' }, { value: 'draft', label: 'Bản nháp' }, { value: 'sent', label: 'Đã gửi' }, { value: 'accepted', label: 'Chấp nhận' }].map((item) => <button key={item.value} className={filter === item.value ? 'active' : ''} onClick={() => setParam('filter', item.value === 'all' ? '' : item.value)}>{item.label}</button>)}</div><label className="record-search"><Search size={17} /><input value={params.get('q') || ''} onChange={(event) => setParam('q', event.target.value)} placeholder="Tìm báo giá..." /></label></div>
    <div className="table-wrap"><table className="data-table"><thead><tr><th>BÁO GIÁ</th><th>KHÁCH HÀNG</th><th>GIÁ TRỊ</th><th>HIỆU LỰC ĐẾN</th><th>TRẠNG THÁI</th><th><span className="sr-only">Chi tiết</span></th></tr></thead><tbody>{visible.map((item) => <tr key={item.id} onClick={() => setParam('quote', item.id)}><td><span className="record-code">{item.quotation_code}</span><strong>{item.event_type}</strong><small>Phiên bản {item.version}</small></td><td><strong>{item.customer}</strong><small>Yêu cầu {item.event_request_id}</small></td><td className="money-cell">{formatMoney(item.total_amount)}</td><td>{formatDate(item.valid_until)}</td><td><StatusPill status={item.status} label={quoteLabels[item.status]} /></td><td><button className="icon-button row-arrow" title={`Xem ${item.quotation_code}`} aria-label={`Xem ${item.quotation_code}`} onClick={(event) => { event.stopPropagation(); setParam('quote', item.id) }}><ArrowRight size={17} /></button></td></tr>)}</tbody></table>{visible.length === 0 && <div className="table-empty">Chưa có báo giá phù hợp.</div>}</div>
    {selected && <><button className="drawer-scrim" aria-label="Đóng báo giá" onClick={() => setParam('quote', '')} /><aside className="detail-drawer" aria-label="Chi tiết báo giá"><div className="drawer-head"><div><span className="record-code">{selected.quotation_code}</span><h2>Báo giá {selected.event_type}</h2></div><button className="icon-button" aria-label="Đóng" onClick={() => setParam('quote', '')}><X size={20} /></button></div><StatusPill status={selected.status} label={quoteLabels[selected.status]} /><div className="quote-total"><span>Giá trị báo giá</span><strong>{formatMoney(selected.total_amount)}</strong><small>Phiên bản {selected.version}</small></div><div className="drawer-section"><h3>Thông tin liên quan</h3><div className="detail-row"><FileText size={17} /><span>Yêu cầu {selected.event_request_id}</span></div><div className="detail-row"><Wallet size={17} /><span>{selected.customer}</span></div><div className="detail-row"><CalendarDays size={17} /><span>Hiệu lực đến {formatDate(selected.valid_until)}</span></div></div><p className="detail-note">Thông tin chi tiết hạng mục sẽ hiển thị khi dịch vụ báo giá cung cấp dữ liệu tương ứng.</p>{error && <p className="form-error" role="alert">{error}</p>}{session?.role === 'customer' && selected.status === 'sent' && <div className="drawer-actions quote-actions"><button className="button button-teal" disabled={busy} onClick={() => void respond('accepted')}>Chấp nhận <ArrowRight size={17} /></button><button className="button button-outline" disabled={busy} onClick={() => void respond('revision_requested')}>Yêu cầu chỉnh sửa</button><button className="text-danger" disabled={busy} onClick={() => void respond('rejected')}>Từ chối báo giá</button></div>}</aside></>}
  </div>
}
