import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { RotateCcw } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { Input, SearchInput, Select } from '../../components/ui/Form'
import { ServerPager } from '../../components/ui/ServerPager'
import type { Tone } from '../../constants/status'
import type { ApiActivity, ApiActivityPage } from '../../data/api/contracts'
import { reportApi } from '../../data/api/endpoints'
import { useStore } from '../../data/store'
import { dateTime, relative } from '../../utils/format'
import { actorName, describe, target } from '../dashboard/LiveActivityFeed'

const PAGE_SIZE = 20

const TYPES: Record<string, { label: string; tone: Tone }> = {
  event_request: { label: 'Hồ sơ yêu cầu', tone: 'blue' },
  quotation: { label: 'Báo giá', tone: 'amber' },
  event: { label: 'Sự kiện', tone: 'indigo' },
  event_plan: { label: 'Kế hoạch', tone: 'violet' },
  task: { label: 'Công việc', tone: 'green' },
  payment_installment: { label: 'Thanh toán', tone: 'teal' },
  issue: { label: 'Vấn đề', tone: 'red' },
}

/** Lịch sử toàn bộ hồ sơ, báo giá, sự kiện, kế hoạch, công việc (status_histories) – Quản lý thấy tất cả, QLSK thấy phần mình phụ trách */
export function HistoryPage() {
  const { data } = useStore()
  const [type, setType] = useState('')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<ApiActivityPage | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  // Gõ xong 300 ms mới tìm
  useEffect(() => { const t = setTimeout(() => setSearch(query.trim()), 300); return () => clearTimeout(t) }, [query])
  useEffect(() => { setPage(1) }, [type, search, from, to])
  useEffect(() => {
    let alive = true
    setLoading(true)
    reportApi.activity({ limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, entity_type: type || undefined, q: search || undefined, from: from || undefined, to: to || undefined })
      .then((r) => { if (alive) { setResult(r); setError('') } })
      .catch((e: Error) => { if (alive) setError(e.message) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [type, search, from, to, page])

  const filtered = !!(type || search || from || to)
  const reset = () => { setType(''); setQuery(''); setFrom(''); setTo('') }

  return (
    <>
      <PageHeader title="Lịch sử sự kiện" description={result?.scope === 'own' ? 'Hoạt động trên các sự kiện bạn phụ trách (kể cả hồ sơ, báo giá liên quan).' : 'Toàn bộ thay đổi trạng thái của hồ sơ, báo giá, sự kiện, kế hoạch và công việc.'} />
      <Card>
        <div className="grid grid-cols-2 items-center gap-2 border-b border-slate-100 p-3 text-sm sm:flex sm:flex-wrap">
          <div className="col-span-2 sm:w-44"><Select value={type} onChange={(e) => setType(e.target.value)} placeholder="Mọi đối tượng" options={Object.entries(TYPES).map(([value, t]) => ({ value, label: t.label }))} aria-label="Loại đối tượng" /></div>
          <div className="col-span-2 min-w-0 sm:w-64"><SearchInput className="sm:w-full" value={query} onChange={setQuery} placeholder="Tìm tên sự kiện, mã báo giá, ghi chú..." /></div>
          <span className="-mb-1 text-slate-500 sm:mb-0 sm:ml-1">Từ ngày</span>
          <span className="-mb-1 text-slate-500 sm:hidden">Đến ngày</span>
          <div className="sm:w-40"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Từ ngày" /></div>
          <span className="hidden text-slate-500 sm:inline">đến</span>
          <div className="sm:w-40"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Đến ngày" /></div>
          {filtered && <Button className="col-span-2" variant="ghost" icon={<RotateCcw className="size-4" />} onClick={reset}>Đặt lại</Button>}
        </div>
        {error && <p className="border-b border-red-100 bg-red-50 px-4 py-2 text-sm text-red-700">Không tải được lịch sử: {error}</p>}
        <DataTable<ApiActivity>
          rows={result?.items ?? []}
          rowKey={(r) => r.id}
          pageSize={PAGE_SIZE}
          empty={{ title: loading ? 'Đang tải…' : 'Chưa có hoạt động', description: loading ? undefined : filtered ? 'Thử đổi bộ lọc.' : undefined }}
          columns={[
            { key: 'target', header: 'Đối tượng', cell: (r) => { const t = target(r); return <Link to={t.to} className="block min-w-44 font-medium text-slate-900 hover:text-brand-600">{t.label}</Link> } },
            { key: 'time', header: 'Thời gian', cell: (r) => <div className="text-xs whitespace-nowrap"><p className="text-slate-700">{dateTime(r.created_at)}</p><p className="text-slate-500">{relative(r.created_at)}</p></div> },
            { key: 'type', header: 'Loại', cell: (r) => <Badge tone={TYPES[r.entity_type]?.tone ?? 'gray'} dot={false}>{TYPES[r.entity_type]?.label ?? r.entity_type}</Badge> },
            { key: 'action', header: 'Hoạt động', cell: (r) => <span className="block min-w-36 text-slate-700">{describe(r)}</span> },
            { key: 'note', header: 'Ghi chú', cell: (r) => <span className="line-clamp-2 text-xs text-slate-500" title={r.note ?? undefined}>{r.note ?? '—'}</span>, hideOnMobile: true },
            { key: 'actor', header: 'Người thực hiện', cell: (r) => <span className="text-xs whitespace-nowrap text-slate-600">{actorName(data, r)}</span> },
          ]}
        />
        <ServerPager page={page} pageSize={PAGE_SIZE} total={result?.total ?? 0} onChange={setPage} loading={loading} />
      </Card>
    </>
  )
}
