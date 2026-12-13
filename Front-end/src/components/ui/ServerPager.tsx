import { ChevronLeft, ChevronRight } from 'lucide-react'

/** Phân trang khi dữ liệu được lọc / cắt trang ở máy chủ (chỉ biết tổng số dòng) */
export function ServerPager({ page, pageSize, total, onChange, loading }: { page: number; pageSize: number; total: number; onChange: (page: number) => void; loading?: boolean }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const from = total ? (page - 1) * pageSize + 1 : 0
  const to = Math.min(total, page * pageSize)
  return (
    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
      <span>{loading ? 'Đang tải…' : `${from}–${to} / ${total.toLocaleString('vi-VN')} dòng`}</span>
      <div className="flex items-center gap-1">
        <button type="button" disabled={page <= 1 || loading} onClick={() => onChange(page - 1)} className="rounded-md p-2.5 sm:p-1.5 hover:bg-slate-100 disabled:opacity-40" aria-label="Trang trước"><ChevronLeft className="size-4" /></button>
        <span className="px-2 font-medium text-slate-700">{page} / {pages}</span>
        <button type="button" disabled={page >= pages || loading} onClick={() => onChange(page + 1)} className="rounded-md p-2.5 sm:p-1.5 hover:bg-slate-100 disabled:opacity-40" aria-label="Trang sau"><ChevronRight className="size-4" /></button>
      </div>
    </div>
  )
}
