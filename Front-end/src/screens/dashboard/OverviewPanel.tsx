import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, ArrowRight, CalendarRange, FileText, Inbox, RefreshCw, TrendingUp, Wallet } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Alert, Card, CardHeader, EmptyState } from '../../components/ui/Card'
import { Segmented } from '../../components/ui/Form'
import type { ApiReportOverview, ApiStatusCount } from '../../data/api/contracts'
import { reportApi } from '../../data/api/endpoints'
import { mapEventStatus, mapQuotationStatus, mapRequestStatus } from '../../data/api/mapping'
import { EVENT_STATUS, QUOTATION_STATUS, REQUEST_STATUS } from '../../constants/status'
import { PdfButton } from '../../pdf/PdfButton'
import { cn, compactMoney, money } from '../../utils/format'
import { Funnel, Sparkline, TrendChart, monthLabel } from './OverviewCharts'

type Period = '3' | '6' | '12'
const PERIODS: { value: Period; label: string }[] = [{ value: '3', label: '3 tháng' }, { value: '6', label: '6 tháng' }, { value: '12', label: '12 tháng' }]

/** Ngày đầu tháng cách đây (n-1) tháng, định dạng YYYY-MM-DD theo giờ máy */
const fromMonths = (n: number) => {
  const d = new Date()
  const first = new Date(d.getFullYear(), d.getMonth() - (n - 1), 1)
  return `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}-01`
}

/** Thẻ KPI: số liệu lớn, chú thích, đường xu hướng – nhấn mạnh bằng gradient thương hiệu */
function Kpi({ label, value, hint, icon, trend, accent }: { label: string; value: string; hint: string; icon: React.ReactNode; trend?: number[]; accent: string }) {
  return (
    <Card className="relative overflow-hidden p-4 sm:p-5">
      <div className={cn('absolute inset-x-0 top-0 h-1', accent)} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-slate-500 sm:text-sm">{label}</p>
          <p className="mt-1.5 text-2xl sm:mt-2 sm:text-3xl font-semibold tracking-tight text-slate-900 tabular-nums">{value}</p>
        </div>
        <span className={cn('hidden size-10 shrink-0 items-center sm:flex justify-center rounded-xl text-white shadow-sm', accent)}>{icon}</span>
      </div>
      <p className="mt-2 text-xs text-slate-500">{hint}</p>
      {trend && <Sparkline values={trend} className="mt-2 text-brand-600" />}
    </Card>
  )
}

function Skeleton() {
  return (
    <div className="animate-pulse space-y-6" aria-busy="true" aria-label="Đang tải báo cáo">
      <div className="stat-grid sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-40 rounded-2xl bg-slate-200/70" />)}</div>
      <div className="grid gap-6 xl:grid-cols-3"><div className="h-80 rounded-2xl bg-slate-200/70 xl:col-span-2" /><div className="h-80 rounded-2xl bg-slate-200/70" /></div>
    </div>
  )
}

/** Thanh tỷ lệ theo trạng thái (gộp các mã máy chủ cùng nhãn hiển thị) */
function StatusBars({ items, label, empty }: { items: ApiStatusCount[]; label: (status: string) => string; empty: string }) {
  const merged = [...items.reduce((map, s) => map.set(label(s.status), (map.get(label(s.status)) ?? 0) + s.count), new Map<string, number>())]
  const total = merged.reduce((sum, [, count]) => sum + count, 0)
  return (
    <ul className="space-y-2 p-5">
      {merged.length === 0 && <li className="text-sm text-slate-500">{empty}</li>}
      {merged.map(([name, count]) => (
        <li key={name} className="flex items-center gap-3 text-sm">
          <span className="w-32 shrink-0 truncate text-slate-700 sm:w-40" title={name}>{name}</span>
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-brand-500" style={{ width: `${(count / Math.max(1, total)) * 100}%` }} /></span>
          <span className="w-8 text-right font-medium tabular-nums">{count}</span>
        </li>
      ))}
    </ul>
  )
}

/** FR-30 / T-701: tổng quan từ dữ liệu thật (`GET /reports/overview`) – Quản lý/Admin toàn bộ, QLSK sự kiện mình phụ trách.
 *  `detailed` (trang Báo cáo, T-703): thêm phân bố trạng thái hồ sơ / báo giá */
