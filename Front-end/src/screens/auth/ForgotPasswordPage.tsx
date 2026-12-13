import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowLeft, Check, Lock, Mail } from 'lucide-react'
import { AuthLayout } from '../../components/layout/AuthLayout'
import { Button } from '../../components/ui/Button'
import { Alert } from '../../components/ui/Card'
import { Field, Input } from '../../components/ui/Form'
import { useToast } from '../../components/ui/Toast'
import { authApi, DEV_OTP_HINT } from '../../data/api/endpoints'
import { ApiError } from '../../data/api/http'
import { useStore } from '../../data/store'
import { cn } from '../../utils/format'

// Chế độ demo: mã OTP cố định. Chế độ API: Identity Service sinh OTP và kiểm tra khi đặt lại mật khẩu (FR-04)
const DEMO_OTP = '123456'
type Step = 'email' | 'otp' | 'reset'

export function ForgotPasswordPage() {
  const { data, apiMode } = useStore()
  const navigate = useNavigate()
  const toast = useToast()
  const [step, setStep] = useState<Step>('email')
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState(['', '', '', '', '', ''])
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const inputs = useRef<(HTMLInputElement | null)[]>([])

  useEffect(() => {
    if (countdown <= 0) return
    const timer = window.setTimeout(() => setCountdown((v) => v - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  const wait = (fn: () => void) => { setLoading(true); window.setTimeout(() => { setLoading(false); fn() }, 500) }

  const apiErrorText = (cause: unknown) => (cause instanceof Error ? cause.message : 'Đã xảy ra lỗi.')

  // Máy chủ không cho biết email có tồn tại hay không, nên luôn chuyển sang bước nhập mã
  const requestOtp = async () => {
    setLoading(true)
    try {
      const { delivery } = await authApi.forgotPassword(email.trim())
      setStep('otp')
      setCountdown(60)
      toast.info('Đã gửi mã OTP', delivery === 'email'
        ? 'Nếu email đã đăng ký, mã 6 số sẽ được gửi tới hộp thư (hiệu lực 10 phút).'
        : DEV_OTP_HINT)
    } catch (cause) {
      setError(apiErrorText(cause))
    } finally {
      setLoading(false)
    }
  }

  const sendOtp = (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (apiMode) { void requestOtp(); return }
    if (!data.users.some((user) => user.email.toLowerCase() === email.trim().toLowerCase())) {
      setError('Không tìm thấy tài khoản với email này.')
      return
    }
    wait(() => { setStep('otp'); setCountdown(60); toast.info('Đã gửi mã OTP', `Mã demo: ${DEMO_OTP}`) })
  }

  const typeOtp = (index: number, value: string) => {
    const digits = value.replace(/\D/g, '')
    if (digits.length > 1) {
      const next = digits.slice(0, 6).split('')
      setOtp([...next, ...Array(6 - next.length).fill('')])
      inputs.current[Math.min(next.length, 5)]?.focus()
      return
    }
    const next = [...otp]
    next[index] = digits
    setOtp(next)
    if (digits && index < 5) inputs.current[index + 1]?.focus()
  }

  const verify = (event: FormEvent) => {
    event.preventDefault()
    setError('')
    // Chế độ API: mã được kiểm tra cùng lúc đặt mật khẩu mới (một giao dịch ở Identity Service)
    if (apiMode) { setStep('reset'); return }
    if (otp.join('') !== DEMO_OTP) { setError('Mã OTP không chính xác hoặc đã hết hạn.'); return }
    wait(() => setStep('reset'))
  }

  const reset = (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (password.length < 8) { setError('Mật khẩu mới tối thiểu 8 ký tự.'); return }
    if (password !== confirm) { setError('Mật khẩu xác nhận không khớp.'); return }
    if (apiMode) {
      setLoading(true)
      authApi.resetPassword(email.trim(), otp.join(''), password)
        .then(() => { toast.success('Đặt lại mật khẩu thành công', 'Vui lòng đăng nhập bằng mật khẩu mới.'); navigate('/dang-nhap') })
        .catch((cause) => {
          // Mã sai/hết hạn: quay lại bước nhập mã (sai 5 lần thì phải xin mã mới)
          if (cause instanceof ApiError && cause.code === 'INVALID_OTP') { setOtp(['', '', '', '', '', '']); setStep('otp') }
          setError(apiErrorText(cause))
        })
        .finally(() => setLoading(false))
      return
    }
    wait(() => { toast.success('Đặt lại mật khẩu thành công', 'Vui lòng đăng nhập bằng mật khẩu mới.'); navigate('/dang-nhap') })
  }

  const titles: Record<Step, [string, string]> = {
    email: ['Quên mật khẩu', 'Nhập email đã đăng ký, chúng tôi sẽ gửi mã OTP để xác thực.'],
    otp: ['Nhập mã xác thực', `Mã gồm 6 chữ số đã được gửi tới ${email}.`],
    reset: ['Tạo mật khẩu mới', 'Mật khẩu mới cần khác mật khẩu cũ và tối thiểu 8 ký tự.'],
  }

  return (
    <AuthLayout
      title={titles[step][0]}
      description={titles[step][1]}
      footer={<Link to="/dang-nhap" className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900"><ArrowLeft className="size-4" /> Quay lại đăng nhập</Link>}
    >
      <ol className="mb-8 flex items-center gap-2">
        {(['email', 'otp', 'reset'] as Step[]).map((item, index) => {
          const current = ['email', 'otp', 'reset'].indexOf(step)
          return (
            <li key={item} className="flex flex-1 items-center gap-2">
              <span className={cn('flex size-6 items-center justify-center rounded-full text-xs font-semibold', index < current ? 'bg-brand-600 text-white' : index === current ? 'bg-brand-100 text-brand-700 ring-2 ring-brand-600' : 'bg-slate-100 text-slate-400')}>
                {index < current ? <Check className="size-3.5" /> : index + 1}
              </span>
              {index < 2 && <span className={cn('h-0.5 flex-1 rounded-full', index < current ? 'bg-brand-600' : 'bg-slate-200')} />}
            </li>
          )
        })}
      </ol>

      {error && <div className="mb-5"><Alert tone="red">{error}</Alert></div>}

      {step === 'email' && (
        <form onSubmit={sendOtp} className="space-y-5">
          <Field label="Email">
            {(id) => <Input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ban@congty.vn" leading={<Mail className="size-4" />} className="h-10" autoFocus />}
          </Field>
          <Button type="submit" size="lg" block loading={loading}>Gửi mã OTP</Button>
        </form>
      )}

      {step === 'otp' && (
        <form onSubmit={verify} className="space-y-6">
          <div className="flex justify-between gap-2">
            {otp.map((digit, index) => (
              <input
                key={index}
                ref={(element) => { inputs.current[index] = element }}
                value={digit}
                inputMode="numeric"
                maxLength={6}
                autoFocus={index === 0}
                aria-label={`Chữ số ${index + 1}`}
                onChange={(event) => typeOtp(index, event.target.value)}
                onKeyDown={(event) => event.key === 'Backspace' && !digit && index > 0 && inputs.current[index - 1]?.focus()}
                className="size-12 rounded-lg text-center text-lg font-semibold ring-1 ring-slate-300 outline-none focus:ring-2 focus:ring-brand-500"
              />
            ))}
          </div>
          <Button type="submit" size="lg" block loading={loading} disabled={otp.join('').length < 6}>Xác thực</Button>
          <p className="text-center text-sm text-slate-500">
            Chưa nhận được mã?{' '}
            {countdown > 0 ? <span>Gửi lại sau <b>{countdown}s</b></span> : (
              <button type="button" onClick={() => { if (apiMode) { void requestOtp(); return } setCountdown(60); toast.info('Đã gửi lại mã OTP', `Mã demo: ${DEMO_OTP}`) }} className="font-semibold text-brand-600">Gửi lại</button>
            )}
          </p>
        </form>
      )}

      {step === 'reset' && (
        <form onSubmit={reset} className="space-y-5">
          <Field label="Mật khẩu mới">
            {(id) => <Input id={id} type="password" value={password} onChange={(e) => setPassword(e.target.value)} leading={<Lock className="size-4" />} className="h-10" autoComplete="new-password" />}
          </Field>
          <Field label="Xác nhận mật khẩu mới">
            {(id) => <Input id={id} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} leading={<Lock className="size-4" />} className="h-10" autoComplete="new-password" />}
          </Field>
          <Button type="submit" size="lg" block loading={loading}>Đặt lại mật khẩu</Button>
        </form>
      )}
    </AuthLayout>
  )
}
