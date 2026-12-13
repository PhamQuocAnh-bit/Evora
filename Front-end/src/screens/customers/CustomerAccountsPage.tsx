import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Lock, Mail, Pencil, Phone, Plus, Unlock, UserCheck, UserX, Users } from 'lucide-react'
import { can, PERM } from '../../app/permissions'
import { PageHeader } from '../../components/layout/PageHeader'
import { Badge, StatusBadge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Avatar, Card, DescriptionList, StatCard } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { SearchInput, Segmented } from '../../components/ui/Form'
import { ConfirmDialog, Drawer } from '../../components/ui/Overlay'
import { ServerPager } from '../../components/ui/ServerPager'
import { useToast } from '../../components/ui/Toast'
import { REQUEST_STATUS } from '../../constants/status'
import type { ApiCustomer, ApiCustomerPage } from '../../data/api/contracts'
import { userApi } from '../../data/api/endpoints'
import { useCurrentUser, useStore } from '../../data/store'
import { date, dateTime } from '../../utils/format'
import { CustomerFormDrawer } from './CustomerFormDrawer'

const PAGE_SIZE = 20
const STATUS_MAP = {
  ACTIVE: { label: 'Đang hoạt động', tone: 'green' },
  LOCKED: { label: 'Đã khóa', tone: 'red' },
  INACTIVE: { label: 'Chưa kích hoạt', tone: 'gray' },
} as const
const PROVIDER = { password: 'Email', google: 'Google', facebook: 'Facebook' } as const

type StatusFilter = 'all' | 'active' | 'locked'

