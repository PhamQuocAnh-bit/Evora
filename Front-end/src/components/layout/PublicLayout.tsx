import { Suspense, useEffect, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router'
import { Mail, MapPin, Menu, Phone, X } from 'lucide-react'
import { homePath } from '../../app/guards'
import { useStore } from '../../data/store'
import { cn } from '../../utils/format'
import { ButtonLink } from '../ui/Button'
import { Logo } from './Logo'
import { FullPageLoader } from './PageSkeleton'

const links = [
  { to: '/#dich-vu', label: 'Dịch vụ' },
  { to: '/#quy-trinh', label: 'Quy trình' },
  { to: '/#du-an', label: 'Dự án' },
  { to: '/#lien-he', label: 'Liên hệ' },
]

export function PublicLayout() {
  const { user } = useStore()
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const location = useLocation()

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    setOpen(false)
    if (location.hash) {
      window.setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }), 40)
    } else window.scrollTo({ top: 0 })
  }, [location.pathname, location.hash])

  // Trang chủ dùng tông tối: thanh menu tối theo, không có dải trắng phía trên hero
  const dark = location.pathname === '/'
  return (
    <div className={cn('min-h-screen', dark ? 'bg-ink-950' : 'bg-white')}>
      <header className={cn('sticky top-0 z-30 transition-all', dark
        ? (scrolled ? 'border-b border-white/10 bg-ink-950/80 backdrop-blur-md' : 'bg-ink-950')
        : (scrolled ? 'border-b border-slate-200 bg-white/90 backdrop-blur-md' : 'bg-white'))}>
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Logo dark={dark} />
          <nav className="hidden items-center gap-8 md:flex" aria-label="Điều hướng website">
            {links.map((link) => (
              <Link key={link.to} to={link.to} className={cn('text-sm font-medium transition', dark ? 'text-white/70 hover:text-white' : 'text-slate-600 hover:text-slate-900')}>{link.label}</Link>
            ))}
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            {user ? (
              <ButtonLink to={homePath(user)}>{user.role === 'CUSTOMER' ? 'Sự kiện của tôi' : 'Vào hệ thống'}</ButtonLink>
            ) : (
              <>
                <ButtonLink to="/dang-nhap" variant="ghost" className={dark ? 'text-white! hover:bg-white/10!' : undefined}>Đăng nhập</ButtonLink>
                <ButtonLink to="/gui-yeu-cau">Gửi yêu cầu</ButtonLink>
              </>
            )}
          </div>
          <button onClick={() => setOpen((value) => !value)} className={cn('rounded-lg p-2 md:hidden', dark ? 'text-white/80 hover:bg-white/10' : 'text-slate-600 hover:bg-slate-100')} aria-label="Menu">
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
        {open && (
          <div className="animate-fade-in border-t border-slate-100 bg-white px-4 pt-2 pb-4 md:hidden">
            {links.map((link) => (
              <Link key={link.to} to={link.to} className="block rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">{link.label}</Link>
            ))}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <ButtonLink to={user ? homePath(user) : '/dang-nhap'} variant="secondary" block>{user ? 'Tài khoản của tôi' : 'Đăng nhập'}</ButtonLink>
              <ButtonLink to="/gui-yeu-cau" block>Gửi yêu cầu</ButtonLink>
            </div>
          </div>
        )}
      </header>

      <Suspense fallback={<FullPageLoader />}>
        <Outlet />
      </Suspense>

      <footer id="lien-he" className="border-t border-slate-200 bg-slate-950 text-slate-400">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-4 lg:px-8">
          <div className="md:col-span-2">
            <Logo dark />
            <p className="mt-4 max-w-sm text-sm leading-relaxed">
              Nền tảng quản lý quy trình tổ chức sự kiện từ lúc tiếp nhận yêu cầu, báo giá, lập kế hoạch đến vận hành và tổng kết.
            </p>
          </div>
          <div>
            <p className="text-sm font-semibold text-white">Liên hệ</p>
            <ul className="mt-4 space-y-3 text-sm">
              <li className="flex items-center gap-2"><Phone className="size-4" /> 1900 6868</li>
              <li className="flex items-center gap-2"><Mail className="size-4" /> hello@evora.vn</li>
              <li className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0" /> 122 Hoàng Quốc Việt, Cầu Giấy, Hà Nội</li>
            </ul>
          </div>
          <div>
            <p className="text-sm font-semibold text-white">Khách hàng</p>
            <ul className="mt-4 space-y-3 text-sm">
              <li><Link to="/gui-yeu-cau" className="hover:text-white">Gửi yêu cầu tổ chức</Link></li>
              <li><Link to="/dang-ky" className="hover:text-white">Tạo tài khoản</Link></li>
              <li><Link to="/dang-nhap" className="hover:text-white">Theo dõi sự kiện</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/5 py-5 text-center text-xs">© {new Date().getFullYear()} Evora. Đồ án tốt nghiệp – PTIT. · <Link to="/chinh-sach-bao-mat" className="hover:text-white">Chính sách bảo mật</Link> · <Link to="/dieu-khoan" className="hover:text-white">Điều khoản</Link></div>
      </footer>
    </div>
  )
}
