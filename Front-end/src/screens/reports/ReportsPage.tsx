import { CalendarRange, FileText, Inbox, Percent, Printer, Wallet } from 'lucide-react'
import { BarChart, CompareBar, DonutChart } from '../../components/charts/Charts'
import { PageHeader } from '../../components/layout/PageHeader'
import { StatusBadge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card, CardHeader, StatCard } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { EVENT_STATUS, REQUEST_SOURCE } from '../../constants/status'
import { costSummary, latestQuotations, paymentSummary, userName } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import { can, PERM } from '../../app/permissions'
import { OverviewPanel } from '../dashboard/OverviewPanel'
import type { RequestSource } from '../../types/models'
import { compactMoney, money } from '../../utils/format'
import { monthlySeries } from '../dashboard/widgets'

const SOURCE_COLORS = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#a855f7']

const printButton = <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.print()}>In báo cáo</Button>

/** FR-30: báo cáo tổng quan cho Ban quản lý.
 *  T-703: chế độ API dùng `GET /reports/overview` (cùng nguồn với Dashboard → số liệu khớp) */
export function ReportsPage() {
  const { apiMode } = useStore()
  const user = useCurrentUser()
  if (apiMode && can(user, [PERM.EVENT_SUPERVISE, PERM.EVENT_MANAGE])) {
    return (
      <>
        <PageHeader
          title="Báo cáo tổng quan"
          description="Số liệu tổng hợp ở máy chủ: yêu cầu, báo giá, sự kiện, trạng thái xử lý và tài chính."
          breadcrumbs={[{ label: 'Dashboard', to: '/app' }, { label: 'Báo cáo' }]}
          actions={printButton}
        />
        <OverviewPanel detailed />
      </>
    )
  }
  return <DemoReports />
}

/** Chế độ demo: tính từ dữ liệu mẫu trong trình duyệt */
function DemoReports() {
  const { data } = useStore()
  const quotes = latestQuotations(data.quotations)
  const revenue = data.events.reduce((s, e) => s + e.contract_value, 0)
  const spent = data.events.reduce((s, e) => s + costSummary(data, e.id).spent, 0)
  const collected = data.events.reduce((s, e) => s + paymentSummary(data, e.id).paid, 0)
  const won = data.requests.filter((r) => ['AWAITING_APPROVAL', 'APPROVED', 'EVENT_CREATED'].includes(r.status)).length

  const sources = (Object.keys(REQUEST_SOURCE) as RequestSource[]).map((source, index) => ({
    label: REQUEST_SOURCE[source], value: data.requests.filter((r) => r.source === source).length, color: SOURCE_COLORS[index],
  })).filter((item) => item.value)

  const eventRows = data.events.map((event) => {
    const cost = costSummary(data, event.id)
    return { event, spent: cost.spent, profit: event.contract_value - cost.spent }
  })

  return (
    <>
      <PageHeader
        title="Báo cáo tổng quan"
        description="Số lượng yêu cầu, báo giá, sự kiện, trạng thái xử lý và tài chính cơ bản."
        breadcrumbs={[{ label: 'Dashboard', to: '/app' }, { label: 'Báo cáo' }]}
        actions={printButton}
      />

      <div className="stat-grid sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Yêu cầu" value={data.requests.length} icon={<Inbox className="size-5" />} />
        <StatCard label="Báo giá" value={quotes.length} icon={<FileText className="size-5" />} tone="blue" />
        <StatCard label="Sự kiện" value={data.events.length} icon={<CalendarRange className="size-5" />} tone="violet" />
        <StatCard label="Tỷ lệ chuyển đổi" value={`${Math.round((won / Math.max(1, data.requests.length)) * 100)}%`} icon={<Percent className="size-5" />} tone="amber" />
        <StatCard label="Doanh thu hợp đồng" value={compactMoney(revenue)} icon={<Wallet className="size-5" />} tone="green" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Xu hướng 6 tháng" description="Yêu cầu, báo giá và sự kiện mới" />
          <div className="p-5"><BarChart data={monthlySeries(data)} series={['Yêu cầu', 'Báo giá', 'Sự kiện']} /></div>
        </Card>
        <Card>
          <CardHeader title="Nguồn yêu cầu" description="Theo kênh tiếp nhận" />
          <div className="p-5"><DonutChart data={sources} centerValue={String(data.requests.length)} centerLabel="yêu cầu" /></div>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card>
          <CardHeader title="Tài chính tổng hợp" />
          <div className="space-y-5 p-5">
            <CompareBar label="Đã thu / Doanh thu" planned={revenue} actual={collected} format={compactMoney} />
            <CompareBar label="Chi phí / Ngân sách" planned={data.events.reduce((s, e) => s + e.budget, 0)} actual={spent} format={compactMoney} />
            <div className="rounded-lg bg-emerald-50 p-4">
              <p className="text-xs text-emerald-700">Lợi nhuận gộp ước tính</p>
              <p className="mt-1 text-2xl font-semibold text-emerald-900">{money(revenue - spent)}</p>
            </div>
          </div>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title="Hiệu quả từng sự kiện" />
          <DataTable rows={eventRows} rowKey={(r) => r.event.id} dense columns={[
            { key: 'name', header: 'Sự kiện', sort: (r) => r.event.name, cell: (r) => <div><p className="font-medium text-slate-900">{r.event.name}</p><p className="text-xs text-slate-500">{r.event.event_code} · {userName(data, r.event.event_manager_id)}</p></div> },
            { key: 'status', header: 'Trạng thái', cell: (r) => <StatusBadge map={EVENT_STATUS} value={r.event.status} />, hideOnMobile: true },
            { key: 'revenue', header: 'Doanh thu', align: 'right', sort: (r) => r.event.contract_value, cell: (r) => compactMoney(r.event.contract_value) },
            { key: 'spent', header: 'Chi phí', align: 'right', sort: (r) => r.spent, cell: (r) => compactMoney(r.spent), hideOnMobile: true },
            { key: 'profit', header: 'Lợi nhuận', align: 'right', sort: (r) => r.profit, cell: (r) => <span className="font-semibold text-emerald-600">{compactMoney(r.profit)}</span> },
          ]} />
        </Card>
      </div>
    </>
  )
}
