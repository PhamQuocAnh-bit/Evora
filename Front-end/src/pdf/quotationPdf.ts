import type { Content, TableCell } from 'pdfmake/interfaces'
import { DETAIL_KIND, financeCheck, MARGIN_LEVEL, type ApiPackage } from '../data/api/operations'
import { quotationBreakdown, quotationCost, quotationGroups } from '../data/selectors'
import type { Customer, EventRequest, Quotation, QuotationItem } from '../types/models'
import { date, dateTime, money, num } from '../utils/format'
import { staffingTotal, visibleDetails } from '../screens/quotations/staffing'
import { C, columns, heading, para, signatures, stats, table, totals, vnd, type PdfDoc } from './pdf'

type Audience = 'customer' | 'internal'

function itemRows(items: QuotationItem[], audience: Audience): TableCell[][] {
  const internal = audience === 'internal'
  const cols = internal ? 9 : 7
  return quotationGroups(items).flatMap((group, g) => [
    [{ text: String(g + 1), bold: true, fillColor: C.tint, color: C.brand }, { text: group.name.toUpperCase(), bold: true, fillColor: C.tint, color: C.ink, colSpan: cols - 2, fontSize: 8 }, ...Array.from({ length: cols - 3 }, () => ({ text: '' })), { text: vnd(group.total), bold: true, fillColor: C.tint, color: C.ink }] as TableCell[],
    ...group.items.map((item, i): TableCell[] => {
      const days = item.days ?? 1
      const amount = item.quantity * days * item.unit_price
      const details = (audience === 'customer' ? visibleDetails(item) : item.details ?? [])
        .map((d) => ({ text: `+ ${DETAIL_KIND[d.kind]}: ${d.name}${d.quantity ? ` – ${d.quantity} ${d.unit ?? ''}` : ''}${internal && d.customer_visible ? '  [khách xem]' : ''}`, fontSize: 7.5, color: C.muted }))
      const cost = item.unit_cost ?? 0
      return [
        `${g + 1}.${i + 1}`,
        { stack: [{ text: item.name, bold: true, color: C.ink }, ...(item.description ? [{ text: item.description, fontSize: 8, color: C.muted }] : []), ...details] },
        item.unit, num(item.quantity), num(days), vnd(item.unit_price),
        ...(internal ? [vnd(cost), { text: item.unit_price ? `${(((item.unit_price - cost) / item.unit_price) * 100).toFixed(0)}%` : '—' }] : []),
        { text: vnd(amount), bold: true, color: C.ink },
      ]
    }),
  ])
}

const itemTable = (items: QuotationItem[], audience: Audience) => audience === 'internal'
  ? table(['#', 'Hạng mục', 'ĐVT', 'SL', 'Ngày', 'Đơn giá', 'Giá vốn', 'Lãi', 'Thành tiền'], [22, '*', 32, 24, 26, 54, 54, 26, 62], itemRows(items, audience), [3, 4, 5, 6, 7, 8])
  : table(['#', 'Hạng mục', 'ĐVT', 'SL', 'Ngày', 'Đơn giá', 'Thành tiền'], [24, '*', 38, 28, 28, 62, 72], itemRows(items, audience), [3, 4, 5, 6])

