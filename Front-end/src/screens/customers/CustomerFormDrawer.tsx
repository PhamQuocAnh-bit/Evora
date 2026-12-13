import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Field, Input, Segmented, Textarea } from '../../components/ui/Form'
import { Drawer } from '../../components/ui/Overlay'
import { useToast } from '../../components/ui/Toast'
import type { ApiCustomer } from '../../data/api/contracts'
import { authApi, userApi, type CustomerPayload } from '../../data/api/endpoints'

type Values = Record<'email' | 'full_name' | 'phone' | 'company_name' | 'address' | 'note', string> & { customer_type: 'individual' | 'company' }
const blank: Values = { email: '', full_name: '', phone: '', customer_type: 'individual', company_name: '', address: '', note: '' }

function validate(v: Values, creating: boolean) {
  const errors: Partial<Record<keyof Values, string>> = {}
  if (v.full_name.trim().length < 2) errors.full_name = 'Nhập họ tên người liên hệ.'
  if (creating && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())) errors.email = 'Email không đúng định dạng.'
  if (!/^0\d{9}$/.test(v.phone.replace(/[\s.-]/g, '').replace(/^\+84/, '0'))) errors.phone = 'Số điện thoại gồm 10 chữ số, bắt đầu bằng 0.'
  if (v.customer_type === 'company' && !v.company_name.trim()) errors.company_name = 'Nhập tên công ty.'
  return errors
}

/** Nhân viên lập hoặc sửa hồ sơ khách hàng. Khách tự đặt mật khẩu bằng mã gửi về email. */
export function CustomerFormDrawer({ open, customer, onClose, onSaved }: { open: boolean; customer: ApiCustomer | null; onClose: () => void; onSaved: (customer: ApiCustomer) => void }) {
  const toast = useToast()
  const [values, setValues] = useState(blank)
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setSubmitted(false)
    setValues(customer ? { email: customer.email, full_name: customer.full_name, phone: customer.phone ?? '', customer_type: customer.customer_type, company_name: customer.company_name ?? '', address: customer.address ?? '', note: customer.note ?? '' } : blank)
  }, [open, customer])

  const errors = submitted ? validate(values, !customer) : {}
  const set = (key: keyof Values) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value }))

  const save = async () => {
    setSubmitted(true)
    if (Object.keys(validate(values, !customer)).length) return
    const company = values.customer_type === 'company'
    const payload: CustomerPayload = {
      full_name: values.full_name.trim(), phone: values.phone.replace(/[\s.-]/g, ''), customer_type: values.customer_type,
      company_name: company ? values.company_name.trim() : undefined, address: values.address.trim() || undefined, note: values.note.trim() || undefined,
    }
    setBusy(true)
    try {
      if (customer) {
        onSaved(await userApi.updateCustomer(customer.id, payload))
        toast.success('Đã cập nhật khách hàng', payload.full_name)
      } else {
        const email = values.email.trim().toLowerCase()
        const created = await userApi.createCustomer({ ...payload, email })
        onSaved(created)
        // Tài khoản mới chưa có mật khẩu dùng được: gửi mã để khách tự đặt
        const sent = await authApi.forgotPassword(email).then(() => true, () => false)
        toast.success('Đã tạo khách hàng', sent ? `Mã đặt mật khẩu được gửi tới ${email}.` : 'Chưa gửi được mã đặt mật khẩu. Khách có thể dùng “Quên mật khẩu” để nhận mã.')
      }
      onClose()
    } catch (error) {
      toast.error('Chưa lưu được khách hàng', (error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer open={open} onClose={onClose} title={customer ? 'Sửa thông tin khách hàng' : 'Thêm khách hàng'} description={customer ? customer.email : 'Dùng khi khách liên hệ qua điện thoại hoặc gặp trực tiếp.'}
      footer={<><Button variant="secondary" onClick={onClose}>Hủy</Button><Button loading={busy} onClick={save}>{customer ? 'Lưu thay đổi' : 'Tạo khách hàng'}</Button></>}>
      <div className="space-y-4">
        <Segmented value={values.customer_type} onChange={(customer_type) => setValues((v) => ({ ...v, customer_type }))} options={[{ value: 'individual', label: 'Cá nhân' }, { value: 'company', label: 'Doanh nghiệp' }]} />
        {values.customer_type === 'company' && <Field label="Tên công ty" required error={errors.company_name}>{(id) => <Input id={id} value={values.company_name} onChange={set('company_name')} invalid={!!errors.company_name} autoComplete="organization" />}</Field>}
        <Field label="Họ tên người liên hệ" required error={errors.full_name}>{(id) => <Input id={id} value={values.full_name} onChange={set('full_name')} invalid={!!errors.full_name} autoComplete="name" />}</Field>
        {!customer && <Field label="Email" required error={errors.email} hint="Khách dùng email này để đăng nhập và nhận báo giá.">{(id) => <Input id={id} type="email" value={values.email} onChange={set('email')} invalid={!!errors.email} autoComplete="email" />}</Field>}
        <Field label="Số điện thoại" required error={errors.phone}>{(id) => <Input id={id} type="tel" value={values.phone} onChange={set('phone')} invalid={!!errors.phone} autoComplete="tel" />}</Field>
        <Field label="Địa chỉ">{(id) => <Input id={id} value={values.address} onChange={set('address')} autoComplete="street-address" />}</Field>
        <Field label="Ghi chú nội bộ" hint="Khách hàng không thấy nội dung này.">{(id) => <Textarea id={id} value={values.note} onChange={set('note')} />}</Field>
      </div>
    </Drawer>
  )
}
