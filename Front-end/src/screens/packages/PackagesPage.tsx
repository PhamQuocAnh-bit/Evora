import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Clock, ListChecks, Package, Plus, Receipt, Users } from 'lucide-react'
import { canManagePackages, durationLabel } from './packageUtils'
import { PageHeader } from '../../components/layout/PageHeader'
import { Badge } from '../../components/ui/Badge'
import { ButtonLink } from '../../components/ui/Button'
import { Card, EmptyState } from '../../components/ui/Card'
import { SearchInput, Segmented, Select } from '../../components/ui/Form'
import { packageApi, type ApiPackage } from '../../data/api/operations'
import { useCurrentUser } from '../../data/store'
import { money } from '../../utils/format'

type StatusFilter = 'active' | 'inactive' | 'all'

/** Danh mục gói sự kiện cố định dạng thẻ – CSKH xem để tư vấn, Quản lý soạn / ngừng bán */
export function PackagesPage() {
  const user = useCurrentUser()
  const manage = canManagePackages(user)
  const [packages, setPackages] = useState<ApiPackage[] | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [status, setStatus] = useState<StatusFilter>('active')
  useEffect(() => { packageApi.list().then(setPackages).catch((e: Error) => setError(e.message)) }, [])

  const types = useMemo(() => [...new Set((packages ?? []).map((p) => p.event_type))], [packages])
  const q = query.trim().toLowerCase()
  const shown = (packages ?? []).filter((p) =>
    (status === 'all' || (status === 'active') === p.is_active)
    && (!type || p.event_type === type)
    && (!q || `${p.name} ${p.code} ${p.event_type} ${p.description ?? ''}`.toLowerCase().includes(q)))

  return (
    <>
      <PageHeader description="Gói cố định đã có sẵn báo giá chi tiết và toàn bộ công việc – dùng để tư vấn nhanh cho khách."
        actions={manage && <ButtonLink to="/app/packages/new" icon={<Plus className="size-4" />}>Tạo gói</ButtonLink>} title="Gói sự kiện" />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {manage && <Segmented value={status} onChange={setStatus} options={[
          { value: 'active', label: 'Đang bán', count: (packages ?? []).filter((p) => p.is_active).length },
          { value: 'inactive', label: 'Ngừng bán', count: (packages ?? []).filter((p) => !p.is_active).length },
          { value: 'all', label: 'Tất cả', count: packages?.length ?? 0 },
        ]} />}
        <div className="w-full sm:w-56"><Select value={type} onChange={(e) => setType(e.target.value)} placeholder="Mọi loại sự kiện" options={types.map((t) => ({ value: t, label: t }))} aria-label="Loại sự kiện" /></div>
        <div className="w-full sm:max-w-xs sm:flex-1"><SearchInput value={query} onChange={setQuery} placeholder="Tìm tên gói, mã gói…" /></div>
      </div>

      {error && <Card className="mb-4 border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">Không tải được danh sách gói: {error}</Card>}
      {!packages && !error && <p className="py-16 text-center text-sm text-slate-500">Đang tải…</p>}
      {packages && !shown.length && (
        <Card><EmptyState icon={<Package className="size-6" />} title={packages.length ? 'Không có gói khớp bộ lọc' : 'Chưa có gói sự kiện'} description={packages.length ? 'Thử đổi loại sự kiện hoặc từ khóa.' : manage ? 'Bấm "Tạo gói" để soạn gói đầu tiên.' : 'Quản lý chưa soạn gói nào.'} /></Card>
      )}

      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((p) => <PackageCard key={p.id} pkg={p} />)}
      </ul>
    </>
  )
}

function PackageCard({ pkg }: { pkg: ApiPackage }) {
  const groups = pkg.service_groups
  return (
    <li>
      <Link to={`/app/packages/${pkg.id}`} className={`group flex h-full flex-col overflow-hidden rounded-xl border bg-white shadow-card transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-pop ${pkg.is_active ? 'border-slate-200' : 'border-dashed border-slate-300 opacity-75'}`}>
        <div className="h-1.5 bg-brand-gradient" />
        <div className="flex flex-1 flex-col p-5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">{pkg.code} · {pkg.event_type}</p>
              <h3 className="mt-1 text-base font-semibold text-slate-900 group-hover:text-brand-700">{pkg.name}</h3>
            </div>
            {!pkg.is_active && <Badge tone="gray" dot={false}>Ngừng bán</Badge>}
          </div>
          {pkg.description && <p className="mt-2 line-clamp-2 text-sm text-slate-600">{pkg.description}</p>}

          <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
            <Fact icon={<Users className="size-4" />} label="Số khách" value={`${pkg.guest_count} khách`} />
            <Fact icon={<Clock className="size-4" />} label="Thời lượng" value={durationLabel(pkg.duration_hours)} />
            <Fact icon={<Receipt className="size-4" />} label="Hạng mục" value={`${pkg.items.length} hạng mục`} />
            <Fact icon={<ListChecks className="size-4" />} label="Công việc" value={`${pkg.tasks.length} công việc`} />
          </dl>

          {groups.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {groups.slice(0, 5).map((g) => <span key={g} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{g}</span>)}
              {groups.length > 5 && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">+{groups.length - 5}</span>}
            </div>
          )}

          <div className="mt-auto flex items-end justify-between gap-2 border-t border-slate-100 pt-4">
            <div>
              <p className="text-xs text-slate-500">Giá trọn gói (gồm VAT {pkg.vat_rate}%)</p>
              <p className="text-xl font-bold tracking-tight text-brand-700 tabular-nums">{money(pkg.price_total)}</p>
            </div>
            <span className="text-sm font-medium text-brand-700 group-hover:underline">Xem chi tiết →</span>
          </div>
        </div>
      </Link>
    </li>
  )
}

function Fact({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-2">
      <span className="text-brand-600">{icon}</span>
      <div className="min-w-0"><dt className="text-[11px] text-slate-500">{label}</dt><dd className="truncate font-medium text-slate-900">{value}</dd></div>
    </div>
  )
}
