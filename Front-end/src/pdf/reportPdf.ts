import type { Content } from 'pdfmake/interfaces'
import type { CustomerReport, ReportContent, ReportFacts } from '../data/api/reports'
import type { EventRecord } from '../types/models'
import { date, dateTime, money } from '../utils/format'
import { C, columns, heading, para, signatures, stats, table, vnd, type PdfDoc } from './pdf'

const eventColumns = (event: EventRecord, manager: string) => columns(
  { title: 'Sự kiện', lines: [event.name, `${event.guest_count} khách`, event.location] },
  { title: 'Thời gian và phụ trách', lines: [`${dateTime(event.start_time)} – ${dateTime(event.end_time)}`, `Quản lý sự kiện: ${manager}`] },
)
const late = (days: number) => (days > 0 ? { text: `Trễ ${days} ngày`, color: C.red, bold: true } : { text: 'Đúng hạn', color: C.green })
const STATUS: Record<string, string> = { done: 'Xong', pending_review: 'Chờ xác nhận', in_progress: 'Đang làm', assigned: 'Đã giao', todo: 'Chưa giao', issue: 'Vướng mắc' }

/** Báo cáo tổng kết nội bộ: kết quả, đúng hạn / trễ, đúng ý / phải làm lại, thu – chi – lợi nhuận */
export function internalReportPdf(event: EventRecord, facts: ReportFacts, content: ReportContent, manager: string, approval?: { name: string; at: string } | null): PdfDoc {
  const f = facts
  const lateTotal = f.tasks_late + f.tasks_overdue
  const profitColor = f.profit >= 0 ? C.green : C.red
  const body: Content[] = [
    eventColumns(event, manager),
    stats([
      { label: 'Công việc hoàn thành', value: `${f.tasks_done}/${f.tasks_total}` }, { label: 'Đúng hạn', value: String(f.tasks_on_time), color: C.green },
      { label: 'Trễ hạn', value: String(lateTotal), color: lateTotal ? C.red : C.ink }, { label: 'Đạt ngay lần đầu', value: String(f.accepted_first_time), color: C.green },
      { label: 'Phải làm lại', value: String(f.reworked), color: f.reworked ? C.amber : C.ink },
    ]),
    stats([
      { label: 'Doanh thu trước VAT', value: money(f.revenue_net) }, { label: 'Đã thu (gồm VAT)', value: money(f.paid_total) }, { label: 'Đã chi', value: money(f.actual_cost) },
      { label: `Lợi nhuận${f.margin === null ? '' : ` (${f.margin}%)`}`, value: money(f.profit), color: profitColor },
    ]),
    heading('1. Đánh giá của quản lý sự kiện'),
    ...(content.result_summary.trim() ? [] : [{ text: 'Chưa có đánh giá.', color: C.muted, italics: true }]),
    ...para('Kết quả chung', content.result_summary), ...para('Điều làm đúng ý', content.done_well), ...para('Điều chưa đúng ý', content.not_as_expected),
    ...para('Giải trình chi phí', content.cost_note), ...para('Bài học rút ra', content.lessons),
    heading('2. Thu và chi'),
    table(['Nội dung', 'Số tiền (VNĐ)'], ['*', 120], [
      ['Giá trị hợp đồng và phát sinh, gồm VAT', vnd(f.revenue)], ['Khách đã thanh toán', vnd(f.paid_total)], ['Khách còn phải thanh toán', vnd(f.payment_remaining)],
      ['Dự toán chi phí', vnd(f.estimate_total)], ['Thực chi đã duyệt', vnd(f.actual_cost)], ['Khoản chi chờ duyệt', vnd(f.pending_cost)],
      [{ text: 'Lợi nhuận (doanh thu trước VAT trừ thực chi)', bold: true }, { text: vnd(f.profit), bold: true, color: profitColor }],
    ], [1]),
    heading('3. Chi phí theo hạng mục'),
    table(['Hạng mục', 'Dự toán', 'Thực chi', 'Còn lại'], ['*', 80, 80, 80], [
      ...f.cost_lines.map((l) => [l.name, vnd(l.estimated), vnd(l.actual), { text: vnd(l.estimated - l.actual), color: l.estimated < l.actual ? C.red : C.green }]),
      ...(f.unassigned_cost ? [['Khoản chi chưa gắn hạng mục', '—', vnd(f.unassigned_cost), '—']] : []),
      [{ text: 'Tổng', bold: true }, { text: vnd(f.estimate_total), bold: true }, { text: vnd(f.actual_cost), bold: true }, { text: vnd(f.estimate_total - f.actual_cost), bold: true, color: f.estimate_total < f.actual_cost ? C.red : C.green }],
    ], [1, 2, 3]),
    heading('4. Công việc'),
    table(['Công việc', 'Trạng thái', 'Hạn', 'Hoàn thành', 'Đúng hạn?', 'Làm lại', 'Thực chi'], ['*', 52, 50, 52, 54, 34, 58], f.tasks.map((t) => [
      { stack: [{ text: t.title, color: C.ink }, { text: t.phase, fontSize: 7.5, color: C.muted }, ...(t.return_reason ? [{ text: `Chưa đạt: ${t.return_reason}`, fontSize: 7.5, color: C.amber }] : [])] },
      STATUS[t.status] ?? t.status, date(t.due_date), date(t.finished_at), t.status !== 'done' && !t.days_late ? '—' : late(t.days_late),
      t.returned ? { text: `${t.returned} lần`, color: C.amber } : '—', t.actual ? vnd(t.actual) : '—',
    ]), [6]),
    heading('5. Vấn đề, thay đổi và phản hồi của khách'),
    { ul: [
      `${f.issues_total} vấn đề phát sinh, còn ${f.issues_open} chưa giải quyết`, `${f.changes_total} yêu cầu thay đổi, chấp nhận ${f.changes_accepted}`,
      `${f.customer_comments} góp ý của khách trên các công việc`, f.rating ? `Khách chấm ${f.rating}/5${f.rating_comment ? `: “${f.rating_comment}”` : ''}` : 'Khách chưa đánh giá',
    ] },
    signatures({ role: 'Quản lý sự kiện', name: manager }, { role: 'Quản lý chung', name: approval?.name }),
  ]
  return {
    title: 'Báo cáo tổng kết nội bộ', code: event.event_code, subtitle: approval ? `Đã duyệt ${dateTime(approval.at)}` : `Số liệu lúc ${dateTime(f.as_of)} · chưa duyệt`,
    file: `Bao-cao-noi-bo-${event.event_code}`, content: body, stamp: 'NỘI BỘ – KHÔNG GỬI KHÁCH HÀNG',
  }
}

