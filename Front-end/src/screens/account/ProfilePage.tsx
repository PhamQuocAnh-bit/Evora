import { useState } from 'react'
import { KeyRound, Mail, Save } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Alert, Avatar, Card, CardHeader } from '../../components/ui/Card'
import { Field, Input } from '../../components/ui/Form'
import { useToast } from '../../components/ui/Toast'
import { roleLabel } from '../../constants/roles'
import { authApi, DEV_OTP_HINT, userApi, type OtpDelivery } from '../../data/api/endpoints'
import { session } from '../../data/api/http'
import { useApi } from '../../data/api/useApi'
import { useCurrentUser, useStore } from '../../data/store'
import { date } from '../../utils/format'

export function ProfilePage() {
  const { commit } = useStore()
  const user = useCurrentUser()
  const toast = useToast()
  const [profile, setProfile] = useState({ full_name: user.full_name, phone: user.phone, title: user.title ?? '' })
  const [password, setPassword] = useState({ current: '', next: '', confirm: '' })
  // Đổi email: bước 1 nhập email mới + mật khẩu; bước 2 nhập OTP gửi tới email mới
  const [emailChange, setEmailChange] = useState<{ open: boolean; newEmail: string; password: string; pending: string | null; delivery: OtpDelivery; otp: string }>(
    { open: false, newEmail: '', password: '', pending: null, delivery: 'email', otp: '' },
  )
  const api = useApi()
  const [passwordOtp, setPasswordOtp] = useState<{ pending: boolean; otp: string; delivery: OtpDelivery }>({ pending: false, otp: '', delivery: 'email' })

  // Bước 2: nhập OTP → mật khẩu mới có hiệu lực, thiết bị khác bị đăng xuất, thiết bị này nhận token mới
  const confirmPasswordChange = async () => {
    if (!/^\d{6}$/.test(passwordOtp.otp)) { toast.error('Mã xác nhận gồm 6 chữ số'); return }
    const ok = await api.run(async () => session.setTokens(await authApi.confirmPasswordChange(passwordOtp.otp)), 'Đổi mật khẩu thành công', 'Các thiết bị khác đã được đăng xuất.')
    if (ok) {
      setPasswordOtp({ pending: false, otp: '', delivery: 'email' })
      setPassword({ current: '', next: '', confirm: '' })
    }
  }

  const requestEmailChange = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailChange.newEmail.trim())) { toast.error('Email mới không hợp lệ'); return }
    if (!emailChange.password) { toast.error('Nhập mật khẩu hiện tại để xác nhận'); return }
    let sent: Awaited<ReturnType<typeof authApi.requestEmailChange>> | null = null
    const ok = await api.run(async () => { sent = await authApi.requestEmailChange(emailChange.newEmail.trim(), emailChange.password) })
    if (ok && sent) {
      const { new_email, delivery, expires_in_minutes } = sent
      setEmailChange((s) => ({ ...s, pending: new_email, delivery, otp: '', password: '' }))
      toast.info('Đã gửi mã xác nhận', delivery === 'email' ? `Kiểm tra hộp thư ${new_email} (mã có hiệu lực ${expires_in_minutes} phút).` : DEV_OTP_HINT)
    }
  }

  const confirmEmailChange = async () => {
    if (!/^\d{6}$/.test(emailChange.otp)) { toast.error('Mã xác nhận gồm 6 chữ số'); return }
    const ok = await api.run(async () => session.setTokens(await authApi.confirmEmailChange(emailChange.otp)), 'Đã đổi email', 'Từ nay hãy đăng nhập bằng email mới.')
    if (ok) setEmailChange({ open: false, newEmail: '', password: '', pending: null, delivery: 'email', otp: '' })
  }

  const saveProfile = () => {
    if (profile.full_name.trim().length < 2) { toast.error('Họ tên không hợp lệ'); return }
    if (api.apiMode) {
      api.run(() => userApi.update(user.id, { full_name: profile.full_name.trim(), phone: profile.phone || undefined }), 'Đã cập nhật hồ sơ')
      return
    }
    commit((draft) => { const target = draft.users.find((u) => u.id === user.id); if (target) Object.assign(target, profile) })
    toast.success('Đã cập nhật hồ sơ')
  }

  const changePassword = () => {
    if (!password.current) { toast.error('Nhập mật khẩu hiện tại'); return }
    if (password.next.length < 8) { toast.error('Mật khẩu mới tối thiểu 8 ký tự'); return }
    if (password.next !== password.confirm) { toast.error('Mật khẩu xác nhận không khớp'); return }
    if (password.next === password.current) { toast.error('Mật khẩu mới phải khác mật khẩu hiện tại'); return }
    if (api.apiMode) {
      // Bước 1: máy chủ kiểm tra mật khẩu hiện tại rồi gửi OTP về email tài khoản
      api.run(async () => {
        const sent = await authApi.changePassword(password.current, password.next)
        setPasswordOtp({ pending: true, otp: '', delivery: sent.delivery })
        toast.info('Đã gửi mã xác nhận', sent.delivery === 'email' ? `Kiểm tra hộp thư ${user.email} (mã có hiệu lực ${sent.expires_in_minutes} phút).` : DEV_OTP_HINT)
      })
      return
    }
    setPassword({ current: '', next: '', confirm: '' })
    toast.success('Đổi mật khẩu thành công')
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Hồ sơ cá nhân" breadcrumbs={[{ label: user.role === 'CUSTOMER' ? 'Tổng quan' : 'Dashboard', to: user.role === 'CUSTOMER' ? '/khach-hang' : '/app' }, { label: 'Hồ sơ cá nhân' }]} />
      <Card className="mb-6 overflow-hidden">
        <div className="h-24 bg-gradient-to-r from-brand-600 to-violet-600" />
        <div className="flex flex-col gap-4 px-6 pb-6 sm:flex-row sm:items-end">
          <Avatar name={user.full_name} size="lg" className="-mt-8 size-20 text-xl ring-4" />
          <div className="flex-1">
            <p className="text-lg font-semibold text-slate-900">{user.full_name}</p>
            <p className="text-sm text-slate-500">{user.email} · tham gia {date(user.created_at)}</p>
          </div>
          <Badge tone="indigo" className="self-start sm:self-end">{roleLabel(user)}</Badge>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Thông tin cá nhân" />
          <div className="space-y-4 p-5">
            <Field label="Họ và tên">{(id) => <Input id={id} value={profile.full_name} onChange={(e) => setProfile({ ...profile, full_name: e.target.value })} />}</Field>
            <Field label="Email" hint={api.apiMode ? 'Email dùng để đăng nhập và nhận thông báo.' : 'Liên hệ quản trị viên để đổi email đăng nhập.'}>
              {(id) => (
                <div className="flex gap-2">
                  <Input id={id} value={user.email} disabled className="flex-1" />
                  {api.apiMode && !emailChange.open && <Button variant="secondary" icon={<Mail className="size-4" />} onClick={() => setEmailChange((s) => ({ ...s, open: true }))}>Đổi email</Button>}
                </div>
              )}
            </Field>
            <Field label="Số điện thoại">{(id) => <Input id={id} value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} />}</Field>
            {!api.apiMode && user.role !== 'CUSTOMER' && <Field label="Chức danh">{(id) => <Input id={id} value={profile.title} onChange={(e) => setProfile({ ...profile, title: e.target.value })} />}</Field>}
            <div className="flex justify-end"><Button icon={<Save className="size-4" />} onClick={saveProfile}>Lưu thay đổi</Button></div>
          </div>
        </Card>
        <Card>
          <CardHeader title="Đổi mật khẩu" description="Nhập mật khẩu hiện tại và mật khẩu mới, sau đó xác nhận bằng mã OTP gửi về email" />
          <div className="space-y-4 p-5">
            <Field label="Mật khẩu hiện tại">{(id) => <Input id={id} type="password" value={password.current} onChange={(e) => setPassword({ ...password, current: e.target.value })} autoComplete="current-password" />}</Field>
            <Field label="Mật khẩu mới">{(id) => <Input id={id} type="password" value={password.next} onChange={(e) => setPassword({ ...password, next: e.target.value })} autoComplete="new-password" />}</Field>
            <Field label="Xác nhận mật khẩu mới">{(id) => <Input id={id} type="password" value={password.confirm} onChange={(e) => setPassword({ ...password, confirm: e.target.value })} autoComplete="new-password" />}</Field>
            <p className="text-xs text-slate-500">Tài khoản tạo bằng Google/Facebook chưa có mật khẩu: dùng “Quên mật khẩu” ở trang đăng nhập để đặt mật khẩu.</p>
            {passwordOtp.pending ? (
              <div className="space-y-3 rounded-lg bg-slate-50 p-4">
                {passwordOtp.delivery === 'dev_file' && <Alert tone="amber">{DEV_OTP_HINT}</Alert>}
                <Field label={`Mã xác nhận đã gửi tới ${user.email}`}>
                  {(id) => (
                    <Input id={id} value={passwordOtp.otp} inputMode="numeric" autoComplete="one-time-code" placeholder="••••••"
                      onChange={(e) => setPasswordOtp((s) => ({ ...s, otp: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                      className="max-w-48 text-center text-lg font-semibold tracking-[0.4em]" />
                  )}
                </Field>
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" onClick={() => setPasswordOtp({ pending: false, otp: '', delivery: 'email' })}>Hủy</Button>
                  <Button loading={api.busy} disabled={passwordOtp.otp.length < 6} onClick={confirmPasswordChange}>Xác nhận đổi mật khẩu</Button>
                </div>
              </div>
            ) : (
              <div className="flex justify-end"><Button variant="secondary" icon={<KeyRound className="size-4" />} loading={api.busy} onClick={changePassword}>Gửi mã xác nhận</Button></div>
            )}
          </div>
        </Card>
      </div>

      {emailChange.open && (
        <Card className="mt-6">
          <CardHeader title="Đổi email đăng nhập" description="Mã xác nhận được gửi tới email MỚI; email cũ sẽ nhận thư thông báo sau khi đổi." />
          <div className="space-y-4 p-5">
            {!emailChange.pending ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Email mới">{(id) => <Input id={id} type="email" value={emailChange.newEmail} onChange={(e) => setEmailChange((s) => ({ ...s, newEmail: e.target.value }))} placeholder="ban@email.com" autoComplete="email" />}</Field>
                  <Field label="Mật khẩu hiện tại">{(id) => <Input id={id} type="password" value={emailChange.password} onChange={(e) => setEmailChange((s) => ({ ...s, password: e.target.value }))} autoComplete="current-password" />}</Field>
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" onClick={() => setEmailChange({ open: false, newEmail: '', password: '', pending: null, delivery: 'email', otp: '' })}>Hủy</Button>
                  <Button icon={<Mail className="size-4" />} loading={api.busy} onClick={requestEmailChange}>Gửi mã xác nhận</Button>
                </div>
              </>
            ) : (
              <>
                {emailChange.delivery === 'dev_file' && <Alert tone="amber">{DEV_OTP_HINT}</Alert>}
                <Field label={`Mã xác nhận đã gửi tới ${emailChange.pending}`}>
                  {(id) => (
                    <Input id={id} value={emailChange.otp} inputMode="numeric" autoComplete="one-time-code" placeholder="••••••"
                      onChange={(e) => setEmailChange((s) => ({ ...s, otp: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                      className="max-w-48 text-center text-lg font-semibold tracking-[0.4em]" />
                  )}
                </Field>
                <p className="text-xs text-slate-500">Sau khi đổi, hãy đăng nhập bằng email mới. Nút “Tiếp tục với Google/Facebook” bằng email cũ sẽ không còn vào tài khoản này.</p>
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" onClick={() => setEmailChange((s) => ({ ...s, pending: null, otp: '' }))}>Quay lại</Button>
                  <Button loading={api.busy} disabled={emailChange.otp.length < 6} onClick={confirmEmailChange}>Xác nhận đổi email</Button>
                </div>
              </>
            )}
          </div>
        </Card>
      )}
    </div>
  )
}
