import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { bucketFrom, type RequestBucket } from '../../app/requestBuckets'
import { Download, Plus } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Badge, StatusBadge } from '../../components/ui/Badge'
import { Button, ButtonLink } from '../../components/ui/Button'
import { Avatar, Card } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { SearchInput, Select } from '../../components/ui/Form'
import { useToast } from '../../components/ui/Toast'
import { EVENT_TYPES, PRIORITY, REQUEST_SOURCE, REQUEST_STATUS } from '../../constants/status'
import { userName, visibleRequests } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { EventRequest } from '../../types/models'
import { date, money, normalize, relative } from '../../utils/format'
import { RequestSearchPage } from './RequestSearchPage'

// Đủ mọi nhóm của menu (kiểu RequestBucket) – thêm nhóm mới ở requestBuckets.ts mà quên ở đây thì báo lỗi lúc biên dịch
const BUCKETS: Record<RequestBucket, { label: string; match: (r: EventRequest) => boolean }> = {
  all: { label: 'Tất cả', match: () => true },
  new: { label: 'Chờ tiếp nhận', match: (r) => r.status === 'NEW' },
  consulting: { label: 'Đang liên hệ / lập hồ sơ', match: (r) => ['RECEIVED', 'CONSULTING', 'AWAITING_CUSTOMER_UPDATE'].includes(r.status) },
  manager: { label: 'Báo giá & duyệt', match: (r) => ['QUALIFIED', 'EVALUATING', 'EVALUATED', 'QUOTED', 'AWAITING_APPROVAL'].includes(r.status) },
  quote: { label: 'Chờ lập báo giá', match: (r) => r.status === 'EVALUATED' },
  approve: { label: 'Chờ duyệt hồ sơ', match: (r) => r.status === 'AWAITING_APPROVAL' },
  closed: { label: 'Đã duyệt / đóng', match: (r) => ['APPROVED', 'EVENT_CREATED', 'REJECTED', 'CANCELLED'].includes(r.status) },
}

export function RequestListPage() {
  const { apiMode } = useStore()
  // Chế độ API: lọc / sắp xếp / phân trang ở máy chủ
  return apiMode ? <RequestSearchPage /> : <DemoRequestListPage />
}

function DemoRequestListPage() {
  const { data } = useStore()
  const user = useCurrentUser()
  const navigate = useNavigate()
  const toast = useToast()
  const [searchParams] = useSearchParams()
  const bucket = bucketFrom(searchParams)
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const isCustomer = user.role === 'CUSTOMER'

  const scoped = visibleRequests(data, user)
  const rows = useMemo(() => {
    const q = normalize(query)
    return scoped
      .filter(BUCKETS[bucket].match)
      .filter((item) => !type || item.event_type === type)
      .filter((item) => !q || normalize(`${item.code} ${item.requester_name} ${item.requester_email} ${item.expected_location}`).includes(q))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
  }, [scoped, bucket, type, query])

  const exportCsv = () => {
    const header = ['Mã', 'Người gửi', 'Email', 'Loại sự kiện', 'Ngày', 'Số khách', 'Ngân sách', 'Trạng thái']
    const lines = rows.map((r) => [r.code, r.requester_name, r.requester_email, r.event_type, date(r.expected_start_time), r.guest_count, r.expected_budget, REQUEST_STATUS[r.status].label].join(','))
    const blob = new Blob(['﻿' + [header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `yeu-cau-su-kien-${Date.now()}.csv`
    link.click()
    toast.success('Đã xuất danh sách', `${rows.length} yêu cầu được xuất ra tệp CSV.`)
  }

  return (
    <>
      <PageHeader
        title={isCustomer ? 'Yêu cầu của tôi' : 'Yêu cầu sự kiện'}
        description={isCustomer ? 'Theo dõi trạng thái các yêu cầu tổ chức sự kiện bạn đã gửi.' : 'Tiếp nhận, tư vấn và điều phối yêu cầu tổ chức sự kiện từ mọi kênh.'}
        breadcrumbs={[{ label: 'Dashboard', to: '/app' }, { label: 'Yêu cầu sự kiện' }]}
        actions={
          <>
            {!isCustomer && <Button variant="secondary" icon={<Download className="size-4" />} onClick={exportCsv}>Xuất CSV</Button>}
            {(user.role === 'CSKH' || isCustomer) && <ButtonLink to="/app/requests/new" icon={<Plus className="size-4" />}>{isCustomer ? 'Gửi yêu cầu mới' : 'Tạo yêu cầu'}</ButtonLink>}
          </>
        }
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="sm:w-52"><Select value={type} onChange={(e) => setType(e.target.value)} placeholder="Tất cả loại sự kiện" aria-label="Lọc: tất cả loại sự kiện" options={EVENT_TYPES.map((t) => ({ value: t, label: t }))} /></div>
            <SearchInput value={query} onChange={setQuery} placeholder="Tìm mã, tên, email, địa điểm..." />
          </div>
        </div>
        <DataTable
          rows={rows}
          rowKey={(row) => row.id}
          onRowClick={(row) => navigate(`/app/requests/${row.id}`)}
          empty={{ title: 'Không tìm thấy yêu cầu', description: 'Thử đổi bộ lọc hoặc từ khóa tìm kiếm.' }}
          columns={[
            { key: 'code', header: 'Mã', sort: (r) => r.code, cell: (r) => <span className="font-medium text-slate-900">{r.code}</span> },
            { key: 'customer', header: 'Khách hàng', sort: (r) => r.requester_name, cell: (r) => (
              <div className="flex items-center gap-3">
                <Avatar name={r.requester_name} size="sm" />
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900">{r.requester_name}</p>
                  <p className="truncate text-xs text-slate-500">{r.requester_email}</p>
                </div>
              </div>
            ) },
            { key: 'type', header: 'Sự kiện', cell: (r) => (
              <div>
                <p className="text-slate-700">{r.event_type}</p>
                <p className="text-xs text-slate-500">{r.guest_count} khách · {REQUEST_SOURCE[r.source]}</p>
              </div>
            ), hideOnMobile: true },
            { key: 'date', header: 'Ngày tổ chức', sort: (r) => r.expected_start_time, cell: (r) => date(r.expected_start_time), hideOnMobile: true },
            { key: 'budget', header: 'Ngân sách', align: 'right', sort: (r) => r.expected_budget, cell: (r) => money(r.expected_budget) },
            ...(!isCustomer ? [
              { key: 'priority', header: 'Ưu tiên', cell: (r: EventRequest) => r.priority ? <Badge tone={PRIORITY[r.priority].tone} dot={false}>{PRIORITY[r.priority].label}</Badge> : <span className="text-xs text-slate-500 italic">Chưa đánh giá</span>, hideOnMobile: true },
              { key: 'owner', header: 'Phụ trách', cell: (r: EventRequest) => <span className="text-xs text-slate-600">{r.received_by ? userName(data, r.received_by) : <i className="text-slate-500">Chưa có</i>}</span>, hideOnMobile: true },
            ] : []),
            { key: 'status', header: 'Trạng thái', sort: (r) => r.status, cell: (r) => (
              <div>
                <StatusBadge map={REQUEST_STATUS} value={r.status} />
                <p className="mt-1 text-[11px] text-slate-500">{relative(r.updated_at)}</p>
              </div>
            ) },
          ]}
        />
      </Card>
    </>
  )
}
