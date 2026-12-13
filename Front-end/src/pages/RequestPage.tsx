import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, CheckCircle2, Clock3, LockKeyhole } from 'lucide-react'
import { Link } from 'react-router'
import { useWorkspace } from '../lib/workspace'
import type { NewRequest } from '../lib/types'

const emptyForm: NewRequest = {
  requester_name: '', requester_email: '', requester_phone: '', event_type: '',
  expected_start_time: '', expected_location: '', guest_count: '', expected_budget: '', special_requirements: '',
}

export function RequestPage() {
  const { createRequest, mode } = useWorkspace()
  const [form, setForm] = useState<NewRequest>(emptyForm)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [reference, setReference] = useState('')
  const update = (key: keyof NewRequest, value: string) => setForm((current) => ({ ...current, [key]: value }))

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setSending(true)
    try {
      const result = await createRequest(form)
      setReference(result.id)
      setForm(emptyForm)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không gửi được yêu cầu. Vui lòng thử lại.')
    } finally { setSending(false) }
  }

  return <>
    <section className="page-intro"><div className="site-container"><Link className="back-link" to="/"><ArrowLeft size={17} /> Trang chủ</Link><p className="section-eyebrow">BẮT ĐẦU MỘT SỰ KIỆN</p><h1>Kể chúng tôi về<br /><em>ý tưởng của bạn.</em></h1><p>Những thông tin đầu tiên giúp đội ngũ hiểu nhu cầu và chuẩn bị phương án phù hợp.</p></div></section>
    <section className="form-section"><div className="site-container request-layout">
      <aside className="request-aside"><span className="small-label">CÙNG BẠN TỪ BƯỚC ĐẦU</span><h2>Một khởi đầu<br />thật rõ ràng.</h2><p>Đội ngũ sẽ tiếp nhận nhu cầu, trao đổi thêm và đề xuất hướng triển khai theo quy mô sự kiện.</p><div className="request-aside-line"><Clock3 size={20} /><div><strong>Phản hồi có người phụ trách</strong><span>Mỗi yêu cầu đi vào quy trình tiếp nhận riêng.</span></div></div><div className="request-aside-line"><LockKeyhole size={20} /><div><strong>Thông tin được lưu riêng</strong><span>Chỉ nhân sự có quyền mới truy cập hồ sơ.</span></div></div><img src="/images/gala-dinner.jpg" alt="Không gian tiệc được chuẩn bị cho sự kiện" loading="lazy" /></aside>
      {reference ? <div className="success-panel" role="status"><div className="success-icon"><CheckCircle2 size={38} /></div><p className="section-eyebrow">ĐÃ GỬI THÀNH CÔNG</p><h2>Hẹn gặp bạn<br />ở bước tiếp theo.</h2><p>Yêu cầu <strong>{reference}</strong> đã được ghi nhận{mode === 'demo' ? ' trong bản xem trước' : ''}. Bạn có thể theo dõi bằng email đã sử dụng.</p><div className="success-actions"><Link className="button button-teal" to="/theo-doi">Theo dõi yêu cầu <ArrowUpRight size={18} /></Link><button type="button" className="text-link" onClick={() => setReference('')}>Gửi yêu cầu khác <ArrowRight size={17} /></button></div></div> :
        <form className="request-form" onSubmit={submit}><div className="form-head"><span>01 / THÔNG TIN CỦA BẠN</span><h2>Chúng tôi liên hệ với ai?</h2></div>
          <div className="form-grid"><label>Họ tên / tên công ty <b>*</b><input required value={form.requester_name} onChange={(e) => update('requester_name', e.target.value)} placeholder="Tên của bạn hoặc doanh nghiệp" /></label><label>Email <b>*</b><input type="email" required value={form.requester_email} onChange={(e) => update('requester_email', e.target.value)} placeholder="email@congty.vn" /></label><label>Số điện thoại <b>*</b><input type="tel" required pattern="[0-9+().\s-]{9,20}" title="Nhập số điện thoại hợp lệ" value={form.requester_phone} onChange={(e) => update('requester_phone', e.target.value)} placeholder="09xx xxx xxx" /></label></div>
          <div className="form-head form-head-spaced"><span>02 / THÔNG TIN SỰ KIỆN</span><h2>Điều gì sắp diễn ra?</h2></div>
          <div className="form-grid"><label>Loại sự kiện <b>*</b><select required value={form.event_type} onChange={(e) => update('event_type', e.target.value)}><option value="">Chọn loại sự kiện</option><option>Hội nghị / hội thảo</option><option>Gala dinner</option><option>Lễ khai trương</option><option>Ra mắt sản phẩm</option><option>Tiệc doanh nghiệp</option><option>Sự kiện khác</option></select></label><label>Ngày dự kiến<input type="date" min={new Date().toISOString().slice(0, 10)} value={form.expected_start_time} onChange={(e) => update('expected_start_time', e.target.value)} /></label><label>Địa điểm dự kiến<input value={form.expected_location} onChange={(e) => update('expected_location', e.target.value)} placeholder="Thành phố / địa điểm" /></label><label>Số lượng khách<input type="number" min="1" value={form.guest_count} onChange={(e) => update('guest_count', e.target.value)} placeholder="Ví dụ: 250" /></label><label>Ngân sách dự kiến (VNĐ)<input type="number" min="0" step="1000000" value={form.expected_budget} onChange={(e) => update('expected_budget', e.target.value)} placeholder="Ví dụ: 300000000" /></label><label className="form-wide">Yêu cầu thêm<textarea rows={4} value={form.special_requirements} onChange={(e) => update('special_requirements', e.target.value)} placeholder="Chia sẻ mục tiêu, chủ đề hoặc điều bạn mong đợi..." /></label></div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="form-submit"><p>Thông tin của bạn được dùng để xử lý yêu cầu tổ chức sự kiện.</p><button className="button button-teal" type="submit" disabled={sending}>{sending ? 'Đang gửi...' : 'Gửi yêu cầu'} <ArrowUpRight size={18} /></button></div>
        </form>}
    </div></section>
  </>
}
