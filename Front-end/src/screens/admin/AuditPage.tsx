import { useEffect, useState } from 'react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Badge } from '../../components/ui/Badge'
import { Avatar, Card, EmptyState } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { SearchInput, Segmented } from '../../components/ui/Form'
import { ServerPager } from '../../components/ui/ServerPager'
import type { Tone } from '../../constants/status'
import type { ApiAuditPage } from '../../data/api/contracts'
import { userApi } from '../../data/api/endpoints'
import { useStore } from '../../data/store'
import { dateTime, relative } from '../../utils/format'

const PAGE_SIZE = 20
const GROUP: Record<string, { label: string; tone: Tone }> = {
  user: { label: 'Tài khoản', tone: 'blue' },
  customer: { label: 'Khách hàng', tone: 'teal' },
  role: { label: 'Chức danh & quyền', tone: 'violet' },
}
const ACTION: Record<string, string> = {
  'user.created': 'Tạo tài khoản', 'user.updated': 'Cập nhật thông tin', 'user.activated': 'Mở khóa / kích hoạt', 'user.deactivated': 'Vô hiệu hóa', 'user.locked': 'Khóa tài khoản',
  'user.role_assigned': 'Gán chức danh', 'user.role_removed': 'Gỡ chức danh',
  'customer.created': 'Tạo hồ sơ khách hàng', 'customer.updated': 'Cập nhật hồ sơ khách hàng',
  'role.created': 'Tạo chức danh', 'role.deleted': 'Xóa chức danh', 'role.permission_granted': 'Cấp quyền', 'role.permission_revoked': 'Thu hồi quyền',
}

/** FR-31 / NFR-12: nhật ký thao tác quản trị (tài khoản, khách hàng, phân quyền). Lịch sử nghiệp vụ nằm trong trang chi tiết của từng sự kiện. */
export function AuditPage() {
  const { apiMode } = useStore()
  const [group, setGroup] = useState('all')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<ApiAuditPage | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => { const t = setTimeout(() => { setSearch(query.trim()); setPage(1) }, 300); return () => clearTimeout(t) }, [query])
  useEffect(() => {
    if (!apiMode) return
    let alive = true
    setLoading(true)
    userApi.audit({ q: search || undefined, action: group === 'all' ? undefined : group, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE })
      .then((r) => { if (alive) { setResult(r); setError('') } })
      .catch((e: Error) => { if (alive) setError(e.message) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [apiMode, group, search, page])

  return (
    <>
      <PageHeader title="Lịch sử thao tác" description="Ai đã tạo, sửa, khóa tài khoản hoặc thay đổi phân quyền, vào lúc nào." breadcrumbs={[{ label: 'Quản trị' }, { label: 'Lịch sử thao tác' }]} />
      <Card>
        {!apiMode ? <EmptyState title="Cần kết nối máy chủ" description="Nhật ký được ghi ở máy chủ khi có thao tác quản trị." /> : (
          <>
            <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
              <Segmented value={group} onChange={(value) => { setGroup(value); setPage(1) }} options={[{ value: 'all', label: 'Tất cả' }, ...Object.entries(GROUP).map(([value, g]) => ({ value, label: g.label }))]} />
              <SearchInput value={query} onChange={setQuery} placeholder="Tìm người thực hiện, đối tượng..." />
            </div>
            {error && <p className="border-b border-red-100 bg-red-50 px-4 py-2 text-sm text-red-700">Không tải được lịch sử: {error}</p>}
            <DataTable rows={result?.items ?? []} rowKey={(r) => r.id} pageSize={PAGE_SIZE} empty={{ title: loading ? 'Đang tải…' : 'Chưa có thao tác nào', description: !loading && (search || group !== 'all') ? 'Thử đổi bộ lọc.' : undefined }} columns={[
              { key: 'action', header: 'Thao tác', cell: (r) => { const g = GROUP[r.action.split('.')[0]]; return <span className="inline-flex flex-wrap items-center gap-2"><span className="font-medium text-slate-900">{ACTION[r.action] ?? r.action}</span><Badge tone={g?.tone ?? 'gray'} dot={false}>{g?.label ?? 'Khác'}</Badge></span> } },
              { key: 'target', header: 'Đối tượng', cell: (r) => <div><p className="break-words text-slate-800">{r.target_label || '—'}</p>{r.detail && <p className="text-xs text-slate-500">{r.detail}</p>}</div> },
              { key: 'actor', header: 'Người thực hiện', cell: (r) => <span className="inline-flex items-center gap-2"><Avatar name={r.actor_name || 'Hệ thống'} size="xs" />{r.actor_name || 'Hệ thống'}</span> },
              { key: 'time', header: 'Thời gian', cell: (r) => <span className="text-xs text-slate-500" title={relative(r.created_at)}>{dateTime(r.created_at)}</span> },
            ]} />
            <ServerPager page={page} pageSize={PAGE_SIZE} total={result?.total ?? 0} onChange={setPage} loading={loading} />
          </>
        )}
      </Card>
    </>
  )
}
