import { useEffect, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Field, Input, Select, Textarea } from '../../components/ui/Form'
import { Drawer } from '../../components/ui/Overlay'
import { useToast } from '../../components/ui/Toast'
import type { ApiRole } from '../../data/api/contracts'
import { userApi, type NewStaffPayload } from '../../data/api/endpoints'
import { useApi } from '../../data/api/useApi'

const blank: NewStaffPayload = { full_name: '', email: '', phone: '', date_of_birth: '', id_number: '', address: '', role_code: '', password: '' }

/** Kiểm tra giống Identity Service để báo lỗi ngay trên từng ô */
function validate(v: NewStaffPayload, confirm: string): Partial<Record<keyof NewStaffPayload | 'confirm', string>> {
  const errors: Partial<Record<keyof NewStaffPayload | 'confirm', string>> = {}
  if (v.full_name.trim().length < 2) errors.full_name = 'Nhập họ và tên'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())) errors.email = 'Email không hợp lệ'
  const phone = v.phone.replace(/[\s.-]/g, '').replace(/^\+84/, '0')
  if (!/^0\d{9}$/.test(phone)) errors.phone = 'Số điện thoại 10 chữ số, bắt đầu bằng 0'
  if (!v.date_of_birth) errors.date_of_birth = 'Chọn ngày sinh'
  else {
    const birth = new Date(v.date_of_birth)
    const adult = new Date(birth.getFullYear() + 18, birth.getMonth(), birth.getDate())
    if (adult > new Date()) errors.date_of_birth = 'Nhân viên phải đủ 18 tuổi'
  }
  if (!/^(\d{9}|\d{12})$/.test(v.id_number.replace(/\s/g, ''))) errors.id_number = 'CMND 9 số hoặc CCCD 12 số'
  if (v.address.trim().length < 5) errors.address = 'Nhập địa chỉ thường trú'
  if (!v.role_code) errors.role_code = 'Chọn chức danh'
  if (v.password.length < 8) errors.password = 'Tối thiểu 8 ký tự'
  if (confirm !== v.password) errors.confirm = 'Mật khẩu xác nhận không khớp'
  return errors
}

/** Admin tạo tài khoản nhân viên: mọi trường bắt buộc, chức danh quyết định quyền sử dụng hệ thống */
export function StaffCreateDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast()
  const api = useApi()
  const [values, setValues] = useState(blank)
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [roles, setRoles] = useState<ApiRole[]>([])

  useEffect(() => {
    if (!open) return
    setValues(blank); setConfirm(''); setSubmitted(false)
    userApi.roles().then((list) => setRoles(list.filter((role) => role.code !== 'customer'))).catch(() => toast.error('Không tải được danh sách chức danh'))
  }, [open, toast])

  const errors = submitted ? validate(values, confirm) : {}
  const set = (key: keyof NewStaffPayload) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value }))
  const selectedRole = roles.find((role) => role.code === values.role_code)

  const save = async () => {
    setSubmitted(true)
    if (Object.keys(validate(values, confirm)).length) { toast.error('Thông tin chưa đầy đủ', 'Kiểm tra các ô được đánh dấu đỏ.'); return }
    const payload = { ...values, full_name: values.full_name.trim(), email: values.email.trim().toLowerCase(), address: values.address.trim(), id_number: values.id_number.replace(/\s/g, '') }
    let code = ''
    const ok = await api.run(async () => { code = (await userApi.createStaff(payload)).profile.employee_code }, 'Đã tạo tài khoản nhân viên')
    if (ok) { toast.info(`Mã nhân viên ${code}`, `${payload.email} có thể đăng nhập ngay bằng mật khẩu vừa đặt.`); onClose() }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Thêm nhân viên"
      description="Tất cả thông tin đều bắt buộc. Chức danh quyết định các chức năng nhân viên được sử dụng."
      footer={<><Button variant="secondary" onClick={onClose}>Hủy</Button><Button loading={api.busy} onClick={save}>Tạo tài khoản</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Họ và tên" required error={errors.full_name} className="sm:col-span-2">{(id) => <Input id={id} value={values.full_name} onChange={set('full_name')} invalid={!!errors.full_name} autoComplete="off" />}</Field>
        <Field label="Ngày sinh" required error={errors.date_of_birth}>{(id) => <Input id={id} type="date" value={values.date_of_birth} onChange={set('date_of_birth')} invalid={!!errors.date_of_birth} max={new Date().toISOString().slice(0, 10)} />}</Field>
        <Field label="Số CMND / CCCD" required error={errors.id_number}>{(id) => <Input id={id} inputMode="numeric" value={values.id_number} onChange={set('id_number')} invalid={!!errors.id_number} placeholder="12 số" />}</Field>
        <Field label="Số điện thoại" required error={errors.phone}>{(id) => <Input id={id} type="tel" value={values.phone} onChange={set('phone')} invalid={!!errors.phone} placeholder="09xx xxx xxx" />}</Field>
        <Field label="Email đăng nhập" required error={errors.email}>{(id) => <Input id={id} type="email" value={values.email} onChange={set('email')} invalid={!!errors.email} autoComplete="off" />}</Field>
        <Field label="Địa chỉ" required error={errors.address} className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={values.address} onChange={set('address')} />}</Field>
        <Field label="Chức danh" required error={errors.role_code} hint={selectedRole ? `${selectedRole.authorities.length} quyền được cấp` : undefined} className="sm:col-span-2">
          {(id) => <Select id={id} value={values.role_code} onChange={set('role_code')} placeholder="Chọn chức danh" options={roles.map((role) => ({ value: role.code, label: role.name }))} />}
        </Field>
        <Field label="Mật khẩu" required error={errors.password}>
          {(id) => (
            <Input id={id} type={show ? 'text' : 'password'} value={values.password} onChange={set('password')} invalid={!!errors.password} autoComplete="new-password"
              trailing={<button type="button" onClick={() => setShow((s) => !s)} className="text-slate-500 hover:text-slate-600" aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>} />
          )}
        </Field>
        <Field label="Nhập lại mật khẩu" required error={errors.confirm}>{(id) => <Input id={id} type={show ? 'text' : 'password'} value={confirm} onChange={(e) => setConfirm(e.target.value)} invalid={!!errors.confirm} autoComplete="new-password" />}</Field>
      </div>
    </Drawer>
  )
}
