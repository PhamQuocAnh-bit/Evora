import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Lock, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Button } from '../../components/ui/Button'
import { Card, CardHeader } from '../../components/ui/Card'
import { Field, Input, Select, Textarea } from '../../components/ui/Form'
import { ConfirmDialog, Modal } from '../../components/ui/Overlay'
import { useToast } from '../../components/ui/Toast'
import type { ApiAuthority, ApiRole } from '../../data/api/contracts'
import { userApi } from '../../data/api/endpoints'
import { cn, normalize } from '../../utils/format'
import { useIsPhone } from '../../utils/useIsPhone'

const MODULES: Record<string, string> = {
  system: 'Quản trị hệ thống',
  customer: 'Khách hàng',
  request: 'Yêu cầu sự kiện',
  quotation: 'Báo giá',
  event: 'Sự kiện & công việc',
  account: 'Tài khoản cá nhân',
}
// Chức danh hệ thống: không xoá được (dữ liệu và luồng nghiệp vụ dựa vào chúng)
const SYSTEM_ROLES = ['admin', 'manager', 'cskh', 'sales', 'event_manager', 'event_staff', 'accountant', 'customer']

/** "Trưởng phòng Kế hoạch" → "truong_phong_ke_hoach" */
const toCode = (name: string) => normalize(name).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50)