/** Quản lý thông tin khách hàng (chế độ API): tài khoản khách lấy từ database, tìm kiếm/phân trang ở máy chủ, khóa/mở tài khoản */
export function CustomerAccountsPage() {
  const me = useCurrentUser()
  const { data } = useStore()
  const toast = useToast()
  const navigate = useNavigate()
  const canLock = can(me, PERM.CUSTOMER_LOCK)
  const canEdit = can(me, PERM.CUSTOMER_MANAGE)
  const canRequest = can(me, PERM.REQUEST_PROCESS)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<ApiCustomerPage>({ items: [], total: 0, active: 0, locked: 0 })
  const [loading, setLoading] = useState(true)
  const [viewing, setViewing] = useState<ApiCustomer | null>(null)
  const [locking, setLocking] = useState<ApiCustomer | null>(null)
  const [form, setForm] = useState<{ customer: ApiCustomer | null } | null>(null)

  // Gõ tìm kiếm: chờ 300ms sau lần gõ cuối mới gọi máy chủ
  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(query.trim()); setPage(1) }, 300)
    return () => window.clearTimeout(timer)
  }, [query])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setResult(await userApi.customers({ q: search || undefined, status: status === 'all' ? undefined : status, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }))
    } catch (error) {
      toast.error('Không tải được danh sách khách hàng', (error as Error).message)
    } finally {
      setLoading(false)
    }
  }, [search, status, page, toast])
  useEffect(() => { void load() }, [load])

  const setCustomerStatus = async (customer: ApiCustomer, next: 'active' | 'locked') => {
    try {
      await userApi.setCustomerStatus(customer.id, next)
      toast.success(next === 'locked' ? 'Đã khóa tài khoản' : 'Đã mở khóa tài khoản', customer.email)
      setViewing((v) => (v?.id === customer.id ? { ...v, status: next } : v))
      await load()
    } catch (error) {
      toast.error('Không thực hiện được', (error as Error).message)
    }
  }

  const requestsOf = (customer: ApiCustomer) => data.requests.filter((item) => item.customer_id === customer.id)

  return (
    <>
      <PageHeader
        title="Khách hàng"
        description="Tài khoản khách hàng trên hệ thống: thông tin liên hệ, cách đăng nhập, lịch sử yêu cầu và trạng thái tài khoản."
        breadcrumbs={[{ label: 'Dashboard', to: '/app' }, { label: 'Khách hàng' }]}
        actions={canEdit && <Button icon={<Plus className="size-4" />} onClick={() => setForm({ customer: null })}>Thêm khách hàng</Button>}
      />

      <div className="mb-6 stat-grid sm:grid-cols-3">
        <StatCard label="Tổng khách hàng" value={result.active + result.locked} icon={<Users className="size-5" />} />
        <StatCard label="Đang hoạt động" value={result.active} icon={<UserCheck className="size-5" />} tone="green" />
        <StatCard label="Bị khóa" value={result.locked} icon={<UserX className="size-5" />} tone="red" />
      </div>

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <Segmented value={status} onChange={(value) => { setStatus(value); setPage(1) }} options={[
            { value: 'all', label: 'Tất cả', count: result.active + result.locked },
            { value: 'active', label: 'Hoạt động', count: result.active },
            { value: 'locked', label: 'Bị khóa', count: result.locked },
          ]} />
          <SearchInput value={query} onChange={setQuery} placeholder="Tìm tên, công ty, email, điện thoại..." />
        </div>
        <DataTable
          rows={result.items}
          rowKey={(row) => row.id}
          onRowClick={setViewing}
          pageSize={PAGE_SIZE}
          empty={{ title: loading ? 'Đang tải…' : 'Không có khách hàng phù hợp' }}
          columns={[
            { key: 'name', header: 'Khách hàng', cell: (r) => (
              <div className="flex items-center gap-3"><Avatar name={r.full_name} size="sm" /><div className="min-w-0"><p className="truncate font-medium text-slate-900">{r.full_name}</p><p className="truncate text-xs text-slate-500">{r.company_name ? `${r.company_name} · ${r.email}` : r.email}</p></div></div>
            ) },
            { key: 'phone', header: 'Điện thoại', cell: (r) => <span className="text-slate-600">{r.phone ?? '—'}</span>, hideOnMobile: true },
            { key: 'provider', header: 'Đăng nhập bằng', cell: (r) => <Badge tone={r.auth_provider === 'password' ? 'gray' : 'indigo'} dot={false}>{PROVIDER[r.auth_provider] ?? r.auth_provider}</Badge>, hideOnMobile: true },
            { key: 'last', header: 'Đăng nhập gần nhất', cell: (r) => <span className="text-xs text-slate-500">{r.last_login_at ? dateTime(r.last_login_at) : 'Chưa đăng nhập'}</span>, hideOnMobile: true },
            { key: 'created', header: 'Ngày tạo', cell: (r) => <span className="text-xs text-slate-500">{date(r.created_at)}</span>, hideOnMobile: true },
            { key: 'status', header: 'Trạng thái', cell: (r) => <StatusBadge map={STATUS_MAP} value={r.status.toUpperCase() as keyof typeof STATUS_MAP} /> },
            { key: 'actions', header: '', align: 'right', cell: (r) => canLock && (
              r.status === 'active'
                ? <Button size="sm" variant="ghost" icon={<Lock className="size-4" />} onClick={(e) => { e.stopPropagation(); setLocking(r) }} className="text-red-600!">Khóa</Button>
                : <Button size="sm" variant="ghost" icon={<Unlock className="size-4" />} onClick={(e) => { e.stopPropagation(); void setCustomerStatus(r, 'active') }}>Mở khóa</Button>
            ) },
          ]}
        />
        <ServerPager page={page} pageSize={PAGE_SIZE} total={result.total} onChange={setPage} loading={loading} />
      </Card>

      <Drawer
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing?.full_name}
        description={viewing && `Khách hàng từ ${date(viewing.created_at)} · đăng nhập bằng ${PROVIDER[viewing.auth_provider] ?? viewing.auth_provider}`}
        footer={viewing && (canLock || canEdit || canRequest) && <>
          {canLock && (viewing.status === 'active'
          ? <Button variant="ghost" className="text-red-600! sm:mr-auto" icon={<Lock className="size-4" />} onClick={() => setLocking(viewing)}>Khóa tài khoản</Button>
          : <Button icon={<Unlock className="size-4" />} onClick={() => setCustomerStatus(viewing, 'active')}>Mở khóa tài khoản</Button>)}
          {canEdit && <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setForm({ customer: viewing })}>Sửa</Button>}
          {canRequest && viewing.status === 'active' && <Button icon={<Plus className="size-4" />} onClick={() => navigate('/app/requests/new', { state: { customer: { id: viewing.id, full_name: viewing.full_name, email: viewing.email, phone: viewing.phone } } })}>Tạo yêu cầu</Button>}
        </>}
      >
        {viewing && (
          <div className="space-y-6">
            <DescriptionList columns={1} items={[
              { label: 'Email', value: <span className="inline-flex items-center gap-2"><Mail className="size-4 text-slate-400" />{viewing.email}</span> },
              { label: 'Số điện thoại', value: viewing.phone && <span className="inline-flex items-center gap-2"><Phone className="size-4 text-slate-400" />{viewing.phone}</span> },
              { label: 'Loại khách hàng', value: viewing.customer_type === 'company' ? `Doanh nghiệp · ${viewing.company_name ?? ''}` : 'Cá nhân' },
              { label: 'Địa chỉ', value: viewing.address },
              ...(viewing.note ? [{ label: 'Ghi chú nội bộ', value: <span className="whitespace-pre-line">{viewing.note}</span> }] : []),
              { label: 'Trạng thái', value: <StatusBadge map={STATUS_MAP} value={viewing.status.toUpperCase() as keyof typeof STATUS_MAP} /> },
              { label: 'Đăng nhập gần nhất', value: viewing.last_login_at ? dateTime(viewing.last_login_at) : 'Chưa đăng nhập' },
            ]} />
            <div>
              <p className="mb-3 text-sm font-semibold text-slate-900">Lịch sử yêu cầu</p>
              {!requestsOf(viewing).length ? <p className="text-sm text-slate-500">Chưa có yêu cầu nào.</p> : (
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {requestsOf(viewing).map((item) => (
                    <li key={item.id}>
                      <Link to={`/app/requests/${item.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50">
                        <div className="min-w-0"><p className="truncate text-sm font-medium text-slate-900">{item.event_type}</p><p className="text-xs text-slate-500">{item.code} · {date(item.created_at)}</p></div>
                        <StatusBadge map={REQUEST_STATUS} value={item.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <CustomerFormDrawer open={!!form} customer={form?.customer ?? null} onClose={() => setForm(null)} onSaved={(saved) => { setViewing(saved); void load() }} />

      <ConfirmDialog
        open={!!locking}
        onClose={() => setLocking(null)}
        onConfirm={() => locking && setCustomerStatus(locking, 'locked')}
        tone="danger"
        title="Khóa tài khoản khách hàng?"
        message={<>Khách hàng <b>{locking?.full_name}</b> sẽ bị đăng xuất khỏi mọi thiết bị và không thể đăng nhập cho tới khi được mở khóa.</>}
        confirmLabel="Khóa tài khoản"
      />
    </>
  )
}
