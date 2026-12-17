import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { CalendarHeart, FileText, ShieldCheck } from 'lucide-react'
import { AuthLayout } from '../../components/layout/AuthLayout'
import { FacebookButton } from '../../components/portal/FacebookButton'
import { GoogleButton } from '../../components/portal/GoogleButton'
import { Alert } from '../../components/ui/Card'
import { useToast } from '../../components/ui/Toast'
import { useStore } from '../../data/store'
import type { User } from '../../types/models'
import { facebookConfigured, preloadFacebook, signInWithFacebook } from '../../utils/facebook'
import { googleConfigured, startGoogleSignIn } from '../../utils/google'

const BENEFITS = [
  { icon: CalendarHeart, text: 'Theo dõi tiến độ sự kiện của bạn mọi lúc' },
  { icon: FileText, text: 'Xem và phản hồi báo giá trực tuyến' },
  { icon: ShieldCheck, text: 'Email đã được Google/Facebook xác thực – không cần mật khẩu riêng' },
]

/** Đăng ký khách hàng bằng Google hoặc Facebook: Identity Service xác minh token với nhà cung cấp rồi tạo tài khoản */
export function RegisterPage() {
  const { loginWithFacebook, logout } = useStore()
  const navigate = useNavigate()
  const toast = useToast()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState<'google' | 'facebook' | null>(null)

  useEffect(() => { if (facebookConfigured) preloadFacebook().catch(() => undefined) }, [])

  const run = async (provider: 'google' | 'facebook', signIn: () => Promise<User>) => {
    setError('')
    setLoading(provider)
    try {
      const user = await signIn()
      if (user.role !== 'CUSTOMER') {
        logout()
        setError('Email này thuộc tài khoản nội bộ. Vui lòng đăng nhập tại Cổng nhân viên.')
        return
      }
      toast.success('Chào mừng bạn đến với Evora', 'Tài khoản khách hàng đã sẵn sàng.')
      navigate('/khach-hang', { replace: true })
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setLoading(null)
    }
  }

  const google = () => {
    if (!googleConfigured) { setError('Đăng ký bằng Google chưa được cấu hình (thiếu Google Client ID).'); return }
    // Google đưa về trang đăng nhập, ở đó tài khoản khách hàng được tạo nếu chưa có
    setLoading('google')
    startGoogleSignIn()
  }

  const facebook = () => {
    if (!facebookConfigured) { setError('Đăng ký bằng Facebook chưa được cấu hình (thiếu Facebook App ID).'); return }
    void run('facebook', async () => loginWithFacebook(await signInWithFacebook()))
  }

  return (
    <AuthLayout
      title="Tạo tài khoản khách hàng"
      description="Đăng ký nhanh bằng tài khoản Google hoặc Facebook của bạn."
      footer={<>Đã có tài khoản? <Link to="/dang-nhap" className="font-semibold text-brand-600 hover:text-brand-700">Đăng nhập</Link></>}
    >
      <div className="space-y-6">
        {error && <Alert tone="red">{error}</Alert>}
        <div className="space-y-3">
          <GoogleButton onClick={google} loading={loading === 'google'} label="Đăng ký với Google" />
          <FacebookButton onClick={facebook} loading={loading === 'facebook'} label="Đăng ký với Facebook" />
        </div>
        <ul className="space-y-3">
          {BENEFITS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-start gap-3 text-sm text-slate-600">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600"><Icon className="size-4" /></span>
              <span className="pt-1">{text}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-400">
          Bằng việc tiếp tục, bạn đồng ý với <Link to="/dieu-khoan" className="font-medium text-brand-600">Điều khoản</Link> và <Link to="/chinh-sach-bao-mat" className="font-medium text-brand-600">Chính sách bảo mật</Link> của Evora.
        </p>
      </div>
    </AuthLayout>
  )
}
