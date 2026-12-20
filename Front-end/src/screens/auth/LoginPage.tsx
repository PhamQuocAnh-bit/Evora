import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Eye, EyeOff, Lock, Mail } from 'lucide-react'
import { homePath } from '../../app/guards'
import { AuthLayout } from '../../components/layout/AuthLayout'
import { FacebookButton } from '../../components/portal/FacebookButton'
import { GoogleButton } from '../../components/portal/GoogleButton'
import { Button } from '../../components/ui/Button'
import { Alert } from '../../components/ui/Card'
import { Checkbox, Field, Input } from '../../components/ui/Form'
import { Modal } from '../../components/ui/Overlay'
import { useToast } from '../../components/ui/Toast'
import { useStore } from '../../data/store'
import type { User } from '../../types/models'
import { facebookConfigured, preloadFacebook, signInWithFacebook } from '../../utils/facebook'
import { googleConfigured, googleProfile, startGoogleSignIn, takeGoogleRedirect } from '../../utils/google'

/** Đăng nhập dành cho khách hàng (cổng khách hàng) */
export function LoginPage() {
  const { data, login, loginWithGoogle, loginWithFacebook, logout } = useStore()
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [googleDemo, setGoogleDemo] = useState(false)
  const [facebookLoading, setFacebookLoading] = useState(false)

  // Tải Facebook SDK sớm để cửa sổ đăng nhập mở ngay khi bấm (không bị chặn popup)
  useEffect(() => { if (facebookConfigured) preloadFacebook().catch(() => undefined) }, [])

  const facebook = async () => {
    setError('')
    if (!facebookConfigured) { setError('Đăng nhập Facebook chưa được cấu hình (thiếu Facebook App ID).'); return }
    setFacebookLoading(true)
    try {
      finish(await loginWithFacebook(await signInWithFacebook()), from, true)
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setFacebookLoading(false)
    }
  }

  const from = (location.state as { from?: string } | null)?.from

  // Cổng nhân viên không có nút Google/Facebook, nên tài khoản nội bộ đăng nhập bằng mạng xã hội ở đây được vào thẳng /app
  const finish = (user: User, returnTo = from, social = false) => {
    if (user.role !== 'CUSTOMER' && !social) {
      logout()
      setError('Đây là tài khoản nội bộ. Vui lòng đăng nhập tại Cổng nhân viên.')
      return
    }
    toast.success(`Chào mừng trở lại, ${user.full_name.split(' ').at(-1)}!`)
    navigate(user.role === 'CUSTOMER' && returnTo?.startsWith('/khach-hang') ? returnTo : homePath(user), { replace: true })
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (!email || !password) { setError('Vui lòng nhập email và mật khẩu.'); return }
    setLoading(true)
    try {
      finish(await login(email, password))
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setLoading(false)
    }
  }

  const google = () => {
    setError('')
    if (!googleConfigured) { setGoogleDemo(true); return }
    setGoogleLoading(true)
    startGoogleSignIn(from)
  }

  const finishGoogle = async (token: string, returnTo?: string) => {
    setGoogleLoading(true)
    try {
      finish(await loginWithGoogle(await googleProfile(token)), returnTo, true)
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setGoogleLoading(false)
    }
  }

  // Vừa quay về từ Google: đổi token lấy phiên đăng nhập (takeGoogleRedirect chỉ trả kết quả một lần)
  useEffect(() => {
    const result = takeGoogleRedirect()
    if (!result) return
    if ('error' in result) setError(result.error)
    else void finishGoogle(result.token, result.from)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const sample = data.users.find((user) => user.role === 'CUSTOMER' && user.status === 'ACTIVE')

  return (
    <AuthLayout
      title="Chào mừng trở lại"
      description="Đăng nhập để theo dõi sự kiện, báo giá và yêu cầu của bạn."
      footer={<>Chưa có tài khoản? <Link to="/dang-ky" className="font-semibold text-brand-600 hover:text-brand-700">Đăng ký miễn phí</Link></>}
    >
      <div className="space-y-3">
        <GoogleButton onClick={google} loading={googleLoading} />
        <FacebookButton onClick={facebook} loading={facebookLoading} />
      </div>

      <div className="relative my-6 text-center">
        <span className="absolute inset-x-0 top-1/2 h-px bg-slate-200" />
        <span className="relative bg-white px-3 text-xs text-slate-400">hoặc đăng nhập bằng email</span>
      </div>

      <form onSubmit={submit} className="space-y-5" noValidate>
        {!error && from?.startsWith('/khach-hang/yeu-cau/moi') && <Alert tone="amber">Vui lòng đăng nhập để gửi yêu cầu tổ chức sự kiện.</Alert>}
        {error && <Alert tone="red">{error}{error.includes('Cổng nhân viên') && <> <Link to="/noi-bo/dang-nhap" className="font-semibold underline">Đến Cổng nhân viên</Link></>}</Alert>}
        <Field label="Email">
          {(id) => <Input id={id} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ban@email.com" leading={<Mail className="size-4" />} className="h-11" />}
        </Field>
        <Field label="Mật khẩu">
          {(id) => (
            <Input
              id={id} type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••" leading={<Lock className="size-4" />} className="h-11"
              trailing={<button type="button" onClick={() => setShow((v) => !v)} className="text-slate-400 hover:text-slate-600" aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>}
            />
          )}
        </Field>
        <div className="flex items-center justify-between">
          <Checkbox label="Ghi nhớ đăng nhập" checked={remember} onChange={setRemember} />
          <Link to="/quen-mat-khau" className="text-sm font-medium text-brand-600 hover:text-brand-700">Quên mật khẩu?</Link>
        </div>
        <Button type="submit" size="lg" block loading={loading} className="bg-brand-gradient! shadow-lg shadow-fuchsia-500/20 hover:opacity-95">Đăng nhập</Button>
      </form>

      <p className="mt-6 text-center text-xs text-slate-400">Bạn là nhân viên? <Link to="/noi-bo/dang-nhap" className="font-medium text-slate-600 hover:text-slate-900">Đăng nhập Cổng nhân viên →</Link></p>

      <Modal
        open={googleDemo}
        onClose={() => setGoogleDemo(false)}
        size="sm"
        title="Đăng nhập Google chưa được cấu hình"
        description="Cần Google OAuth Client ID: chạy node scripts/setup-env.mjs ... --google-client-id <client-id>, rồi khởi động lại Identity Service và npm run dev."
        footer={<>
          <Button variant="secondary" onClick={() => setGoogleDemo(false)}>Đóng</Button>
          {sample && <Button onClick={async () => { setGoogleDemo(false); finish(await loginWithGoogle({ email: sample.email, name: sample.full_name })) }}>Dùng thử với tài khoản mẫu</Button>}
        </>}
      >
        <p className="text-sm text-slate-600">Ở chế độ demo, bạn có thể trải nghiệm luồng đăng nhập Google bằng tài khoản khách hàng mẫu <b>{sample?.email}</b>.</p>
      </Modal>
    </AuthLayout>
  )
}
