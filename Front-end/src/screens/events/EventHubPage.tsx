import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Download, Lock, Plus, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { LIFECYCLE, LIFECYCLE_KEYS, STAGE_PARAM, stageFrom, type LifecycleStage } from '../../app/lifecycle'
import { can, PERM } from '../../app/permissions'
import { PageHeader } from '../../components/layout/PageHeader'
import { StatusBadge } from '../../components/ui/Badge'
import { Button, ButtonLink } from '../../components/ui/Button'
import { Card, Progress } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { Input, SearchInput, Segmented, Select } from '../../components/ui/Form'
import { ServerPager } from '../../components/ui/ServerPager'
import { useToast } from '../../components/ui/Toast'
import { EVENT_STATUS, REQUEST_STATUS } from '../../constants/status'
import { useLive } from '../../data/api/live'
import { useHolds } from '../../data/api/useHolds'
import { userName } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import { date, dateTime, money, relative } from '../../utils/format'
import { PAGE_SIZE, searchLocal, searchServer, type LifecycleResult, type LifecycleRow } from './lifecycleSearch'

const SORTS = [
  { value: 'newest', label: 'Gửi mới nhất' },
  { value: 'oldest', label: 'Gửi sớm nhất' },
  { value: 'event_date', label: 'Ngày tổ chức sớm nhất' },
  { value: 'amount_desc', label: 'Số tiền: cao → thấp' },
  { value: 'amount_asc', label: 'Số tiền: thấp → cao' },
]

const STAGE_HINT: Record<LifecycleStage, string> = {
  all: 'Mọi sự kiện từ lúc khách gửi yêu cầu đến khi kết thúc. Bấm vào một sự kiện để xem chi tiết và lịch sử.',
  requested: 'Yêu cầu khách vừa gửi, chưa có ai tiếp nhận.',
  contacting: 'Đã tiếp nhận, đang tư vấn và làm rõ yêu cầu với khách.',
  quoting: 'Đang đánh giá, lập báo giá hoặc chờ khách phản hồi báo giá.',
  approving: 'Khách đã đồng ý báo giá, chờ duyệt để tạo sự kiện.',
  running: 'Đã tạo sự kiện: đang lập kế hoạch, phân công hoặc thực hiện.',
  completed: 'Sự kiện đã tổ chức xong và tổng kết.',
  closed: 'Yêu cầu bị từ chối và sự kiện đã hủy.',
}

const million = (value: string) => (value.trim() === '' || Number.isNaN(Number(value)) ? undefined : Math.round(Number(value) * 1_000_000))

