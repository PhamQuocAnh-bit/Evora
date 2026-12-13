import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { CheckCircle2, Clock, FileText, Plus, Wallet } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { StatusBadge } from '../../components/ui/Badge'
import { ButtonLink } from '../../components/ui/Button'
import { Card, StatCard } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { SearchInput, Segmented } from '../../components/ui/Form'
import { QUOTATION_STATUS } from '../../constants/status'
import { latestQuotations, quotationTotal, userName, visibleQuotations } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { QuotationStatus } from '../../types/models'
import { compactMoney, date, daysUntil, money, normalize } from '../../utils/format'

export function QuotationListPage() {
  const { data } = useStore()
  const user = useCurrentUser()
  const navigate = useNavigate()
  const [status, setStatus] = useState<'all' | QuotationStatus>('all')
  const [query, setQuery] = useState('')
  const isCustomer = user.role === 'CUSTOMER'

  const all = latestQuotations(visibleQuotations(data, user))
  const request = (id: string) => data.requests.find((item) => item.id === id)

  const rows = useMemo(() => {
    const q = normalize(query)
    return all
      .filter((item) => status === 'all' || item.status === status)
      .filter((item) => !q || normalize(`${item.quotation_code} ${request(item.event_request_id)?.requester_name ?? ''} ${request(item.event_request_id)?.event_type ?? ''}`).includes(q))
  }, [all, status, query]) // eslint-disable-line react-hooks/exhaustive-deps

  const totalValue = all.reduce((sum, item) => sum + quotationTotal(item), 0)
  const accepted = all.filter((item) => item.status === 'ACCEPTED')

  return (
    <>
      <PageHeader
        title={isCustomer ? 'Báo giá của tôi' : 'Báo giá'}
        description={isCustomer ? 'Xem chi tiết và phản hồi các báo giá được gửi cho bạn.' : 'Quản lý báo giá, phiên bản điều chỉnh và phản hồi của khách hàng.'}
        breadcrumbs={[{ label: 'Dashboard', to: '/app' }, { label: 'Báo giá' }]}
        actions={user.role === 'MANAGER' && <ButtonLink to="/app/quotations/new" icon={<Plus className="size-4" />}>Lập báo giá</ButtonLink>}
      />

      <div className="mb-6 stat-grid sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Tổng báo giá" value={all.length} icon={<FileText className="size-5" />} />
        <StatCard label="Chờ phản hồi" value={all.filter((q) => q.status === 'SENT').length} icon={<Clock className="size-5" />} tone="amber" />
        <StatCard label="Đã chấp thuận" value={accepted.length} icon={<CheckCircle2 className="size-5" />} tone="green" hint={`Tỷ lệ ${Math.round((accepted.length / Math.max(1, all.length)) * 100)}%`} />
        <StatCard label="Tổng giá trị" value={compactMoney(totalValue)} icon={<Wallet className="size-5" />} tone="violet" />
      </div>

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
          <Segmented
            value={status}
            onChange={setStatus}
            options={[{ value: 'all' as const, label: 'Tất cả', count: all.length }, ...(Object.keys(QUOTATION_STATUS) as QuotationStatus[])
              .filter((key) => !isCustomer || key !== 'DRAFT')
              .map((key) => ({ value: key, label: QUOTATION_STATUS[key].label, count: all.filter((q) => q.status === key).length }))]}
          />
          <SearchInput value={query} onChange={setQuery} placeholder="Tìm mã báo giá, khách hàng..." />
        </div>
        <DataTable
          rows={rows}
          rowKey={(row) => row.id}
          onRowClick={(row) => navigate(`/app/quotations/${row.id}`)}
          empty={{ title: 'Chưa có báo giá', description: isCustomer ? 'Báo giá sẽ xuất hiện khi doanh nghiệp gửi cho bạn.' : 'Lập báo giá từ các yêu cầu đã được đánh giá.' }}
          columns={[
            { key: 'code', header: 'Mã báo giá', sort: (r) => r.quotation_code, cell: (r) => (
              <div><p className="font-medium text-slate-900">{r.quotation_code}</p><p className="text-xs text-slate-500">Phiên bản {r.version}</p></div>
            ) },
            { key: 'customer', header: 'Khách hàng / Sự kiện', cell: (r) => {
              const req = request(r.event_request_id)
              return <div className="min-w-0"><p className="truncate text-slate-900">{req?.requester_name}</p><p className="truncate text-xs text-slate-500">{req?.event_type} · {req?.code}</p></div>
            } },
            { key: 'creator', header: 'Người lập', cell: (r) => <span className="text-slate-600">{userName(data, r.created_by)}</span>, hideOnMobile: true },
            { key: 'valid', header: 'Hiệu lực', sort: (r) => r.valid_until, cell: (r) => {
              const left = daysUntil(r.valid_until)
              return <div className="text-xs"><p className="text-slate-700">{date(r.valid_until)}</p>{r.status === 'SENT' && <p className={left < 3 ? 'text-red-600' : 'text-slate-500'}>{left >= 0 ? `còn ${left} ngày` : 'đã hết hạn'}</p>}</div>
            }, hideOnMobile: true },
            { key: 'total', header: 'Tổng giá trị', align: 'right', sort: (r) => quotationTotal(r), cell: (r) => <span className="font-semibold text-slate-900">{money(quotationTotal(r))}</span> },
            { key: 'status', header: 'Trạng thái', sort: (r) => r.status, cell: (r) => <StatusBadge map={QUOTATION_STATUS} value={r.status} /> },
          ]}
        />
      </Card>
    </>
  )
}