export function OverviewPanel({ detailed = false }: { detailed?: boolean }) {
  const [period, setPeriod] = useState<Period>('6')
  const [data, setData] = useState<ApiReportOverview | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      setData(await reportApi.overview({ from: fromMonths(Number(period)) }))
    } catch (e) {
      setError((e as Error).message)
    }
  }, [period])
  useEffect(() => { void load() }, [load])

  if (error) return <Alert tone="red" icon={<AlertTriangle className="size-4" />} title="Không tải được báo cáo">{error} <Button size="sm" variant="secondary" icon={<RefreshCw className="size-4" />} onClick={() => void load()}>Tải lại</Button></Alert>
  if (!data) return <Skeleton />

  const months = data.monthly
  const thisMonth = months.at(-1)
  const lastMonth = months.at(-2)
  const revenueDelta = thisMonth && lastMonth && lastMonth.revenue ? Math.round(((thisMonth.revenue - lastMonth.revenue) / lastMonth.revenue) * 100) : null
  const empty = data.funnel_requests === 0 && data.events_active === 0 && data.revenue === 0
  const margin = data.revenue ? Math.round((data.profit / data.revenue) * 100) : 0

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{data.scope === 'own' ? 'Số liệu các sự kiện bạn phụ trách' : 'Số liệu toàn công ty'} · {monthLabel(months[0]?.month ?? '')} – {monthLabel(thisMonth?.month ?? '')}</p>
        <div className="flex flex-wrap items-center gap-3">
          <Segmented value={period} onChange={setPeriod} options={PERIODS} />
          {detailed && <PdfButton make={async () => (await import('../../pdf/overviewPdf')).overviewPdf(data)} />}
        </div>
      </div>

      <div className="stat-grid sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Yêu cầu mới chờ tiếp nhận" value={String(data.new_requests)} hint={`${data.funnel_requests} hồ sơ trong kỳ`} icon={<Inbox className="size-5" />} trend={months.map((m) => m.requests)} accent="bg-gradient-to-br from-violet-500 to-brand-700" />
        <Kpi label="Báo giá chờ khách phản hồi" value={String(data.quotations_awaiting)} hint={`Tỷ lệ chốt ${Math.round(data.win_rate * 100)}% trong kỳ`} icon={<FileText className="size-5" />} trend={months.map((m) => m.quotations)} accent="bg-gradient-to-br from-fuchsia-500 to-pink-600" />
        <Kpi label="Sự kiện đang triển khai" value={String(data.events_active)} hint={data.plans_awaiting ? `${data.plans_awaiting} kế hoạch chờ xác nhận` : 'Không có kế hoạch chờ xác nhận'} icon={<CalendarRange className="size-5" />} trend={months.map((m) => m.events)} accent="bg-gradient-to-br from-orange-400 to-rose-500" />
        <Kpi label="Doanh thu tháng này" value={compactMoney(thisMonth?.revenue ?? 0)} hint={revenueDelta === null ? 'Giá trị báo giá đã chốt của sự kiện tạo trong tháng' : `${revenueDelta >= 0 ? '▲' : '▼'} ${Math.abs(revenueDelta)}% so với tháng trước`} icon={<Wallet className="size-5" />} trend={months.map((m) => m.revenue)} accent="bg-gradient-to-br from-emerald-500 to-teal-600" />
      </div>

      {/* Dashboard chỉ giữ số liệu chính; biểu đồ, tài chính, phân bố trạng thái nằm ở trang Báo cáo */}
      {!detailed ? (
        <Link to="/app/reports" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">Xem báo cáo chi tiết <ArrowRight className="size-4" /></Link>
      ) : empty ? (
        <Card><EmptyState title="Chưa có dữ liệu trong kỳ" description="Khi có yêu cầu, báo giá và sự kiện, biểu đồ xu hướng và phễu chuyển đổi sẽ hiển thị tại đây." icon={<TrendingUp className="size-6" />} /></Card>
      ) : (
        <>
          <div className="grid gap-6 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader title="Xu hướng theo tháng" description="Hồ sơ mới, báo giá đã gửi, sự kiện tạo mới và doanh thu" />
              <div className="p-5"><TrendChart data={months} /></div>
            </Card>
            <Card>
              <CardHeader title="Phễu chuyển đổi" description="Hồ sơ trong kỳ đi đến đâu" />
              <div className="p-5">
                <Funnel steps={[
                  { label: 'Hồ sơ yêu cầu', value: data.funnel_requests, hint: 'Tiếp nhận' },
                  { label: 'Đã gửi báo giá', value: data.funnel_quoted, hint: 'Báo giá' },
                  { label: 'Khách đồng ý', value: data.funnel_accepted, hint: 'Chốt' },
                  { label: 'Đã tạo sự kiện', value: data.funnel_events, hint: 'Sự kiện' },
                ]} />
              </div>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Tài chính trong kỳ" description="Doanh thu = giá trị báo giá đã chốt của sự kiện (trừ sự kiện hủy)" />
              <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-b-xl bg-slate-100 sm:grid-cols-3">
                {[
                  { label: 'Doanh thu', value: data.revenue, tone: 'text-slate-900' },
                  { label: 'Chi phí thực tế', value: data.actual_cost, tone: 'text-slate-900' },
                  { label: `Lợi nhuận (${margin}%)`, value: data.profit, tone: data.profit >= 0 ? 'text-emerald-600' : 'text-red-600' },
                ].map((item) => (
                  <div key={item.label} className="bg-white p-5"><dt className="text-xs text-slate-500">{item.label}</dt><dd className={cn('mt-1 text-xl font-semibold tabular-nums', item.tone)} title={money(item.value)}>{compactMoney(item.value)}</dd></div>
                ))}
              </dl>
            </Card>
            <Card>
              <CardHeader title="Sự kiện theo trạng thái" description="Sự kiện tạo trong kỳ" />
              <StatusBars items={data.events_by_status} label={(s) => EVENT_STATUS[mapEventStatus(s)]?.label ?? s} empty="Chưa có sự kiện trong kỳ." />
            </Card>
          </div>

          {/* T-703: trang Báo cáo – thêm phân bố trạng thái hồ sơ và báo giá trong kỳ */}
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader title="Hồ sơ yêu cầu theo trạng thái" description="Hồ sơ tạo trong kỳ" />
                <StatusBars items={data.requests_by_status} label={(s) => REQUEST_STATUS[mapRequestStatus(s)]?.label ?? s} empty="Chưa có hồ sơ trong kỳ." />
              </Card>
              <Card>
                <CardHeader title="Báo giá theo trạng thái" description="Báo giá đã gửi trong kỳ" />
                <StatusBars items={data.quotations_by_status} label={(s) => { const q = mapQuotationStatus(s); return q ? QUOTATION_STATUS[q].label : s }} empty="Chưa gửi báo giá nào trong kỳ." />
              </Card>
            </div>
        </>
      )}
    </div>
  )
}
