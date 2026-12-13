import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, ArrowUpRight, CalendarDays, Search } from 'lucide-react'
import { Link } from 'react-router'
import { useWorkspace } from '../lib/workspace'
import { formatDate, requestLabels } from '../lib/format'
import { StatusPill } from '../ui/StatusPill'

export function TrackPage() {
  const { requests, mode, session } = useWorkspace()
  const [email, setEmail] = useState(session?.role === 'customer' ? session.email : '')
  const [submitted, setSubmitted] = useState(false)
  const results = submitted ? requests.filter((item) => item.requester_email.toLowerCase() === email.trim().toLowerCase()) : []
  const search = (event: FormEvent) => { event.preventDefault(); setSubmitted(true) }

  return <><section className="page-intro track-intro"><div className="site-container"><Link className="back-link" to="/"><ArrowLeft size={17} /> Trang chủ</Link><p className="section-eyebrow">THEO DÕI TIẾN ĐỘ</p><h1>Luôn biết sự kiện<br /><em>đang ở đâu.</em></h1><p>Thông tin yêu cầu và các bước xử lý của bạn được cập nhật tại một nơi.</p></div></section>
    <section className="track-section"><div className="site-container track-content">
      {mode === 'api' && !session?.token ? <div className="track-login"><h2>Đăng nhập để xem yêu cầu</h2><p>Thông tin yêu cầu được bảo vệ theo tài khoản khách hàng.</p><Link to="/dang-nhap" className="button button-teal">Đăng nhập <ArrowUpRight size={18} /></Link></div> : <>
        <form className="track-form" onSubmit={search}><label htmlFor="track-email">Email đã dùng khi gửi yêu cầu</label><div className="track-input-row"><div className="input-with-icon"><Search size={18} /><input id="track-email" type="email" required value={email} onChange={(e) => { setEmail(e.target.value); setSubmitted(false) }} placeholder="email@congty.vn" /></div><button type="submit" className="button button-teal">Tra cứu <ArrowUpRight size={17} /></button></div></form>
        <div className="track-results"><div className="track-results-head"><h2>{submitted ? `${results.length} yêu cầu` : 'Yêu cầu của bạn'}</h2>{mode === 'demo' && <span className="preview-note">Dữ liệu xem trước lưu trên trình duyệt này</span>}</div>
          {!submitted ? <div className="empty-state"><CalendarDays size={26} /><strong>Chưa có kết quả tra cứu</strong><span>Nhập email để xem các yêu cầu đã gửi.</span></div> : results.length === 0 ? <div className="empty-state"><Search size={26} /><strong>Không tìm thấy yêu cầu</strong><span>Kiểm tra lại email hoặc gửi một yêu cầu mới.</span><Link to="/yeu-cau" className="inline-cta">Gửi yêu cầu <ArrowUpRight size={17} /></Link></div> : <div className="track-list">{results.map((item) => <article className="track-item" key={item.id}><div><span className="record-code">{item.id}</span><h3>{item.event_type}</h3><p>{item.expected_location || 'Địa điểm đang xác nhận'} · {formatDate(item.expected_start_time)}</p></div><div className="track-item-right"><StatusPill status={item.status} label={requestLabels[item.status]} /><small>Gửi ngày {formatDate(item.created_at)}</small></div></article>)}</div>}
        </div>
      </>}
    </div></section></>
}
