import { LogoMark, Wordmark } from '../../components/layout/Logo'
import { BRAND } from '../../constants/brand'
import { quotationBreakdown, quotationGroups } from '../../data/selectors'
import type { Customer, EventRequest, Quotation } from '../../types/models'
import { DETAIL_KIND } from '../../data/api/operations'
import { date, dateTime, money, num } from '../../utils/format'
import { staffingTotal, visibleDetails } from './staffing'

export type QuoteAudience = 'customer' | 'internal'

/**
 * Văn bản báo giá dùng chung cho hệ thống nội bộ và cổng khách hàng.
 * `customer`: đúng những gì khách nhận (chỉ dòng chi tiết đã đánh dấu, không giá vốn). `internal`: thêm giá vốn, lãi và mọi dòng chi tiết.
 */
export function QuotationDocument({ quote, request, customer, audience = 'customer' }: { quote: Quotation; request: EventRequest; customer?: Customer; audience?: QuoteAudience }) {
  const internal = audience === 'internal'
  const staffing = staffingTotal(quote.items)
  const b = quotationBreakdown(quote)
  const groups = quotationGroups(quote.items)
  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card">
      <div className="h-1.5 bg-brand-gradient" />
      {internal && <p className="bg-red-600 px-6 py-2 text-xs font-semibold tracking-wide text-white uppercase sm:px-8">Bản nội bộ – có giá vốn và lợi nhuận, không gửi khách hàng</p>}
      <div className="flex flex-col gap-6 border-b border-slate-100 p-6 sm:flex-row sm:justify-between sm:p-8">
        <div className="flex items-start gap-3">
          <LogoMark className="size-11" />
          <div>
            <Wordmark />
            <p className="mt-1.5 text-xs text-slate-500">{BRAND.legalName}</p>
            <p className="text-xs text-slate-500">{BRAND.address} · {BRAND.hotline}</p>
          </div>
        </div>
        <div className="text-sm sm:text-right">
          <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase">{internal ? 'Báo giá nội bộ' : 'Báo giá dịch vụ'}</p>
          <p className="mt-1 text-xl font-semibold text-slate-900">{quote.quotation_code}-v{quote.version}</p>
          <p className="mt-1 text-slate-500">Ngày lập {date(quote.created_at)} · Hiệu lực đến {date(quote.valid_until)}</p>
        </div>
      </div>
      <div className="grid gap-6 p-6 sm:grid-cols-2 sm:p-8">
        <div>
          <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase">Khách hàng</p>
          <p className="mt-2 font-semibold text-slate-900">{customer?.name ?? request.requester_name}</p>
          <p className="text-sm text-slate-600">{request.requester_name} · {request.requester_phone}</p>
          <p className="text-sm text-slate-600">{request.requester_email}</p>
        </div>
        <div>
          <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase">Sự kiện</p>
          <p className="mt-2 font-semibold text-slate-900">{request.event_type}</p>
          <p className="text-sm text-slate-600">{dateTime(request.expected_start_time)} · {num(request.guest_count)} khách</p>
          <p className="text-sm text-slate-600">{request.expected_location}</p>
        </div>
      </div>
      <div className="scrollbar-thin overflow-x-auto px-2 sm:px-8">
        <table className="stack-table w-full min-w-[560px] text-sm">
          <thead className="border-y border-slate-200 text-xs font-semibold tracking-wide text-slate-500 uppercase">
            <tr><th className="py-3 text-left">#</th><th className="py-3 text-left">Hạng mục</th><th className="py-3 text-left">ĐVT</th><th className="py-3 text-right">SL</th><th className="py-3 text-right">Ngày</th><th className="py-3 text-right">Đơn giá</th>{internal && <th className="py-3 text-right">Giá vốn</th>}<th className="py-3 text-right">Thành tiền</th></tr>
          </thead>
          {groups.map((group, g) => (
            <tbody key={group.name} className="divide-y divide-slate-100">
              {/* Nhóm hạng mục (1, 2, 3…), hạng mục đánh số theo nhóm (1.1, 1.2…) + tổng nhóm; chi tiết setup / nhân sự / vật tư bao gồm trong hạng mục */}
              <tr className="bg-slate-50"><td className="px-2 py-2 text-xs font-semibold text-slate-600">{g + 1}</td><td colSpan={internal ? 6 : 5} className="py-2 text-xs font-semibold tracking-wide text-slate-600 uppercase">{group.name}</td><td className="py-2 text-right text-xs font-semibold text-slate-700 tabular-nums">{num(group.total)}</td></tr>
              {group.items.map((item, index) => (
                <tr key={item.id} className="align-top">
                  <td className="self-start py-3 pr-2 pl-2 text-slate-500 tabular-nums">{g + 1}.{index + 1}</td>
                  <td className="stack-main py-3 pl-4">
                    <p className="font-medium text-slate-900">{item.name}</p>
                    {item.description && <p className="mt-0.5 text-xs text-slate-500">{item.description}</p>}
                    {(internal ? item.details ?? [] : visibleDetails(item)).length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
                        {(internal ? item.details ?? [] : visibleDetails(item)).map((d, i) => <li key={i}>+ <span className="text-slate-500">{DETAIL_KIND[d.kind]}:</span> {d.name}{d.quantity ? ` – ${d.quantity} ${d.unit ?? ''}` : ''}{internal && <span className={d.customer_visible ? 'ml-1.5 font-medium text-emerald-700' : 'ml-1.5 text-slate-400'}>{d.customer_visible ? 'Khách xem được' : 'Chỉ nội bộ'}</span>}</li>)}
                      </ul>
                    )}
                  </td>
                  <td className="stack-hide py-3 text-slate-600">{item.unit}</td>
                  <td data-label="Số lượng" className="py-3 text-right tabular-nums"><span>{num(item.quantity)}<span className="stack-only"> {item.unit}{(item.days ?? 1) > 1 && ` × ${item.days} ngày`}</span></span></td>
                  <td className="stack-hide py-3 text-right tabular-nums">{num(item.days ?? 1)}</td>
                  <td data-label="Đơn giá" className="py-3 text-right tabular-nums">{num(item.unit_price)}</td>
                  {internal && <td data-label="Giá vốn" className="py-3 text-right text-slate-500 tabular-nums">{num(item.unit_cost ?? 0)}</td>}
                  <td data-label="Thành tiền" className="py-3 text-right font-medium tabular-nums">{num(item.quantity * (item.days ?? 1) * item.unit_price)}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <div className="flex justify-end p-6 sm:p-8">
        <dl className="w-full max-w-xs space-y-2 text-sm">
          <div className="flex justify-between"><dt className="text-slate-500">Tổng các nhóm</dt><dd className="tabular-nums">{money(b.subtotal)}</dd></div>
          {staffing > 0 && <div className="flex justify-between text-xs"><dt className="pl-3 text-slate-500">Trong đó chi phí nhân sự</dt><dd className="text-slate-600 tabular-nums">{money(staffing)}</dd></div>}
          {b.charges.map((c, i) => <div key={i} className="flex justify-between"><dt className="text-slate-500">{c.name}{c.mode === 'percent' ? ` (${c.value}%)` : ''}</dt><dd className="tabular-nums">{money(c.amount)}</dd></div>)}
          {quote.discount > 0 && <div className="flex justify-between"><dt className="text-slate-500">Chiết khấu</dt><dd className="text-emerald-600 tabular-nums">−{money(quote.discount)}</dd></div>}
          {(b.chargesTotal > 0 || quote.discount > 0) && <div className="flex justify-between"><dt className="text-slate-500">Giá trị trước VAT</dt><dd className="tabular-nums">{money(b.taxable)}</dd></div>}
          <div className="flex justify-between"><dt className="text-slate-500">VAT {quote.vat_rate}%</dt><dd className="tabular-nums">{money(b.vat)}</dd></div>
          {(quote.adjustments ?? []).map((a, i) => <div key={i} className="flex justify-between"><dt className="text-slate-500">{a.name}</dt><dd className="tabular-nums">{a.amount < 0 ? '−' : '+'}{money(Math.abs(a.amount))}</dd></div>)}
          <div className="flex items-end justify-between border-t border-slate-200 pt-3"><dt className="font-semibold">Tổng cộng</dt><dd className="text-brand-gradient text-xl font-bold tabular-nums">{money(b.total)}</dd></div>
        </dl>
      </div>
      <div className="space-y-3 border-t border-slate-100 bg-slate-50/60 p-6 text-sm sm:p-8">
        {quote.payment_method && <p><b className="text-slate-900">Phương thức thanh toán:</b> <span className="text-slate-600">{quote.payment_method}</span></p>}
        <p><b className="text-slate-900">Các giai đoạn thanh toán:</b> <span className="whitespace-pre-line text-slate-600">{quote.payment_schedule || quote.payment_terms || '—'}</span></p>
        {quote.included_costs && <p><b className="text-slate-900">Chi phí đã bao gồm:</b> <span className="whitespace-pre-line text-slate-600">{quote.included_costs}</span></p>}
        {quote.excluded_costs && <p><b className="text-slate-900">Chi phí chưa bao gồm:</b> <span className="whitespace-pre-line text-slate-600">{quote.excluded_costs}</span></p>}
        {quote.service_conditions && <p><b className="text-slate-900">Điều kiện cung cấp dịch vụ:</b> <span className="whitespace-pre-line text-slate-600">{quote.service_conditions}</span></p>}
        {quote.customer_notes && <p><b className="text-slate-900">Lưu ý cho khách hàng:</b> <span className="whitespace-pre-line text-slate-600">{quote.customer_notes}</span></p>}
        {quote.note && <p><b className="text-slate-900">Ghi chú:</b> <span className="whitespace-pre-line text-slate-600">{quote.note}</span></p>}
      </div>
    </article>
  )
}
