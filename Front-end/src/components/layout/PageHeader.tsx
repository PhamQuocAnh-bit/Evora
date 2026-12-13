import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import { ArrowLeft, ChevronRight } from 'lucide-react'

export interface Crumb { label: string; to?: string }

function Breadcrumbs({ items, className }: { items: Crumb[]; className: string }) {
  return (
    <nav aria-label="Breadcrumb" className={className}>
      {items.map((crumb, index) => (
        <span key={crumb.label} className="inline-flex items-center gap-1">
          {index > 0 && <ChevronRight className="size-3 text-slate-300" />}
          {crumb.to ? <Link to={crumb.to} className="hover:text-slate-800">{crumb.label}</Link> : <span className="text-slate-600">{crumb.label}</span>}
        </span>
      ))}
    </nav>
  )
}

/**
 * Tiêu đề trang. Trong khu quản trị (/app) tiêu đề + đường dẫn được đưa lên thanh trên cùng (#topbar-title) cho gọn;
 * mô tả, thông tin phụ và nút thao tác vẫn ở thân trang. Trang không có thanh trên cùng (cổng khách hàng) hiển thị như cũ.
 */
export function PageHeader({ title, description, breadcrumbs, actions, meta }: {
  title: ReactNode
  description?: ReactNode
  breadcrumbs?: Crumb[]
  actions?: ReactNode
  meta?: ReactNode
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useEffect(() => { setSlot(document.getElementById('topbar-title')) }, [])

  if (slot) {
    // Điện thoại không hiện đường dẫn: thay bằng nút quay lại danh sách (trừ các trang nằm ngay dưới Dashboard)
    const back = breadcrumbs?.slice(0, -1).reverse().find((crumb) => crumb.to && crumb.to !== '/app')?.to
    const hasBody = description || meta || actions
    return (
      <>
        {createPortal(
          <div className="flex min-w-0 items-center gap-1">
            {back && <Link to={back} className="-ml-2 rounded-lg p-2 text-slate-500 hover:bg-slate-100 sm:hidden" aria-label="Quay lại"><ArrowLeft className="size-5" /></Link>}
            <div className="min-w-0">
            {breadcrumbs && breadcrumbs.length > 1 && <Breadcrumbs items={breadcrumbs.slice(0, -1)} className="hidden flex-wrap items-center gap-1 text-[11px] leading-4 text-slate-500 sm:flex" />}
            <h1 className="truncate text-base font-semibold tracking-tight text-slate-900 sm:text-lg">{title}</h1>
            </div>
          </div>,
          slot,
        )}
        {hasBody && (
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              {description && <p className="text-sm text-slate-500">{description}</p>}
              {meta && <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-500">{meta}</div>}
            </div>
            {actions && <div className="flex shrink-0 flex-wrap items-center gap-2 sm:ml-auto">{actions}</div>}
          </div>
        )}
      </>
    )
  }

  return (
    <div className="mb-6">
      {breadcrumbs && <Breadcrumbs items={breadcrumbs} className="mb-2 flex flex-wrap items-center gap-1 text-xs text-slate-500" />}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
          {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
          {meta && <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-500">{meta}</div>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  )
}