/** Trang "Sự kiện": mọi sự kiện từ lúc khách gửi yêu cầu tới khi kết thúc, lọc theo giai đoạn. Lịch sử nằm trong trang chi tiết. */
export function EventHubPage() {
  const { data, apiMode } = useStore()
  const user = useCurrentUser()
  const navigate = useNavigate()
  const toast = useToast()
  const { holds, heldByOther } = useHolds(true)

  const [params, setParams] = useSearchParams()
  const stage = stageFrom(params)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('newest')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [minMillion, setMinMillion] = useState('')
  const [maxMillion, setMaxMillion] = useState('')
  const [showFilters, setShowFilters] = useState(false)
  const [page, setPage] = useState(1)
  // Đổi giai đoạn từ thanh menu thì về trang 1, giữ từ khóa và bộ lọc
  const [pageStage, setPageStage] = useState(stage)
  if (pageStage !== stage) { setPageStage(stage); setPage(1) }
  const [result, setResult] = useState<LifecycleResult>({ rows: [], total: 0, counts: {} })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Gõ xong 300 ms mới tìm
  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(query.trim()); setPage(1) }, 300)
    return () => window.clearTimeout(timer)
  }, [query])

  const min = million(minMillion)
  const max = million(maxMillion)
  const rangeError = from && to && from > to ? 'Ngày "Gửi từ" phải trước ngày "đến".'
    : min !== undefined && max !== undefined && min > max ? 'Số tiền "Từ" phải nhỏ hơn hoặc bằng "Đến".' : ''

  // Chế độ demo cục bộ lọc trên dữ liệu trong bộ nhớ nên phải tính lại khi dữ liệu đổi
  const localData = apiMode ? null : data
  const load = useCallback(async () => {
    if (rangeError) return
    const input = { q: search, stage, sort, from, to, min, max, page }
    setLoading(true)
    try {
      setResult(localData ? searchLocal(localData, user, input) : await searchServer(input))
      setError('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [search, stage, sort, from, to, min, max, page, rangeError, localData, user])
  useEffect(() => { void load() }, [load])
  // Có người tiếp nhận / hủy / gửi yêu cầu mới → làm mới danh sách ngay
  useLive(() => { void load() }, apiMode)

  const canOpenEvent = can(user, [PERM.EVENT_SUPERVISE, PERM.EVENT_MANAGE, PERM.TASK_UPDATE])
  const open = (row: LifecycleRow) => {
    const hold = row.requestStatus === 'NEW' ? heldByOther(row.requestId) : undefined
    if (hold) { toast.info('Hồ sơ đang được xác minh', `${userName(data, hold.user_id)} đang mở hồ sơ này. Bạn mở được khi đồng nghiệp rời đi.`); return }
    if (!row.event || !canOpenEvent) { navigate(`/app/requests/${row.requestId}`); return }
    // UC-08: sự kiện mới của mình → vào thẳng tab Kế hoạch
    const needsPlan = apiMode && row.event.status === 'WAITING_PLAN' && row.event.managerId === user.id && can(user, PERM.EVENT_MANAGE)
    navigate(`/app/events/${row.event.id}${needsPlan ? '?tab=plan' : ''}`)
  }

  const changed = (setter: (value: string) => void) => (e: { target: { value: string } }) => { setter(e.target.value); setPage(1) }
  const pickStage = (value: LifecycleStage) => setParams(value === 'all' ? {} : { [STAGE_PARAM]: value })
  const reset = () => { setQuery(''); setSort('newest'); setFrom(''); setTo(''); setMinMillion(''); setMaxMillion(''); setPage(1) }
  const advanced = [from, to, minMillion, maxMillion].filter(Boolean).length
  const filtersOpen = showFilters || advanced > 0
  const total = Object.values(result.counts).reduce((sum, n) => sum + (n ?? 0), 0)

  const exportCsv = () => {
    const quote = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`
    const header = ['Mã', 'Sự kiện', 'Khách hàng', 'Liên hệ', 'Ngày tổ chức', 'Số tiền', 'Trạng thái', 'Gửi lúc']
    const lines = result.rows.map((r) => [r.code, r.name, r.customer, r.contact, r.startAt ? date(r.startAt) : '', r.amount, statusLabel(r), dateTime(r.sentAt)])
    const blob = new Blob(['﻿' + [header, ...lines].map((line) => line.map(quote).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `su-kien-${Date.now()}.csv`
    link.click()
    toast.success('Đã xuất danh sách', `${result.rows.length} sự kiện của trang hiện tại.`)
  }

  return (
    <>
      <PageHeader
        title={stage === 'all' ? 'Tất cả sự kiện' : `Sự kiện: ${LIFECYCLE[stage]}`}
        description={STAGE_HINT[stage]}
        breadcrumbs={[{ label: 'Dashboard', to: '/app' }, ...(stage === 'all' ? [{ label: 'Sự kiện' }] : [{ label: 'Sự kiện', to: '/app/events' }, { label: LIFECYCLE[stage] }])]}
        actions={<>
          <Button variant="secondary" icon={<Download className="size-4" />} onClick={exportCsv} disabled={!result.rows.length}>Xuất CSV</Button>
          {can(user, PERM.REQUEST_PROCESS) && <ButtonLink to="/app/requests/new" icon={<Plus className="size-4" />}>Tạo yêu cầu</ButtonLink>}
        </>}
      />

      {/* Máy tính: chọn giai đoạn ở thanh menu. Điện thoại hoặc khi thu gọn menu: chọn ngay tại đây */}
      <div className="mb-4 lg:group-data-[menu=open]/shell:hidden">
        <Segmented value={stage} onChange={pickStage} options={LIFECYCLE_KEYS.map((key) => ({ value: key, label: LIFECYCLE[key], count: key === 'all' ? total : result.counts[key] ?? 0 }))} />
      </div>

      <Card>
        <div className="space-y-3 border-b border-slate-100 p-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 sm:max-w-sm"><SearchInput className="sm:w-full" value={query} onChange={setQuery} placeholder="Tìm tên, khách hàng, mã, địa điểm..." /></div>
            <div className="flex items-center gap-2 sm:ml-auto">
              <div className="min-w-0 flex-1 sm:w-56"><Select value={sort} onChange={changed(setSort)} options={SORTS} aria-label="Sắp xếp" /></div>
              <Button variant={filtersOpen ? 'secondary' : 'ghost'} icon={<SlidersHorizontal className="size-4" />} onClick={() => setShowFilters((o) => !o)} aria-expanded={filtersOpen}>
                Bộ lọc{advanced > 0 && <span className="ml-1 rounded-full bg-brand-600 px-1.5 text-[11px] text-white">{advanced}</span>}
              </Button>
            </div>
          </div>
          {filtersOpen && (
            <div className="grid grid-cols-2 items-center gap-2 text-sm sm:flex sm:flex-wrap">
              <span className="-mb-1 text-slate-500 sm:mb-0">Gửi từ</span>
              <span className="-mb-1 text-slate-500 sm:hidden">Đến ngày</span>
              <div className="sm:w-40"><Input type="date" value={from} onChange={changed(setFrom)} aria-label="Gửi từ ngày" /></div>
              <span className="hidden text-slate-500 sm:inline">đến</span>
              <div className="sm:w-40"><Input type="date" value={to} onChange={changed(setTo)} aria-label="Gửi đến ngày" /></div>
              <span className="col-span-2 -mb-1 text-slate-500 sm:mb-0 sm:ml-1">Số tiền (triệu ₫)</span>
              <div className="sm:w-24"><Input type="number" min={0} inputMode="decimal" value={minMillion} onChange={changed(setMinMillion)} placeholder="Từ" aria-label="Số tiền từ (triệu đồng)" /></div>
              <span className="hidden text-slate-500 sm:inline">–</span>
              <div className="sm:w-24"><Input type="number" min={0} inputMode="decimal" value={maxMillion} onChange={changed(setMaxMillion)} placeholder="Đến" aria-label="Số tiền đến (triệu đồng)" /></div>
              <Button className="col-span-2" variant="ghost" icon={<RotateCcw className="size-4" />} onClick={reset}>Đặt lại</Button>
            </div>
          )}
          {rangeError && <p role="alert" className="text-xs text-red-600">{rangeError}</p>}
        </div>
        {error && <div role="alert" className="flex items-center justify-between gap-3 border-b border-red-100 bg-red-50 px-4 py-2 text-sm text-red-700"><span>Không tải được danh sách: {error}</span><Button size="sm" variant="secondary" onClick={() => void load()}>Tải lại</Button></div>}
        <DataTable<LifecycleRow>
          rows={result.rows}
          rowKey={(r) => r.requestId}
          pageSize={PAGE_SIZE}
          onRowClick={open}
          empty={{
            title: loading ? 'Đang tải…' : 'Không có sự kiện nào',
            description: loading ? undefined : stage === 'all' && !search && !advanced ? 'Yêu cầu khách gửi sẽ hiện ở đây.' : 'Thử chọn giai đoạn khác hoặc bỏ bớt điều kiện lọc.',
          }}
          columns={[
            { key: 'name', header: 'Sự kiện', cell: (r) => <div className="min-w-0"><p className="line-clamp-2 font-medium text-slate-900">{r.name}</p><p className="text-xs whitespace-nowrap text-slate-500">{r.code}</p></div> },
            { key: 'customer', header: 'Khách hàng', cell: (r) => <div className="min-w-0"><p className="line-clamp-2 text-slate-900">{r.customer}</p><p className="truncate text-xs text-slate-500">{r.contact}</p></div> },
            { key: 'date', header: 'Ngày tổ chức', cell: (r) => <div className="whitespace-nowrap"><p className="text-slate-700">{r.startAt ? date(r.startAt) : 'Chưa chốt'}</p>{!!r.guests && <p className="text-xs text-slate-500">{r.guests.toLocaleString('vi-VN')} khách</p>}</div> },
            { key: 'status', header: 'Trạng thái', cell: (r) => {
              const hold = r.requestStatus === 'NEW' ? holds[r.requestId] : undefined
              if (hold && new Date(hold.until).getTime() > Date.now()) return (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">
                  <Lock className="size-3" />{hold.user_id === user.id ? 'Bạn đang mở' : `${userName(data, hold.user_id)} đang mở`}
                </span>
              )
              return (
                <div className="space-y-1.5">
                  {r.event ? <StatusBadge map={EVENT_STATUS} value={r.event.status} /> : <StatusBadge map={REQUEST_STATUS} value={r.requestStatus} />}
                  {r.event && ['IN_PROGRESS', 'PAUSED'].includes(r.event.status) && <div className="w-32 max-sm:ml-auto"><Progress value={r.event.progress} size="sm" showLabel /></div>}
                </div>
              )
            } },
            { key: 'amount', header: 'Số tiền', align: 'right', cell: (r) => <div className="text-right whitespace-nowrap"><p className="font-medium text-slate-900">{money(r.amount)}</p><p className="text-[11px] text-slate-500">{r.quoted ? 'theo báo giá' : 'ngân sách dự kiến'}</p></div> },
            { key: 'owner', header: 'Phụ trách', cell: (r) => <span className="text-xs whitespace-nowrap text-slate-600">{r.ownerId ? userName(data, r.ownerId) : 'Chưa có'}</span>, hideOnMobile: true },
            { key: 'sent', header: 'Gửi lúc', cell: (r) => <span className="text-xs whitespace-nowrap text-slate-500" title={dateTime(r.sentAt)}>{relative(r.sentAt)}</span>, hideOnMobile: true },
          ]}
        />
        <ServerPager page={page} pageSize={PAGE_SIZE} total={result.total} onChange={setPage} loading={loading} />
      </Card>
    </>
  )
}

const statusLabel = (r: LifecycleRow) => (r.event ? EVENT_STATUS[r.event.status] : REQUEST_STATUS[r.requestStatus]).label
