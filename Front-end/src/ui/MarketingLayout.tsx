import { useState } from 'react'
import { ArrowUpRight, Menu, X } from 'lucide-react'
import { Link, Outlet } from 'react-router'
import { Brand } from './Brand'
import { useWorkspace } from '../lib/workspace'

export function MarketingLayout() {
  const [open, setOpen] = useState(false)
  const { mode } = useWorkspace()
  const close = () => setOpen(false)
  return <div className="marketing-app">
    <header className="site-header">
      <div className="site-container site-header-inner">
        <Brand />
        <nav className={`site-nav ${open ? 'is-open' : ''}`} aria-label="Điều hướng chính">
          <a href="/#dich-vu" onClick={close}>Dịch vụ</a>
          <a href="/#du-an" onClick={close}>Dự án</a>
          <a href="/#quy-trinh" onClick={close}>Quy trình</a>
          <Link to="/theo-doi" onClick={close}>Theo dõi yêu cầu</Link>
          <Link className="mobile-nav-cta" to="/yeu-cau" onClick={close}>Gửi yêu cầu <ArrowUpRight size={17} /></Link>
        </nav>
        <div className="site-actions">
          <Link className="text-link desktop-action" to="/dang-nhap">Đăng nhập</Link>
          <Link className="button button-teal header-cta" to="/yeu-cau">Bắt đầu sự kiện <ArrowUpRight size={17} /></Link>
          <button className="icon-button menu-toggle" type="button" aria-label={open ? 'Đóng menu' : 'Mở menu'} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X size={22} /> : <Menu size={22} />}</button>
        </div>
      </div>
    </header>
    <main><Outlet /></main>
    <footer className="site-footer">
      <div className="site-container footer-grid">
        <div><Brand light /><p>Từ ý tưởng đầu tiên đến khoảnh khắc đáng nhớ.</p></div>
        <div><strong>Khám phá</strong><a href="/#dich-vu">Dịch vụ</a><a href="/#du-an">Dự án</a><Link to="/theo-doi">Theo dõi yêu cầu</Link></div>
        <div><strong>Liên hệ</strong><a href="mailto:hello@eventflow.vn">hello@eventflow.vn</a><a href="tel:19001234">1900 1234</a><span>Hà Nội · Việt Nam</span></div>
        <div className="footer-news"><strong>Bắt đầu cùng EventFlow</strong><p>Một yêu cầu rõ ràng là khởi đầu cho một sự kiện chỉn chu.</p><Link className="footer-link" to="/yeu-cau">Gửi yêu cầu <ArrowUpRight size={17} /></Link></div>
      </div>
      <div className="site-container footer-bottom"><span>© {new Date().getFullYear()} EventFlow</span><span>{mode === 'demo' ? 'Bản xem trước giao diện' : 'Hệ thống quản lý sự kiện'}</span></div>
    </footer>
  </div>
}
