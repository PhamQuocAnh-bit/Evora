import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, ArrowUpRight, LockKeyhole } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { roleLabels } from '../lib/format'
import type { Role } from '../lib/types'
import { useWorkspace } from '../lib/workspace'

const demoRoles: Role[] = ['event_manager', 'sales', 'cskh', 'event_staff', 'admin', 'customer']

export function SignInPage() {
  const { mode, signIn } = useWorkspace()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>('event_manager')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setPending(true); setError('')
    try { await signIn(email, password, role); navigate('/app') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không thể đăng nhập.') }
    finally { setPending(false) }
  }

  return <section className="login-section"><div className="login-photo"><img src="/images/venue-hero.jpg" alt="Không gian hội nghị được chuẩn bị cho sự kiện" /><div><span>EVENTFLOW OPERATIONS</span><p>Thấy toàn cảnh.<br />Chăm từng chi tiết.</p></div></div><div className="login-content"><Link className="back-link" to="/"><ArrowLeft size={17} /> Trang chủ</Link><div className="login-form-wrap"><span className="login-icon"><LockKeyhole size={22} /></span><p className="section-eyebrow">KHÔNG GIAN LÀM VIỆC</p><h1>Chào mừng<br />trở lại.</h1><p className="login-subtitle">Quản lý yêu cầu, sự kiện và công việc trong một không gian thống nhất.</p><form onSubmit={submit} className="login-form">
      {mode === 'api' && <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email@congty.vn" /></label>}
      {mode === 'api' ? <label>Mật khẩu<input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" /></label> : <label>Vai trò xem trước<select value={role} onChange={(e) => setRole(e.target.value as Role)}>{demoRoles.map((value) => <option key={value} value={value}>{roleLabels[value]}</option>)}</select></label>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-teal login-submit" type="submit" disabled={pending}>{pending ? 'Đang đăng nhập...' : mode === 'demo' ? 'Vào bản xem trước' : 'Đăng nhập'} <ArrowUpRight size={18} /></button>
    </form>{mode === 'demo' && <p className="demo-disclaimer">Bản xem trước dùng dữ liệu mẫu. Phân quyền thật được xác thực bởi backend khi chuyển sang chế độ API.</p>}</div></div></section>
}