/** Quản lý chức danh và quyền (chế độ API): tick để cấp / thu hồi quyền của chức danh, thêm chức danh mới */
export function PermissionMatrix() {
  const toast = useToast()
  const [roles, setRoles] = useState<ApiRole[]>([])
  const [authorities, setAuthorities] = useState<ApiAuthority[]>([])
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState<string | null>(null)
  const [creating, setCreating] = useState<{ name: string; code: string; description: string; codeEdited: boolean } | null>(null)
  const [deleting, setDeleting] = useState<ApiRole | null>(null)
  // Điện thoại: mỗi lần chỉ hiện quyền của một chức danh để ô tích luôn nằm trong màn hình
  const phone = useIsPhone()
  const [picked, setPicked] = useState('')
  const single = roles.find((role) => role.code === picked) ?? roles.find((role) => role.code !== 'admin') ?? roles[0]
  const columns = phone && single ? [single] : roles

  const load = useCallback(async () => {
    try {
      const [roleList, authorityList] = await Promise.all([userApi.roles(), userApi.authorities()])
      // Quản trị viên đầu tiên, khách hàng cuối cùng, còn lại theo tên
      const rank = (code: string) => (code === 'admin' ? 0 : code === 'customer' ? 2 : 1)
      setRoles(roleList.sort((a, b) => rank(a.code) - rank(b.code) || a.name.localeCompare(b.name, 'vi')))
      setAuthorities(authorityList)
    } catch (error) {
      toast.error('Không tải được phân quyền', (error as Error).message)
    } finally {
      setLoading(false)
    }
  }, [toast])
  useEffect(() => { void load() }, [load])

  const groups = useMemo(() => {
    const map = new Map<string, ApiAuthority[]>()
    for (const authority of authorities) map.set(authority.module, [...(map.get(authority.module) ?? []), authority])
    return [...map.entries()]
  }, [authorities])

  const toggle = async (role: ApiRole, authority: ApiAuthority) => {
    const key = `${role.code}:${authority.code}`
    const granted = role.authorities.includes(authority.code)
    setPending(key)
    try {
      if (granted) await userApi.revoke(role.code, authority.code)
      else await userApi.grant(role.code, authority.code)
      setRoles((list) => list.map((r) => (r.code !== role.code ? r : {
        ...r, authorities: granted ? r.authorities.filter((a) => a !== authority.code) : [...r.authorities, authority.code],
      })))
      toast.success(granted ? 'Đã thu hồi quyền' : 'Đã cấp quyền', `${role.name} · ${authority.name}. Áp dụng khi nhân viên đăng nhập lại (tối đa 15 phút).`)
    } catch (error) {
      toast.error('Không thực hiện được', (error as Error).message)
    } finally {
      setPending(null)
    }
  }

  const createRole = async () => {
    if (!creating) return
    const name = creating.name.trim()
    const code = creating.code || toCode(name)
    if (name.length < 2 || !code) { toast.error('Nhập tên chức danh'); return }
    if (roles.some((role) => role.code === code)) { toast.error('Mã chức danh đã tồn tại', code); return }
    try {
      await userApi.createRole({ name, code, description: creating.description.trim() || undefined })
      toast.success('Đã thêm chức danh', `Tick các quyền cho "${name}" trong bảng bên dưới.`)
      setCreating(null)
      await load()
    } catch (error) {
      toast.error('Không thêm được chức danh', (error as Error).message)
    }
  }

  const deleteRole = async (role: ApiRole) => {
    try {
      await userApi.deleteRole(role.code)
      toast.success('Đã xoá chức danh', role.name)
      await load()
    } catch (error) {
      toast.error('Không xoá được chức danh', 'Chức danh vẫn đang được gán cho người dùng. Hãy đổi chức danh của họ trước.')
    }
  }

  return (
    <>
      <PageHeader
        title="Chức danh & phân quyền"
        description="Mỗi chức danh được cấp một nhóm quyền. Nhân viên chỉ thấy và dùng được chức năng thuộc quyền của chức danh mình."
        breadcrumbs={[{ label: 'Quản trị' }, { label: 'Chức danh & phân quyền' }]}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setCreating({ name: '', code: '', description: '', codeEdited: false })}>Thêm chức danh</Button>}
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        {roles.map((role) => (
          <Card key={role.code} className="flex items-start gap-3 p-4">
            <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg', role.code === 'admin' ? 'bg-red-50 text-red-600' : 'bg-brand-50 text-brand-600')}><ShieldCheck className="size-5" /></span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-slate-900">{role.name}</p>
              <p className="font-mono text-[11px] text-slate-500">{role.code}</p>
              <p className="mt-1 text-xs text-slate-500">{role.code === 'admin' ? 'Toàn quyền' : `${role.authorities.length} quyền`}</p>
            </div>
            {!SYSTEM_ROLES.includes(role.code) && (
              <button onClick={() => setDeleting(role)} className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600" aria-label={`Xoá chức danh ${role.name}`}><Trash2 className="size-4" /></button>
            )}
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title="Ma trận phân quyền" description="Bấm vào ô để cấp hoặc thu hồi quyền. Máy chủ kiểm tra quyền ở mọi API, không chỉ ẩn menu." />
        {loading ? <p className="p-6 text-sm text-slate-500">Đang tải…</p> : (
          <div className="scrollbar-thin overflow-x-auto">
            {phone && single && (
              <div className="border-b border-slate-100 px-5 py-3">
                <Field label="Chức danh">{(id) => <Select id={id} value={single.code} onChange={(e) => setPicked(e.target.value)} options={roles.map((role) => ({ value: role.code, label: role.name }))} />}</Field>
              </div>
            )}
            <table className="w-full text-sm" style={phone ? undefined : { minWidth: 320 + roles.length * 110 }}>
              <thead className="bg-slate-50">
                <tr>
                  <th className="sticky left-0 z-10 bg-slate-50 px-5 py-3 text-left text-xs font-semibold tracking-wide text-slate-500 uppercase">Chức năng</th>
                  {columns.map((role) => <th key={role.code} className="px-2 py-3 text-center text-xs font-semibold text-slate-600">{role.name}</th>)}
                </tr>
              </thead>
              {groups.map(([module, items]) => (
                <tbody key={module} className="divide-y divide-slate-100">
                  <tr><td colSpan={columns.length + 1} className="bg-slate-50/60 px-5 py-2 text-xs font-semibold text-brand-700">{MODULES[module] ?? module}</td></tr>
                  {items.map((authority) => (
                    <tr key={authority.code} className="hover:bg-slate-50/60">
                      <td className="sticky left-0 z-10 bg-white px-5 py-3">
                        <p className="text-slate-800">{authority.name}</p>
                        {authority.description && <p className="mt-0.5 max-w-xs text-xs text-slate-500">{authority.description}</p>}
                      </td>
                      {columns.map((role) => {
                        const granted = role.code === 'admin' || role.authorities.includes(authority.code)
                        const locked = role.code === 'admin'
                        const busy = pending === `${role.code}:${authority.code}`
                        return (
                          <td key={role.code} className="px-2 py-3 text-center">
                            <button
                              type="button"
                              disabled={locked || pending !== null}
                              onClick={() => toggle(role, authority)}
                              title={locked ? 'Quản trị viên luôn có toàn quyền' : granted ? 'Bấm để thu hồi quyền' : 'Bấm để cấp quyền'}
                              aria-pressed={granted}
                              aria-label={`${granted ? 'Thu hồi' : 'Cấp'} quyền ${authority.name} cho ${role.name}`}
                              className={cn(
                                'inline-flex size-9 items-center sm:size-7 justify-center rounded-md border transition',
                                granted ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-300 bg-white text-transparent hover:border-brand-400',
                                locked && 'cursor-not-allowed border-slate-300 bg-slate-200 text-slate-500',
                                busy && 'animate-pulse',
                              )}
                            >
                              {locked ? <Lock className="size-3.5" /> : <Check className="size-4" />}
                            </button>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={!!creating}
        onClose={() => setCreating(null)}
        title="Thêm chức danh"
        description="Sau khi thêm, tick các quyền cho chức danh trong ma trận phân quyền."
        footer={<><Button variant="secondary" onClick={() => setCreating(null)}>Hủy</Button><Button onClick={createRole}>Thêm chức danh</Button></>}
      >
        {creating && (
          <div className="space-y-4">
            <Field label="Tên chức danh" required>{(id) => <Input id={id} value={creating.name} placeholder="vd. Trưởng phòng Kế hoạch" onChange={(e) => setCreating({ ...creating, name: e.target.value, code: creating.codeEdited ? creating.code : toCode(e.target.value) })} />}</Field>
            <Field label="Mã chức danh" hint="Chữ thường không dấu, dùng nội bộ">{(id) => <Input id={id} value={creating.code} className="font-mono" onChange={(e) => setCreating({ ...creating, code: toCode(e.target.value), codeEdited: true })} />}</Field>
            <Field label="Mô tả">{(id) => <Textarea id={id} rows={2} value={creating.description} onChange={(e) => setCreating({ ...creating, description: e.target.value })} />}</Field>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && deleteRole(deleting)}
        tone="danger"
        title="Xoá chức danh?"
        message={<>Chức danh <b>{deleting?.name}</b> sẽ bị xoá. Chỉ xoá được khi không còn người dùng nào giữ chức danh này.</>}
        confirmLabel="Xoá chức danh"
      />
    </>
  )
}
