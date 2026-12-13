import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { ArrowRight, Eye, EyeOff, Lock, Mail, ShieldCheck } from 'lucide-react'
import { LogoMark, Wordmark } from '../../components/layout/Logo'
import { AuroraBackground } from '../../components/portal/Visuals'
import { Button } from '../../components/ui/Button'
import { useToast } from '../../components/ui/Toast'
import { BRAND } from '../../constants/brand'
import { roleLabel, ROLE_ORDER, ROLES } from '../../constants/roles'
import { useStore } from '../../data/store'
import { cn } from '../../utils/format'

// Tài khoản nội bộ do scripts/seed-dev.mjs tạo cho môi trường phát triển (chế độ API)
const DEV_SEED_ACCOUNTS: { email: string; role: 'ADMIN' | 'MANAGER' | 'CSKH' | 'EVENT_MANAGER' | 'STAFF' }[] = [
  { email: 'admin@evora.vn', role: 'ADMIN' },
  { email: 'bao.pham@evora.vn', role: 'MANAGER' },
  { email: 'ha.tran@evora.vn', role: 'CSKH' },
  { email: 'huong.do@evora.vn', role: 'EVENT_MANAGER' },
  { email: 'mai.bui@evora.vn', role: 'STAFF' },
]

const field = 'h-11 w-full rounded-lg border-0 bg-white/5 pr-10 pl-10 text-sm text-white ring-1 ring-white/15 placeholder:text-slate-500 transition focus:bg-white/10 focus:ring-2 focus:ring-brand-400 focus:outline-none'

/** Cổng đăng nhập dành cho nhân viên nội bộ (Admin, Sales/CSKH, Quản lý, QL sự kiện, Nhân viên) */
export function StaffLoginPage() {
  const { data, login, logout, apiMode } = useStore()
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const from = (location.state as { from?: string } | null)?.from

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (!email || !password) { setError('Vui lòng nhập email và mật khẩu.'); return }
    setLoading(true)
    try {
      const user = await login(email, password)
      if (user.role === 'CUSTOMER') {
        logout()
        setError('Tài khoản khách hàng không có quyền truy cập hệ thống nội bộ.')
      } else {
        toast.success(`Xin chào, ${user.full_name}`, roleLabel(user))
        navigate(from?.startsWith('/app') ? from : '/app', { replace: true })
      }
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setLoading(false)
    }
  }

  // Gợi ý tài khoản thử nghiệm chỉ hiển thị khi chạy môi trường phát triển
  // (chế độ API: các tài khoản do scripts/seed-dev.mjs tạo, mật khẩu chung VITE_DEV_SEED_PASSWORD)
  // Chế độ API: hỏi Vite dev server tài khoản theo chế độ backend đang chạy (dev → @evora.vn, demo → @evora.test);
  // không hỏi được thì dùng danh sách seed-dev như trước
  const [served, setServed] = useState<{ mode: string; password: string; accounts: { email: string; role: string }[] } | null>(null)
  useEffect(() => {
    if (!import.meta.env.DEV || !apiMode) return
    fetch('/__dev/accounts').then((r) => (r.ok ? r.json() : null)).then(setServed).catch(() => setServed(null))
  }, [apiMode])
  const devAccounts: { email: string; role: string }[] = !import.meta.env.DEV ? [] : apiMode
    ? served?.accounts ?? DEV_SEED_ACCOUNTS
    : ROLE_ORDER.filter((role) => role !== 'CUSTOMER').map((role) => data.users.find((u) => u.role === role && u.status === 'ACTIVE')).filter((u) => !!u).map((u) => ({ email: u.email, role: u.role }))
  const devPassword = apiMode ? (served?.password ?? import.meta.env.VITE_DEV_SEED_PASSWORD ?? '') : 'demo1234'
  const roleShort = (role: string) => ROLES[role as keyof typeof ROLES]?.short ?? (role === 'ACCOUNTANT' ? 'Kế toán' : role)

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-ink-950 text-white">
      <AuroraBackground className="opacity-70" />
      <div className="absolute inset-0 bg-[linear-gradient(rgb(255_255_255/0.03)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.03)_1px,transparent_1px)] bg-[size:48px_48px]" />

      <header className="relative flex items-center justify-between px-6 py-6 sm:px-10">
        <Link to="/" className="flex items-center gap-2.5"><LogoMark /><Wordmark dark /></Link>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1 text-xs font-medium text-slate-300 ring-1 ring-white/10"><ShieldCheck className="size-3.5 text-emerald-400" /> Kết nối bảo mật</span>
      </header>

      <main className="relative flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md animate-pop-in">
          <div className="mb-8 text-center">
            <span className="inline-flex rounded-full bg-brand-500/15 px-3 py-1 text-[11px] font-semibold tracking-[0.2em] text-brand-300 uppercase ring-1 ring-brand-400/30">Cổng nhân viên</span>
            <h1 className="mt-4 font-display text-4xl font-semibold tracking-[-0.01em]">Đăng nhập hệ thống quản trị</h1>
            <p className="mt-2 text-sm text-slate-400">Dành cho Quản trị viên, Sales/CSKH, Quản lý, Quản lý sự kiện và Nhân viên.</p>
          </div>

          <form onSubmit={submit} noValidate className="space-y-5 rounded-2xl bg-white/[0.04] p-6 shadow-2xl ring-1 ring-white/10 backdrop-blur-xl sm:p-8">
            {error && <p className="rounded-lg bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300 ring-1 ring-red-500/30">{error}</p>}
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-300">Email công việc</span>
              <span className="relative block">
                <Mail className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-500" />
                <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={`ten@${BRAND.email.split('@')[1]}`} className={field} />
              </span>
            </label>
            <label className="block">
              <span className="mb-1.5 flex items-center justify-between text-sm font-medium text-slate-300">Mật khẩu <Link to="/quen-mat-khau" className="text-xs font-normal text-brand-300 hover:text-brand-200">Quên mật khẩu?</Link></span>
              <span className="relative block">
                <Lock className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-500" />
                <input type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className={field} />
                <button type="button" onClick={() => setShow((v) => !v)} className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-500 hover:text-slate-300" aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
              </span>
            </label>
            <Button type="submit" size="lg" block loading={loading} iconRight={<ArrowRight className="size-4" />} className="bg-brand-gradient! shadow-lg shadow-brand-900/40">Đăng nhập</Button>
          </form>

          {!!devAccounts.length && (
            <div className="mt-6 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10">
              <p className="text-xs text-slate-400">Môi trường phát triển · chọn nhanh tài khoản thử nghiệm:</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {devAccounts.map((user) => (
                  <button key={user.email} type="button" onClick={() => { setEmail(user.email); setPassword(devPassword) }} className={cn('rounded-full px-3 py-1 text-xs font-medium text-slate-300 ring-1 ring-white/15 transition hover:bg-white/10 hover:text-white', email === user.email && 'bg-brand-500/20 text-white ring-brand-400')}>
                    {roleShort(user.role)}
                  </button>
                ))}
              </div>
            </div>
          )}

          <p className="mt-8 text-center text-sm text-slate-500">Bạn là khách hàng? <Link to="/dang-nhap" className="font-medium text-slate-300 hover:text-white">Đăng nhập Cổng khách hàng</Link></p>
        </div>
      </main>
    </div>
  )
}
