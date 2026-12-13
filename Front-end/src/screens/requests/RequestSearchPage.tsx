import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { bucketFrom, REQUEST_BUCKETS } from '../../app/requestBuckets'
import { Download, Info, Plus, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { can, PERM } from '../../app/permissions'
import { PageHeader } from '../../components/layout/PageHeader'
import { StatusBadge } from '../../components/ui/Badge'
import { Button, ButtonLink } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { Input, SearchInput, Select } from '../../components/ui/Form'
import { ServerPager } from '../../components/ui/ServerPager'
import { useToast } from '../../components/ui/Toast'
import { REQUEST_STATUS } from '../../constants/status'
import type { ApiHold, ApiRequestPage } from '../../data/api/contracts'
import { requestApi } from '../../data/api/endpoints'
import { useLive } from '../../data/api/live'
import { toRequest } from '../../data/api/mapping'
import { userName } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import type { EventRequest } from '../../types/models'
import { dateTime, money, relative } from '../../utils/format'

const PAGE_SIZE = 20

// Nhóm trạng thái: chọn ở menu bên trái (mục con của "Yêu cầu sự kiện"), đọc từ ?nhom=…
const BUCKETS = REQUEST_BUCKETS

const SORTS = [
  { value: 'newest', label: 'Gửi mới nhất' },
  { value: 'oldest', label: 'Gửi sớm nhất' },
  { value: 'amount_desc', label: 'Số tiền: cao → thấp' },
  { value: 'amount_asc', label: 'Số tiền: thấp → cao' },
  { value: 'budget_desc', label: 'Ngân sách dự kiến: cao → thấp' },
  { value: 'budget_asc', label: 'Ngân sách dự kiến: thấp → cao' },
]

type Row = EventRequest & { quoted_amount: number | null }

/**
 * Danh sách yêu cầu (chế độ API): lọc theo thời gian gửi, số tiền, trạng thái, từ khóa và sắp xếp – tất cả ở database,
 * mỗi lần chỉ tải 20 dòng của trang đang xem.
 */
export function RequestSearchPage() {
  const { data } = useStore()
  const user = useCurrentUser()
  const navigate = useNavigate()
  const toast = useToast()
  const isCustomer = user.role === 'CUSTOMER'

  const [searchParams, setSearchParams] = useSearchParams()
  const bucket = bucketFrom(searchParams)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('newest')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [minMillion, setMinMillion] = useState('')
  const [maxMillion, setMaxMillion] = useState('')
  // Bộ lọc nâng cao (sắp xếp, ngày gửi, số tiền) gập lại cho gọn – tự mở khi đang có điều kiện lọc
  const [showFilters, setShowFilters] = useState(false)
  const [page, setPage] = useState(1)
  useEffect(() => { setPage(1) }, [bucket])
  const [result, setResult] = useState<ApiRequestPage>({ items: [], total: 0 })
  const [loading, setLoading] = useState(true)
  // Hồ sơ đang được giữ xác minh (như ghế đang được giữ) – cập nhật tức thì qua SSE
  const [holds, setHolds] = useState<Record<string, ApiHold>>({})
  const loadHolds = useCallback(() => {
    if (isCustomer) return
    requestApi.holds().then((list) => setHolds(Object.fromEntries(list.map((h) => [h.request_id, h])))).catch(() => undefined)
  }, [isCustomer])

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(query.trim()); setPage(1) }, 300)
    return () => window.clearTimeout(timer)
  }, [query])

  const load = useCallback(async () => {
    const million = (value: string) => (value.trim() === '' ? undefined : Math.round(Number(value) * 1_000_000))
    const min = million(minMillion)
    const max = million(maxMillion)
    if ((min !== undefined && Number.isNaN(min)) || (max !== undefined && Number.isNaN(max))) return
    if (min !== undefined && max !== undefined && min > max) { toast.error('Khoảng số tiền không hợp lệ', '"Từ" phải nhỏ hơn hoặc bằng "Đến".'); return }
    if (from && to && from > to) { toast.error('Khoảng ngày không hợp lệ', '"Từ ngày" phải trước "Đến ngày".'); return }
    setLoading(true)
    try {
      setResult(await requestApi.search({
        q: search || undefined,
        status: BUCKETS[bucket].status || undefined,
        sort,
        // Ngày theo giờ Việt Nam: từ 00:00 ngày "từ" đến hết ngày "đến"
        from: from ? new Date(`${from}T00:00:00+07:00`).toISOString() : undefined,
        to: to ? new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000).toISOString() : undefined,
        min_amount: min,
        max_amount: max,
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      }))
    } catch (error) {
      toast.error('Không tải được danh sách yêu cầu', (error as Error).message)
    } finally {
      setLoading(false)
    }
  }, [search, bucket, sort, from, to, minMillion, maxMillion, page, toast])
  useEffect(() => { void load() }, [load])
  useEffect(() => { loadHolds() }, [loadHolds])
  // Có người giữ / tiếp nhận / hủy / yêu cầu mới → làm mới danh sách ngay
  useLive(() => { loadHolds(); void load() }, !isCustomer)

  // Dùng bản đã ánh xạ đầy đủ trong bộ nhớ (có ưu tiên, mã…) nếu có; không thì ánh xạ trực tiếp
  const rows = useMemo<Row[]>(() => result.items.map((item) => ({
    ...(data.requests.find((r) => r.id === item.id) ?? toRequest(item, [])),
    quoted_amount: item.quoted_amount,
  })), [result.items, data.requests])

  const heldByOther = (r: Row) => {
    const hold = r.status === 'NEW' ? holds[r.id] : undefined
    return hold && hold.user_id !== user.id && new Date(hold.until).getTime() > Date.now() ? hold : undefined
  }
  const open = (r: Row) => {
    const hold = heldByOther(r)
    if (hold) { toast.info('Hồ sơ đang được xác minh', `${userName(data, hold.user_id)} đang mở hồ sơ này. Hồ sơ sẽ quay lại "Chờ tiếp nhận" khi đồng nghiệp rời đi.`); return }
    navigate(`/app/requests/${r.id}`)
  }

  const reset = () => { setSearchParams({}); setQuery(''); setSort('newest'); setFrom(''); setTo(''); setMinMillion(''); setMaxMillion(''); setPage(1) }
  const changed = <T,>(setter: (value: T) => void) => (value: T) => { setter(value); setPage(1) }

  const exportCsv = () => {
    const header = ['Mã', 'Người gửi', 'Email', 'Loại sự kiện', 'Gửi lúc', 'Ngân sách', 'Báo giá', 'Trạng thái']
    const lines = rows.map((r) => [r.code, r.requester_name, r.requester_email, r.event_type, dateTime(r.created_at), r.expected_budget ?? '', r.quoted_amount ?? '', REQUEST_STATUS[r.status].label].join(','))
    const blob = new Blob(['﻿' + [header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `yeu-cau-su-kien-${Date.now()}.csv`
    link.click()
    toast.success('Đã xuất danh sách', `${rows.length} yêu cầu của trang hiện tại.`)
  }

  const advancedCount = [sort !== 'newest', !!from, !!to, !!minMillion, !!maxMillion].filter(Boolean).length
  const filtersOpen = showFilters || advancedCount > 0

  return (
    <>
      <PageHeader
        title={`${isCustomer ? 'Yêu cầu của tôi' : 'Yêu cầu sự kiện'}${bucket !== 'all' ? ` · ${BUCKETS[bucket].label}` : ''}`}
        description={isCustomer ? 'Theo dõi trạng thái các yêu cầu tổ chức sự kiện bạn đã gửi.' : undefined}
        breadcrumbs={[{ label: 'Dashboard', to: '/app' }, { label: 'Yêu cầu sự kiện' }]}
        actions={
          <>
            {!isCustomer && <Button variant="secondary" icon={<Download className="size-4" />} onClick={exportCsv}>Xuất CSV</Button>}
            {(can(user, PERM.REQUEST_PROCESS) || isCustomer) && <ButtonLink to="/app/requests/new" icon={<Plus className="size-4" />}>{isCustomer ? 'Gửi yêu cầu mới' : 'Tạo yêu cầu'}</ButtonLink>}
          </>
        }
      />

      <Card>
        <div className="space-y-3 border-b border-slate-100 p-3">
          <div className="flex flex-col gap-2 xl:flex-row xl:items-center">
            <div className="flex flex-1 items-center gap-2 xl:justify-end">
              <div className="min-w-0 flex-1 xl:max-w-xs"><SearchInput value={query} onChange={setQuery} placeholder="Tìm tên, email, SĐT, loại sự kiện..." /></div>
              <Button variant={filtersOpen ? 'secondary' : 'ghost'} icon={<SlidersHorizontal className="size-4" />} onClick={() => setShowFilters((o) => !o)} aria-expanded={filtersOpen}>
                Bộ lọc{advancedCount > 0 && <span className="ml-1 rounded-full bg-brand-600 px-1.5 text-[11px] text-white">{advancedCount}</span>}
              </Button>
              {(advancedCount > 0 || bucket !== 'all' || query) && <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={reset} title="Bỏ mọi điều kiện lọc">Đặt lại</Button>}
            </div>
          </div>
          {filtersOpen && (
            <div className="grid grid-cols-2 items-center gap-2 text-sm sm:flex sm:flex-wrap">
              <div className="col-span-2 sm:w-44"><Select value={sort} onChange={(e) => changed(setSort)(e.target.value)} options={SORTS} aria-label="Sắp xếp" /></div>
              <span className="-mb-1 text-slate-500 sm:mb-0 sm:ml-1">Gửi từ</span>
              <span className="-mb-1 text-slate-500 sm:hidden">Đến ngày</span>
              <div className="sm:w-40"><Input type="date" value={from} onChange={(e) => changed(setFrom)(e.target.value)} aria-label="Gửi từ ngày" /></div>
              <span className="hidden text-slate-500 sm:inline">đến</span>
              <div className="sm:w-40"><Input type="date" value={to} onChange={(e) => changed(setTo)(e.target.value)} aria-label="Gửi đến ngày" /></div>
              <span className="col-span-2 -mb-1 text-slate-500 sm:mb-0 sm:ml-1">Số tiền (triệu ₫)</span>
              <div className="sm:w-24"><Input type="number" min={0} inputMode="decimal" value={minMillion} onChange={(e) => changed(setMinMillion)(e.target.value)} placeholder="Từ" aria-label="Số tiền từ (triệu đồng)" /></div>
              <span className="hidden text-slate-500 sm:inline">–</span>
              <div className="sm:w-24"><Input type="number" min={0} inputMode="decimal" value={maxMillion} onChange={(e) => changed(setMaxMillion)(e.target.value)} placeholder="Đến" aria-label="Số tiền đến (triệu đồng)" /></div>
            </div>
          )}
        </div>
        <DataTable
          rows={rows}
          rowKey={(row) => row.id}
          pageSize={PAGE_SIZE}
          onRowClick={open}
          empty={{ title: loading ? 'Đang tải…' : 'Không tìm thấy yêu cầu', description: loading ? undefined : 'Thử đổi bộ lọc hoặc từ khóa tìm kiếm.' }}
          columns={[
            // STT liên tục qua các trang (phân trang ở máy chủ)
            { key: 'stt', header: 'STT', align: 'center', className: 'w-14', cell: (r) => <span className="text-slate-500 tabular-nums">{(page - 1) * PAGE_SIZE + rows.indexOf(r) + 1}</span>, hideOnMobile: true },
            { key: 'code', header: 'Mã', cell: (r) => <span className="font-medium whitespace-nowrap text-slate-900">{r.code}</span> },
            { key: 'customer', header: 'Khách hàng', cell: (r) => (
              <div className="min-w-0"><p className="truncate font-medium text-slate-900">{r.requester_name}</p><p className="truncate text-xs text-slate-500">{r.requester_email}</p></div>
            ) },
            { key: 'type', header: 'Loại sự kiện', cell: (r) => <span className="text-slate-700">{r.event_type}</span>, hideOnMobile: true },
            { key: 'amount', header: <span className="inline-flex items-center gap-1" title="Tổng báo giá gần nhất đã gửi khách; chưa có báo giá thì là ngân sách dự kiến">Số tiền<Info className="size-3.5 text-slate-400" /></span>, align: 'right', cell: (r) => (
              <div className="text-right">
                <p className="font-medium whitespace-nowrap text-slate-900">{money(r.quoted_amount ?? r.expected_budget)}</p>
                <p className="text-[11px] text-slate-500">{r.quoted_amount !== null ? 'theo báo giá' : 'ngân sách dự kiến'}</p>
              </div>
            ) },
            { key: 'guests', header: 'Số khách', align: 'right', cell: (r) => <span className="tabular-nums text-slate-700">{r.guest_count ? r.guest_count.toLocaleString('vi-VN') : '—'}</span>, hideOnMobile: true },
            { key: 'sent', header: 'Thời gian gửi', cell: (r) => <div className="text-xs whitespace-nowrap"><p className="text-slate-700">{dateTime(r.created_at)}</p><p className="text-slate-500">{relative(r.created_at)}</p></div>, hideOnMobile: true },
            { key: 'status', header: 'Trạng thái', cell: (r) => {
              const hold = r.status === 'NEW' ? holds[r.id] : undefined
              const active = hold && new Date(hold.until).getTime() > Date.now()
              if (!active) return <StatusBadge map={REQUEST_STATUS} value={r.status} />
              const mine = hold.user_id === user.id
              return (
                <div className={mine ? '' : 'cursor-not-allowed opacity-80'} title={mine ? undefined : 'Đồng nghiệp đang mở hồ sơ này'}>
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">🔒 Đang xác minh</span>
                  <p className="mt-1 text-[11px] text-amber-700">{mine ? 'Bạn đang mở' : userName(data, hold.user_id)}</p>
                </div>
              )
            } },
          ]}
        />
        <ServerPager page={page} pageSize={PAGE_SIZE} total={result.total} onChange={setPage} loading={loading} />
      </Card>
    </>
  )
}
