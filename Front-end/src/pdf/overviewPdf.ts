import type { Content } from 'pdfmake/interfaces'
import type { ApiReportOverview, ApiStatusCount } from '../data/api/contracts'
import { mapEventStatus, mapQuotationStatus, mapRequestStatus } from '../data/api/mapping'
import { EVENT_STATUS, QUOTATION_STATUS, REQUEST_STATUS } from '../constants/status'
import { C, heading, stats, table, vnd, type PdfDoc } from './pdf'

const month = (m: string) => { const [y, mm] = m.split('-'); return `${mm}/${y}` }

function byStatus(title: string, items: ApiStatusCount[], label: (status: string) => string): Content[] {
  const merged = [...items.reduce((map, s) => map.set(label(s.status), (map.get(label(s.status)) ?? 0) + s.count), new Map<string, number>())]
  return merged.length ? [heading(title), table(['Trạng thái', 'Số lượng'], ['*', 80], merged.map(([name, count]) => [name, String(count)]), [1])] : []
}

/** Báo cáo tổng quan (trang Báo cáo) */
export function overviewPdf(data: ApiReportOverview): PdfDoc {
  const months = data.monthly
  const range = months.length ? `${month(months[0]!.month)} – ${month(months.at(-1)!.month)}` : ''
  return {
    title: 'Báo cáo tổng quan', code: range, subtitle: data.scope === 'own' ? 'Các sự kiện phụ trách' : 'Toàn công ty', file: `Bao-cao-tong-quan-${range.replace(/[^\d]+/g, '-')}`, stamp: 'NỘI BỘ – KHÔNG GỬI KHÁCH HÀNG',
    content: [
      stats([{ label: 'Hồ sơ trong kỳ', value: String(data.funnel_requests) }, { label: 'Đã gửi báo giá', value: String(data.funnel_quoted) }, { label: 'Khách đồng ý', value: String(data.funnel_accepted) }, { label: 'Đã tạo sự kiện', value: String(data.funnel_events) }, { label: 'Tỷ lệ chốt', value: `${Math.round(data.win_rate * 100)}%` }]),
      stats([{ label: 'Doanh thu', value: `${vnd(data.revenue)} ₫` }, { label: 'Chi phí thực tế', value: `${vnd(data.actual_cost)} ₫` }, { label: `Lợi nhuận (${data.revenue ? Math.round((data.profit / data.revenue) * 100) : 0}%)`, value: `${vnd(data.profit)} ₫`, color: data.profit >= 0 ? C.green : C.red }]),
      heading('Theo tháng'),
      table(['Tháng', 'Hồ sơ mới', 'Báo giá đã gửi', 'Sự kiện tạo mới', 'Doanh thu (VNĐ)'], [60, '*', '*', '*', 110], months.map((m) => [month(m.month), String(m.requests), String(m.quotations), String(m.events), vnd(m.revenue)]), [1, 2, 3, 4]),
      ...byStatus('Sự kiện theo trạng thái', data.events_by_status, (s) => EVENT_STATUS[mapEventStatus(s)]?.label ?? s),
      ...byStatus('Hồ sơ yêu cầu theo trạng thái', data.requests_by_status, (s) => REQUEST_STATUS[mapRequestStatus(s)]?.label ?? s),
      ...byStatus('Báo giá theo trạng thái', data.quotations_by_status, (s) => { const q = mapQuotationStatus(s); return q ? QUOTATION_STATUS[q].label : s }),
    ],
  }
}
