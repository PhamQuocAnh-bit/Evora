import { useMemo, useState } from 'react'
import { KeyRound, Lock, MoreHorizontal, Pencil, Plus, Unlock, UserCheck, Users } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Badge, StatusBadge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Avatar, Card, StatCard } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { Dropdown } from '../../components/ui/Dropdown'
import { Field, Input, SearchInput, Select } from '../../components/ui/Form'
import { ConfirmDialog, Drawer } from '../../components/ui/Overlay'
import { useToast } from '../../components/ui/Toast'
import { roleLabel, ROLE_ORDER, ROLES } from '../../constants/roles'
import { USER_STATUS } from '../../constants/status'
import { authApi, DEV_OTP_HINT, userApi } from '../../data/api/endpoints'
import { useApi } from '../../data/api/useApi'
import { useCurrentUser, useStore } from '../../data/store'
import type { RoleCode, User, UserStatus } from '../../types/models'
import { date, normalize, uid } from '../../utils/format'
import { StaffCreateDrawer } from './StaffCreateDrawer'

// Vai trò giao diện → mã chức danh ở Identity Service
const ROLE_TO_API: Record<RoleCode, string> = { ADMIN: 'admin', MANAGER: 'manager', CSKH: 'cskh', EVENT_MANAGER: 'event_manager', STAFF: 'event_staff', CUSTOMER: 'customer' }

type Draft = Pick<User, 'full_name' | 'email' | 'phone' | 'role' | 'title'> & { id?: string }
const blank: Draft = { full_name: '', email: '', phone: '', role: 'STAFF', title: '' }

