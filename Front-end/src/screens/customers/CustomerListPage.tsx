import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Building2, Mail, MapPin, Pencil, Phone, Plus, User } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Badge, StatusBadge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Avatar, Card, DescriptionList, StatCard } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { Field, Input, SearchInput, Segmented, Select, Textarea } from '../../components/ui/Form'
import { Drawer } from '../../components/ui/Overlay'
import { useToast } from '../../components/ui/Toast'
import { REQUEST_STATUS } from '../../constants/status'
import { userName } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { Customer, CustomerType } from '../../types/models'
import { compactMoney, date, normalize, uid } from '../../utils/format'
import { CustomerAccountsPage } from './CustomerAccountsPage'

type Draft = Omit<Customer, 'id' | 'created_by' | 'created_at'>
const blank: Draft = { customer_type: 'COMPANY', name: '', contact_name: '', email: '', phone: '', address: '', note: '' }

export function CustomerListPage() {
  const { apiMode } = useStore()
  // Chế độ API: tài khoản khách hàng thật từ database (tìm kiếm, phân trang, khóa/mở ở máy chủ)
  return apiMode ? <CustomerAccountsPage /> : <DemoCustomerListPage />
}

function DemoCustomerListPage() {
  const { data, commit } = useStore()
  const user = useCurrentUser()
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [type, setType] = useState<'all' | CustomerType>('all')
  const [viewing, setViewing] = useState<Customer | null>(null)
  const [editing, setEditing] = useState<{ id?: string; values: Draft } | null>(null)

  const rows = useMemo(() => {
    const q = normalize(query)
    return data.customers
      .filter((item) => type === 'all' || item.customer_type === type)
      .filter((item) => !q || normalize(`${item.name} ${item.contact_name ?? ''} ${item.email} ${item.phone}`).includes(q))
  }, [data.customers, query, type])

  const stats = (customer: Customer) => {
    const requests = data.requests.filter((item) => item.customer_id === customer.id)
    const events = data.events.filter((item) => item.customer_id === customer.id)
    return { requests, events, value: events.reduce((sum, item) => sum + item.contract_value, 0) }
  }

  const save = () => {
    if (!editing) return
    const { values } = editing
    if (!values.name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(values.email) || !/^0\d{9,10}$/.test(values.phone)) {
      toast.error('Thông tin chưa hợp lệ', 'Kiểm tra tên, email và số điện thoại.')
      return
    }
    commit((draft) => {
      if (editing.id) Object.assign(draft.customers.find((item) => item.id === editing.id)!, values)
      else draft.customers.unshift({ ...values, id: uid('c'), created_by: user.id, created_at: new Date().toISOString() })
    })
    toast.success(editing.id ? 'Đã cập nhật hồ sơ khách hàng' : 'Đã thêm khách hàng mới')
    setEditing(null)
  }

  const viewingStats = viewing ? stats(viewing) : null

  return (
    <>
      <PageHeader
        title="Khách hàng"
        description="Hồ sơ khách hàng, thông tin liên hệ và lịch sử giao dịch."
        breadcrumbs={[{ label: 'Dashboard', to: '/app' }, { label: 'Khách hàng' }]}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setEditing({ values: blank })}>Thêm khách hàng</Button>}
      />

      <div className="mb-6 stat-grid sm:grid-cols-3">
        <StatCard label="Tổng khách hàng" value={data.customers.length} icon={<User className="size-5" />} />
        <StatCard label="Doanh nghiệp" value={data.customers.filter((c) => c.customer_type === 'COMPANY').length} icon={<Building2 className="size-5" />} tone="violet" />
        <StatCard label="Có tài khoản trực tuyến" value={data.customers.filter((c) => c.user_id).length} icon={<Mail className="size-5" />} tone="green" />
      </div>

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <Segmented value={type} onChange={setType} options={[
            { value: 'all', label: 'Tất cả', count: data.customers.length },
            { value: 'COMPANY', label: 'Doanh nghiệp', count: data.customers.filter((c) => c.customer_type === 'COMPANY').length },
            { value: 'INDIVIDUAL', label: 'Cá nhân', count: data.customers.filter((c) => c.customer_type === 'INDIVIDUAL').length },
          ]} />
          <SearchInput value={query} onChange={setQuery} placeholder="Tìm tên, email, số điện thoại..." />
        </div>
        <DataTable
          rows={rows}
          rowKey={(row) => row.id}
          onRowClick={setViewing}
          empty={{ title: 'Không có khách hàng phù hợp' }}
          columns={[
            { key: 'name', header: 'Khách hàng', sort: (r) => r.name, cell: (r) => (
              <div className="flex items-center gap-3">
                <Avatar name={r.name} size="sm" />
                <div className="min-w-0"><p className="truncate font-medium text-slate-900">{r.name}</p><p className="truncate text-xs text-slate-500">{r.contact_name}</p></div>
              </div>
            ) },
            { key: 'type', header: 'Loại', cell: (r) => <Badge tone={r.customer_type === 'COMPANY' ? 'violet' : 'gray'} dot={false}>{r.customer_type === 'COMPANY' ? 'Doanh nghiệp' : 'Cá nhân'}</Badge>, hideOnMobile: true },
            { key: 'contact', header: 'Liên hệ', cell: (r) => <div className="text-xs"><p className="text-slate-700">{r.email}</p><p className="text-slate-500">{r.phone}</p></div>, hideOnMobile: true },
            { key: 'requests', header: 'Yêu cầu', align: 'center', sort: (r) => stats(r).requests.length, cell: (r) => stats(r).requests.length },
            { key: 'value', header: 'Giá trị HĐ', align: 'right', sort: (r) => stats(r).value, cell: (r) => compactMoney(stats(r).value) },
            { key: 'created', header: 'Ngày tạo', sort: (r) => r.created_at, cell: (r) => <span className="text-xs text-slate-500">{date(r.created_at)}</span>, hideOnMobile: true },
          ]}
        />
      </Card>

      <Drawer
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing?.name}
        description={viewing && `Tạo bởi ${userName(data, viewing.created_by)} · ${date(viewing.created_at)}`}
        footer={viewing && <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => { setEditing({ id: viewing.id, values: { ...blank, ...viewing } }); setViewing(null) }}>Chỉnh sửa</Button>}
      >
        {viewing && viewingStats && (
          <div className="space-y-6">
            <div className="grid grid-cols-3 gap-3 text-center">
              {[{ l: 'Yêu cầu', v: viewingStats.requests.length }, { l: 'Sự kiện', v: viewingStats.events.length }, { l: 'Giá trị HĐ', v: compactMoney(viewingStats.value) }].map((s) => (
                <div key={s.l} className="rounded-lg bg-slate-50 p-3"><p className="text-lg font-semibold text-slate-900">{s.v}</p><p className="text-xs text-slate-500">{s.l}</p></div>
              ))}
            </div>
            <DescriptionList columns={1} items={[
              { label: 'Người liên hệ', value: viewing.contact_name },
              { label: 'Email', value: <span className="inline-flex items-center gap-2"><Mail className="size-4 text-slate-400" />{viewing.email}</span> },
              { label: 'Số điện thoại', value: <span className="inline-flex items-center gap-2"><Phone className="size-4 text-slate-400" />{viewing.phone}</span> },
              { label: 'Địa chỉ', value: viewing.address && <span className="inline-flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0 text-slate-400" />{viewing.address}</span> },
              { label: 'Ghi chú', value: viewing.note },
            ]} />
            <div>
              <p className="mb-3 text-sm font-semibold text-slate-900">Lịch sử yêu cầu</p>
              {!viewingStats.requests.length ? <p className="text-sm text-slate-500">Chưa có yêu cầu nào.</p> : (
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {viewingStats.requests.map((item) => (
                    <li key={item.id}>
                      <Link to={`/app/requests/${item.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50">
                        <div className="min-w-0"><p className="truncate text-sm font-medium text-slate-900">{item.event_type}</p><p className="text-xs text-slate-500">{item.code} · {date(item.expected_start_time)}</p></div>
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

      <Drawer
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Cập nhật hồ sơ khách hàng' : 'Thêm khách hàng mới'}
        footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Hủy</Button><Button onClick={save}>Lưu hồ sơ</Button></>}
      >
        {editing && (
          <div className="grid gap-4">
            <Field label="Loại khách hàng">
              {(id) => <Select id={id} value={editing.values.customer_type} onChange={(e) => setEditing({ ...editing, values: { ...editing.values, customer_type: e.target.value as CustomerType } })} options={[{ value: 'COMPANY', label: 'Doanh nghiệp' }, { value: 'INDIVIDUAL', label: 'Cá nhân' }]} />}
            </Field>
            {([
              ['name', editing.values.customer_type === 'COMPANY' ? 'Tên doanh nghiệp' : 'Họ và tên', true],
              ['contact_name', 'Người liên hệ', false],
              ['email', 'Email', true],
              ['phone', 'Số điện thoại', true],
              ['address', 'Địa chỉ', false],
            ] as const).map(([key, label, required]) => (
              <Field key={key} label={label} required={required}>
                {(id) => <Input id={id} value={editing.values[key] ?? ''} onChange={(e) => setEditing({ ...editing, values: { ...editing.values, [key]: e.target.value } })} />}
              </Field>
            ))}
            <Field label="Ghi chú">
              {(id) => <Textarea id={id} value={editing.values.note ?? ''} onChange={(e) => setEditing({ ...editing, values: { ...editing.values, note: e.target.value } })} />}
            </Field>
          </div>
        )}
      </Drawer>
    </>
  )
}
