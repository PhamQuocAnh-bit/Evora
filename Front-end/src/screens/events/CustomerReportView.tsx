import { CheckCircle2, PackageCheck } from 'lucide-react'
import type { CustomerReport, ReportContent } from '../../data/api/reports'
import { cn, date, money } from '../../utils/format'

/** Báo cáo khách hàng xem: kết quả bàn giao và thanh toán. `preview`: lời tổng kết đang soạn (chỉ nội bộ xem thử). */
export function CustomerReportView({ report, preview }: { report: CustomerReport; preview?: ReportContent }) {
  const summary = report.summary ?? preview?.customer_summary
  const recommendation = report.recommendation ?? preview?.customer_recommendation
  const figures: [string, string, boolean?][] = [
    ['Hạng mục hoàn thành', `${report.tasks_done}/${report.tasks_total}`], ['Hợp đồng và phát sinh', money(report.contract_total + report.change_total)],
    ['Đã thanh toán', money(report.paid_total)], ['Còn phải thanh toán', money(report.remaining), report.remaining > 0],
  ]
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
      <div className="grid grid-cols-2 gap-px bg-slate-100 sm:grid-cols-4">
        {figures.map(([label, value, due]) => (
          <div key={label} className="bg-white p-4 sm:p-5">
            <p className="text-xs text-slate-500">{label}</p>
            <p className={cn('mt-1 font-semibold tabular-nums sm:text-lg', due ? 'text-amber-700' : 'text-slate-900')}>{value}</p>
          </div>
        ))}
      </div>
      {summary?.trim() && (
        <div className="border-t border-slate-100 p-5 sm:p-6">
          <h3 className="flex flex-wrap items-center gap-2 font-semibold text-slate-900"><CheckCircle2 className="size-5 text-emerald-600" />Tổng kết{preview && !report.summary && <span className="text-xs font-normal text-slate-500">bản nháp, khách chưa thấy</span>}</h3>
          <p className="mt-2 text-sm whitespace-pre-line text-slate-700">{summary}</p>
        </div>
      )}
      <div className="border-t border-slate-100 p-5 sm:p-6">
        <h3 className="flex items-center gap-2 font-semibold text-slate-900"><PackageCheck className="size-5 text-brand-600" />Kết quả đã bàn giao</h3>
        {!report.outputs.length ? <p className="mt-2 text-sm text-slate-500">Chưa có kết quả nào được công bố.</p> : (
          <ul className="mt-3 divide-y divide-slate-100">
            {report.outputs.map((o) => (
              <li key={o.task_id} className="py-3 text-sm">
                <p className="flex flex-wrap justify-between gap-x-4 font-medium text-slate-900">{o.title}<span className="text-xs font-normal text-slate-500">{o.phase}{o.finished_at && ` · ${date(o.finished_at)}`}</span></p>
                <p className="mt-0.5 whitespace-pre-line text-slate-700">{o.output}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
      {recommendation?.trim() && (
        <div className="border-t border-slate-100 p-5 sm:p-6"><h3 className="font-semibold text-slate-900">Đề xuất cho lần sau</h3><p className="mt-2 text-sm whitespace-pre-line text-slate-700">{recommendation}</p></div>
      )}
    </section>
  )
}