/** FR-05, FR-06: quản lý tài khoản và gán vai trò */
export function UsersPage() {
  const { data, commit } = useStore()
  const me = useCurrentUser()
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [editing, setEditing] = useState<Draft | null>(null)
  const [locking, setLocking] = useState<User | null>(null)
  const [creatingStaff, setCreatingStaff] = useState(false)
  const api = useApi()

  const rows = useMemo(() => {
    const q = normalize(query)
    return data.users
      .filter((u) => !role || u.role === role)
      .filter((u) => !status || u.status === status)
      .filter((u) => !q || normalize(`${u.full_name} ${u.email} ${u.phone}`).includes(q))
  }, [data.users, query, role, status])

  const save = () => {
    if (!editing) return
    if (editing.full_name.trim().length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(editing.email)) { toast.error('Thông tin chưa hợp lệ', 'Kiểm tra họ tên và email.'); return }
    if (data.users.some((u) => u.email.toLowerCase() === editing.email.toLowerCase() && u.id !== editing.id)) { toast.error('Email đã tồn tại'); return }
    if (api.apiMode) {
      if (!editing.id) { toast.info('Tài khoản mới được tạo khi người dùng đăng ký', 'Sau đó quản trị viên gán vai trò tại đây.'); return }
      const target = data.users.find((u) => u.id === editing.id)
      api.run(async () => {
        await userApi.update(editing.id!, { full_name: editing.full_name, phone: editing.phone || undefined })
        if (target && target.role !== editing.role) {
          await userApi.assignRole(editing.id!, ROLE_TO_API[editing.role])
          if (ROLE_TO_API[target.role] !== 'customer') await userApi.removeRole(editing.id!, ROLE_TO_API[target.role])
        }
      }, 'Đã cập nhật tài khoản').then((ok) => ok && setEditing(null))
      return
    }
    const id = editing.id ?? uid('u')
    commit((draft) => {
      const target = draft.users.find((u) => u.id === id)
      if (target) Object.assign(target, editing)
      else draft.users.push({ ...editing, id, status: 'ACTIVE', created_at: new Date().toISOString() })
    }, { entity_type: 'USER', entity_id: id, action: editing.id ? `Cập nhật tài khoản (vai trò ${ROLES[editing.role].label})` : 'Tạo tài khoản mới' })
    toast.success(editing.id ? 'Đã cập nhật tài khoản' : 'Đã tạo tài khoản', editing.id ? undefined : 'Mật khẩu tạm đã được gửi qua email.')
    setEditing(null)
  }

  const sendReset = async (user: User) => {
    if (!api.apiMode) { toast.info('Đã gửi email đặt lại mật khẩu', user.email); return }
    try {
      const { delivery } = await authApi.forgotPassword(user.email)
      toast.success('Đã gửi mã đặt lại mật khẩu', delivery === 'email' ? user.email : DEV_OTP_HINT)
    } catch (error) {
      toast.error('Chưa gửi được mã', (error as Error).message)
    }
  }

  const setUserStatus = (user: User, next: UserStatus) => {
    if (api.apiMode) {
      api.run(() => userApi.setStatus(user.id, next.toLowerCase() as 'active' | 'inactive' | 'locked'), next === 'LOCKED' ? 'Đã khóa tài khoản' : 'Đã kích hoạt tài khoản', user.email)
      return
    }
    commit((draft) => { const target = draft.users.find((u) => u.id === user.id); if (target) target.status = next },
      { entity_type: 'USER', entity_id: user.id, action: next === 'LOCKED' ? 'Khóa tài khoản' : 'Mở khóa tài khoản', from_status: user.status, to_status: next })
    toast.success(next === 'LOCKED' ? 'Đã khóa tài khoản' : 'Đã kích hoạt tài khoản', user.email)
  }

  return (
    <>
      <PageHeader
        title="Tài khoản người dùng"
        description="Tạo, cập nhật, khóa hoặc mở khóa tài khoản và gán vai trò truy cập."
        breadcrumbs={[{ label: 'Quản trị' }, { label: 'Tài khoản' }]}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => (api.apiMode ? setCreatingStaff(true) : setEditing(blank))}>Thêm nhân viên</Button>}
      />

      <div className="mb-6 stat-grid sm:grid-cols-3">
        <StatCard label="Tổng tài khoản" value={data.users.length} icon={<Users className="size-5" />} />
        <StatCard label="Đang hoạt động" value={data.users.filter((u) => u.status === 'ACTIVE').length} icon={<UserCheck className="size-5" />} tone="green" />
        <StatCard label="Bị khóa / chưa kích hoạt" value={data.users.filter((u) => u.status !== 'ACTIVE').length} icon={<Lock className="size-5" />} tone="red" />
      </div>

      <Card>
        <div className="flex flex-col gap-2 border-b border-slate-100 p-4 sm:flex-row sm:items-center">
          <SearchInput value={query} onChange={setQuery} placeholder="Tìm tên, email, số điện thoại..." />
          <div className="sm:w-48"><Select value={role} onChange={(e) => setRole(e.target.value)} placeholder="Tất cả vai trò" aria-label="Lọc: tất cả vai trò" options={ROLE_ORDER.map((r) => ({ value: r, label: ROLES[r].label }))} /></div>
          <div className="sm:w-44"><Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Mọi trạng thái" aria-label="Lọc: mọi trạng thái" options={Object.entries(USER_STATUS).map(([v, m]) => ({ value: v, label: m.label }))} /></div>
        </div>
        <DataTable rows={rows} rowKey={(r) => r.id} empty={{ title: 'Không tìm thấy tài khoản' }} columns={[
          { key: 'name', header: 'Người dùng', sort: (r) => r.full_name, cell: (r) => (
            <div className="flex items-center gap-3"><Avatar name={r.full_name} size="sm" /><div className="min-w-0"><p className="truncate font-medium text-slate-900">{r.full_name}{r.id === me.id && <span className="ml-1.5 text-xs font-normal text-slate-500">(bạn)</span>}</p><p className="truncate text-xs text-slate-500">{r.email}</p></div></div>
          ) },
          { key: 'role', header: 'Vai trò', sort: (r) => r.role, cell: (r) => <Badge tone={r.role === 'ADMIN' ? 'red' : r.role === 'CUSTOMER' ? 'gray' : 'indigo'} dot={false}>{roleLabel(r)}</Badge> },
          { key: 'phone', header: 'Điện thoại', cell: (r) => <span className="text-slate-600">{r.phone}</span>, hideOnMobile: true },
          { key: 'created', header: 'Ngày tạo', sort: (r) => r.created_at, cell: (r) => <span className="text-xs text-slate-500">{date(r.created_at)}</span>, hideOnMobile: true },
          { key: 'status', header: 'Trạng thái', cell: (r) => <StatusBadge map={USER_STATUS} value={r.status} /> },
          { key: 'actions', header: '', align: 'right', cell: (r) => r.id !== me.id && (
            <Dropdown width="w-48" trigger={({ toggle }) => <button onClick={toggle} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700" aria-label="Thao tác"><MoreHorizontal className="size-4" /></button>} items={[
              { label: 'Chỉnh sửa', icon: <Pencil />, onClick: () => setEditing({ id: r.id, full_name: r.full_name, email: r.email, phone: r.phone, role: r.role, title: r.title }) },
              { label: 'Gửi mã đặt lại mật khẩu', icon: <KeyRound />, onClick: () => void sendReset(r) },
              'divider',
              r.status === 'LOCKED' || r.status === 'INACTIVE'
                ? { label: 'Kích hoạt / mở khóa', icon: <Unlock />, onClick: () => setUserStatus(r, 'ACTIVE') }
                : { label: 'Khóa tài khoản', icon: <Lock />, danger: true, onClick: () => setLocking(r) },
            ]} />
          ) },
        ]} />
      </Card>

      <Drawer open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? 'Cập nhật tài khoản' : 'Thêm tài khoản'} footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Hủy</Button><Button onClick={save}>Lưu</Button></>}>
        {editing && (
          <div className="grid gap-4">
            <Field label="Họ và tên" required>{(id) => <Input id={id} value={editing.full_name} onChange={(e) => setEditing({ ...editing, full_name: e.target.value })} />}</Field>
            <Field label="Email đăng nhập" required hint={api.apiMode ? 'Chủ tài khoản tự đổi email ở trang Hồ sơ cá nhân.' : undefined}>{(id) => <Input id={id} type="email" disabled={api.apiMode} value={editing.email} onChange={(e) => setEditing({ ...editing, email: e.target.value })} />}</Field>
            <Field label="Số điện thoại">{(id) => <Input id={id} value={editing.phone} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} />}</Field>
            {!api.apiMode && <Field label="Chức danh">{(id) => <Input id={id} value={editing.title ?? ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />}</Field>}
            <div>
              <p className="mb-2 text-sm font-medium text-slate-700">Vai trò <span className="text-red-500">*</span></p>
              <div className="space-y-2">
                {ROLE_ORDER.map((code) => (
                  <label key={code} className={`flex cursor-pointer gap-3 rounded-lg border p-3 transition ${editing.role === code ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-slate-300'}`}>
                    <input type="radio" name="role" checked={editing.role === code} onChange={() => setEditing({ ...editing, role: code as RoleCode })} className="mt-0.5 accent-brand-600" />
                    <span><span className="block text-sm font-medium text-slate-900">{ROLES[code].label}</span><span className="block text-xs text-slate-500">{ROLES[code].description}</span></span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      <StaffCreateDrawer open={creatingStaff} onClose={() => setCreatingStaff(false)} />

      <ConfirmDialog open={!!locking} onClose={() => setLocking(null)} onConfirm={() => locking && setUserStatus(locking, 'LOCKED')} tone="danger" title="Khóa tài khoản?" message={<>Người dùng <b>{locking?.full_name}</b> sẽ không thể đăng nhập cho tới khi được mở khóa.</>} confirmLabel="Khóa tài khoản" />
    </>
  )
}