/** Bản khách hàng: không có giá vốn, biên lợi nhuận, chi tiết chưa đánh dấu. Bản nội bộ: đủ mọi số liệu, in dấu "không gửi khách". */
export function quotationPdf(quote: Quotation, request: EventRequest, customer: Customer | undefined, audience: Audience): PdfDoc {
  const b = quotationBreakdown(quote)
  const internal = audience === 'internal'
  const cost = quotationCost(quote)
  const fin = financeCheck(b.taxable, cost)
  const staff = staffingTotal(quote.items)
  const content: Content[] = [
    columns(
      { title: 'Khách hàng', lines: [customer?.name ?? request.requester_name, `${request.requester_name} · ${request.requester_phone}`, request.requester_email] },
      { title: 'Sự kiện', lines: [request.event_type, `${dateTime(request.expected_start_time)} · ${num(request.guest_count)} khách`, request.expected_location] },
    ),
    ...(internal ? [stats([
      { label: 'Giá trị trước VAT', value: money(b.taxable) }, { label: 'Tổng giá vốn', value: money(cost) },
      { label: 'Lãi gộp', value: money(b.taxable - cost), color: b.taxable >= cost ? C.green : C.red }, { label: `Biên · ${MARGIN_LEVEL[fin.level].label}`, value: fin.margin === null ? '—' : `${fin.margin.toFixed(1)}%` },
    ])] : []),
    heading('Hạng mục dịch vụ'), itemTable(quote.items, audience),
    totals([
      { label: 'Tổng các nhóm', value: vnd(b.subtotal) },
      ...(staff > 0 ? [{ label: 'Trong đó chi phí nhân sự', value: vnd(staff) }] : []),
      ...b.charges.map((c) => ({ label: `${c.name}${c.mode === 'percent' ? ` (${c.value}%)` : ''}`, value: vnd(c.amount) })),
      ...(quote.discount > 0 ? [{ label: 'Chiết khấu', value: vnd(-quote.discount) }] : []),
      { label: 'Giá trị trước VAT', value: vnd(b.taxable) }, { label: `VAT ${quote.vat_rate}%`, value: vnd(b.vat) },
      ...(quote.adjustments ?? []).map((a) => ({ label: a.name, value: vnd(a.amount) })),
      { label: 'Tổng cộng (VNĐ)', value: vnd(b.total), strong: true },
    ]),
    heading('Điều kiện áp dụng'),
    ...para('Phương thức thanh toán', quote.payment_method), ...para('Các giai đoạn thanh toán', quote.payment_schedule || quote.payment_terms),
    ...para('Chi phí đã bao gồm', quote.included_costs), ...para('Chi phí chưa bao gồm', quote.excluded_costs),
    ...para('Điều kiện cung cấp dịch vụ', quote.service_conditions), ...para('Lưu ý', quote.customer_notes), ...para('Ghi chú', quote.note),
    ...(internal ? [] : [signatures({ role: 'Đại diện khách hàng' }, { role: 'Đại diện Evora' })]),
  ]
  return {
    title: internal ? 'Báo giá nội bộ' : 'Báo giá dịch vụ', code: `${quote.quotation_code}-v${quote.version}`, subtitle: `Ngày lập ${date(quote.created_at)} · Hiệu lực đến ${date(quote.valid_until)}`,
    file: `${internal ? 'Bao-gia-noi-bo' : 'Bao-gia'}-${quote.quotation_code}-v${quote.version}`, content, stamp: internal ? 'NỘI BỘ – KHÔNG GỬI KHÁCH HÀNG' : undefined,
  }
}

export const packageItems = (pkg: ApiPackage): QuotationItem[] => pkg.items.map((i, index) => ({
  id: i.id ?? String(index), name: i.item_name, description: i.description ?? undefined, unit: i.unit ?? 'Gói', quantity: i.quantity, days: i.days, unit_price: i.unit_price, unit_cost: i.unit_cost,
  category: i.category ?? undefined, details: i.details, note: i.note ?? undefined,
}))

/** Bảng giá của gói có sẵn – luôn là bản gửi khách */
export function packagePdf(pkg: ApiPackage): PdfDoc {
  const items = packageItems(pkg)
  const subtotal = items.reduce((sum, i) => sum + i.quantity * (i.days ?? 1) * i.unit_price, 0)
  const staff = staffingTotal(items)
  return {
    title: 'Bảng giá gói sự kiện', code: pkg.code, file: `Goi-su-kien-${pkg.code}`,
    content: [
      { text: pkg.name, fontSize: 14, bold: true, color: C.ink }, ...(pkg.description ? [{ text: pkg.description, margin: [0, 2, 0, 6] as [number, number, number, number] }] : []),
      stats([{ label: 'Loại sự kiện', value: pkg.event_type }, { label: 'Số khách', value: `${pkg.guest_count} khách` }, { label: 'Thời lượng', value: `${pkg.duration_hours} giờ` }, { label: `Trọn gói (VAT ${pkg.vat_rate}%)`, value: money(pkg.price_total), color: C.brand }]),
      heading('Hạng mục trong gói'), itemTable(items, 'customer'),
      totals([{ label: 'Tổng các nhóm', value: vnd(subtotal) }, ...(staff > 0 ? [{ label: 'Trong đó chi phí nhân sự', value: vnd(staff) }] : []), { label: `VAT ${pkg.vat_rate}%`, value: vnd(pkg.price_total - subtotal) }, { label: 'Giá trọn gói (VNĐ)', value: vnd(pkg.price_total), strong: true }]),
      { text: 'Giá áp dụng cho quy mô ghi trên; số lượng và hạng mục được điều chỉnh theo yêu cầu khi lập báo giá chính thức.', italics: true, fontSize: 8, color: C.muted },
    ],
  }
}