/** Báo cáo gửi khách: kết quả bàn giao và thanh toán, không có chi phí nội bộ, cách làm hay việc trễ */
export function customerReportPdf(event: EventRecord, report: CustomerReport, manager: string): PdfDoc {
  return {
    title: 'Báo cáo sự kiện', code: event.event_code, subtitle: report.approved_at ? `Ngày ${date(report.approved_at)}` : `Cập nhật ${dateTime(new Date().toISOString())}`, file: `Bao-cao-su-kien-${event.event_code}`,
    content: [
      eventColumns(event, manager),
      stats([
        { label: 'Hạng mục hoàn thành', value: `${report.tasks_done}/${report.tasks_total}` }, { label: 'Hợp đồng và phát sinh', value: money(report.contract_total + report.change_total) },
        { label: 'Đã thanh toán', value: money(report.paid_total) }, { label: 'Còn phải thanh toán', value: money(report.remaining), color: report.remaining ? C.amber : C.green },
      ]),
      ...(report.summary ? [heading('Tổng kết'), { text: report.summary }] : []),
      heading('Kết quả đã bàn giao'),
      report.outputs.length
        ? table(['Hạng mục', 'Kết quả', 'Ngày xong'], [150, '*', 60], report.outputs.map((o) => [{ stack: [{ text: o.title, bold: true, color: C.ink }, { text: o.phase, fontSize: 7.5, color: C.muted }] }, o.output, date(o.finished_at)]))
        : { text: 'Chưa có kết quả được công bố.', color: C.muted },
      ...(report.recommendation ? [heading('Đề xuất cho lần sau'), { text: report.recommendation }] : []),
      signatures({ role: 'Đại diện khách hàng' }, { role: 'Đại diện Evora', name: manager }),
    ],
  }
}
