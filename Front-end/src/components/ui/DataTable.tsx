import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, ChevronUp } from 'lucide-react'
import { cn } from '../../utils/format'
import { rowKeyProps } from '../../utils/rowKeyProps'
import { useIsPhone } from '../../utils/useIsPhone'
import { EmptyState } from './Card'

export interface Column<T> {
  key: string
  header: ReactNode
  cell: (row: T) => ReactNode
  /** Giá trị dùng để sắp xếp; bỏ trống nếu cột không sắp xếp được */
  sort?: (row: T) => string | number
  align?: 'left' | 'right' | 'center'
  className?: string
  hideOnMobile?: boolean
}

interface DataTableProps<T> {
  rows: T[]
  columns: Column<T>[]
  rowKey: (row: T) => string
  onRowClick?: (row: T) => void
  /** Lớp CSS riêng của từng dòng (vd. nền đỏ cho việc quá hạn) */
  rowClass?: (row: T) => string | undefined
  pageSize?: number
  empty?: { title: string; description?: string; action?: ReactNode }
  dense?: boolean
}

/**
 * Chọn cách hiện bảng theo bề rộng thật của khung chứa (có thanh bên, có cột cạnh hay không):
 * thiếu chỗ thì bỏ dần cột phụ (`hideOnMobile`) từ phải sang, vẫn thiếu thì chuyển sang thẻ – không phải cuộn ngang.
 * Trả về số cột phụ đang ẩn; lớn hơn `optional` nghĩa là dùng thẻ.
 */
function useFit(optional: number) {
  const box = useRef<HTMLDivElement>(null)
  const needed = useRef<number[]>([])
  const [hidden, setHidden] = useState(0)
  useLayoutEffect(() => {
    const table = box.current?.querySelector('table')
    if (!box.current || !table || hidden > optional) return
    if (table.offsetWidth > box.current.clientWidth + 1) {
      needed.current[hidden] = table.offsetWidth
      setHidden(hidden + 1)
    }
  })
  useLayoutEffect(() => {
    if (!box.current) return
    const observer = new ResizeObserver(([entry]) => {
      const width = entry!.contentRect.width
      let next = 0
      while (next <= optional && (needed.current[next] ?? 0) > width + 1) next += 1
      if (width > 0) setHidden(next)
    })
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [optional])
  return { box, hidden }
}

export function DataTable<T>(props: DataTableProps<T>) {
  if (!props.rows.length) {
    const { empty } = props
    return <EmptyState title={empty?.title ?? 'Chưa có dữ liệu'} description={empty?.description} action={empty?.action} />
  }
  return <FilledTable {...props} />
}

function FilledTable<T>({ rows, columns: allColumns, rowKey, onRowClick, rowClass, pageSize = 10, dense }: DataTableProps<T>) {
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null)
  const [page, setPage] = useState(1)
  const phone = useIsPhone()
  const optional = allColumns.filter((column) => column.hideOnMobile)
  const { box, hidden } = useFit(optional.length)
  const cards = phone || hidden > optional.length
  const dropped = hidden > 0 ? optional.slice(-hidden) : []
  const columns = cards ? allColumns : allColumns.filter((column) => !dropped.includes(column))

  const sorted = useMemo(() => {
    if (!sort) return rows
    const column = columns.find((item) => item.key === sort.key)
    if (!column?.sort) return rows
    const getter = column.sort
    return [...rows].sort((a, b) => {
      const x = getter(a)
      const y = getter(b)
      const result = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'vi')
      return sort.dir === 'asc' ? result : -result
    })
  }, [rows, columns, sort])

  const pages = Math.max(1, Math.ceil(sorted.length / pageSize))
  const current = Math.min(page, pages)
  const visible = sorted.slice((current - 1) * pageSize, current * pageSize)

  const toggleSort = (key: string) => {
    setSort((state) => (state?.key !== key ? { key, dir: 'asc' } : state.dir === 'asc' ? { key, dir: 'desc' } : null))
  }

  return (
    <div ref={box}>
      {cards ? <RowCards rows={visible} columns={columns} rowKey={rowKey} onRowClick={onRowClick} rowClass={rowClass} /> : (
      <div className="scrollbar-thin overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50/80">
            <tr>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={cn(
                    'px-3 py-2.5 text-xs font-semibold tracking-wide whitespace-nowrap text-slate-500 uppercase first:pl-5 last:pr-5',
                    column.align === 'right' && 'text-right', column.align === 'center' && 'text-center',
                    column.className,
                  )}
                >
                  {column.sort ? (
                    <button onClick={() => toggleSort(column.key)} className="inline-flex items-center gap-1 uppercase hover:text-slate-800">
                      {column.header}
                      {sort?.key === column.key ? (sort.dir === 'asc' ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />) : <ChevronsUpDown className="size-3.5 opacity-40" />}
                    </button>
                  ) : column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visible.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                {...(onRowClick && rowKeyProps(() => onRowClick(row)))}
                className={cn('transition-colors', onRowClick && 'cursor-pointer', rowClass?.(row) ?? (onRowClick && 'hover:bg-slate-50'))}
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={cn(
                      'px-3 align-middle first:pl-5 last:pr-5', dense ? 'py-2.5' : 'py-3.5',
                      column.align === 'right' && 'text-right tabular-nums', column.align === 'center' && 'text-center',
                      column.className,
                    )}
                  >
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
      {sorted.length > pageSize && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
          <span>
            Hiển thị <b className="text-slate-700">{(current - 1) * pageSize + 1}–{Math.min(current * pageSize, sorted.length)}</b> trên <b className="text-slate-700">{sorted.length}</b>
          </span>
          <div className="flex items-center gap-1">
            <PageButton disabled={current === 1} onClick={() => setPage(current - 1)} label="Trang trước"><ChevronLeft className="size-4" /></PageButton>
            {/* T-703: rút gọn 1 … 4 5 6 … 17; màn hẹp chỉ hiện "trang / tổng" để không tràn ngang */}
            <span className="px-2 tabular-nums sm:hidden" aria-live="polite">{current} / {pages}</span>
            <span className="hidden items-center gap-1 sm:flex">
              {pageItems(current, pages).map((value, index) => value === 'gap' ? (
                <span key={`gap-${index}`} className="inline-flex size-8 items-center justify-center text-slate-400" aria-hidden="true">…</span>
              ) : (
                <PageButton key={value} active={value === current} onClick={() => setPage(value)} label={`Trang ${value}`}>{value}</PageButton>
              ))}
            </span>
            <PageButton disabled={current === pages} onClick={() => setPage(current + 1)} label="Trang sau"><ChevronRight className="size-4" /></PageButton>
          </div>
        </div>
      )}
    </div>
  )
}

/** Khung hẹp: mỗi dòng là một thẻ – cột đầu làm tiêu đề, các cột còn lại ghi kèm tên cột, không phải cuộn ngang */
function RowCards<T>({ rows, columns, rowKey, onRowClick, rowClass }: Pick<DataTableProps<T>, 'rows' | 'columns' | 'rowKey' | 'onRowClick' | 'rowClass'>) {
  const [title, ...others] = columns.filter((column) => !column.hideOnMobile)
  // Cột không tiêu đề là nút thao tác: đặt cùng hàng với tiêu đề thẻ, tự xuống hàng khi không đủ chỗ
  const rest = others.filter((column) => column.header)
  const actions = others.filter((column) => !column.header)
  return (
    <ul className="grid gap-px bg-slate-100 sm:grid-cols-2">
      {rows.map((row) => (
        <li key={rowKey(row)} onClick={onRowClick ? () => onRowClick(row) : undefined} {...(onRowClick && rowKeyProps(() => onRowClick(row)))} className={cn('space-y-2 px-4 py-3.5 text-sm sm:last:odd:col-span-2', onRowClick && 'cursor-pointer active:bg-slate-50', rowClass?.(row) ?? 'bg-white')}>
          <div className="flex flex-wrap items-start justify-end gap-x-2 gap-y-1">
            <div className="min-w-0 grow basis-40">{title?.cell(row)}</div>
            {actions.map((column) => <div key={column.key} className="-my-1 shrink-0">{column.cell(row)}</div>)}
          </div>
          {rest.map((column) => {
            const value = column.cell(row)
            if (value === null || value === undefined || value === false || value === '') return null
            return <div key={column.key} className="flex items-start justify-between gap-4"><span className="shrink-0 text-xs leading-5 text-slate-500">{column.header}</span><div className="min-w-0 text-right">{value}</div></div>
          })}
        </li>
      ))}
    </ul>
  )
}

/** Dãy nút trang rút gọn: luôn có trang đầu, cuối, trang hiện tại ±1; khoảng trống thành '…' (tối đa 7 mục) */
function pageItems(current: number, pages: number): (number | 'gap')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, index) => index + 1)
  // Gần đầu / cuối giữ 5 ô liền nhau để số mục luôn là 7, không nhảy layout
  const start = current <= 4 ? 2 : current >= pages - 3 ? pages - 4 : current - 1
  const end = current <= 4 ? 5 : current >= pages - 3 ? pages - 1 : current + 1
  const middle = Array.from({ length: end - start + 1 }, (_, index) => start + index)
  return [1, ...(start > 2 ? ['gap' as const] : []), ...middle, ...(end < pages - 1 ? ['gap' as const] : []), pages]
}

function PageButton({ children, onClick, disabled, active, label }: { children: ReactNode; onClick: () => void; disabled?: boolean; active?: boolean; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex size-9 items-center justify-center rounded-lg text-xs font-medium transition sm:size-8 disabled:opacity-40',
        active ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100',
      )}
    >
      {children}
    </button>
  )
}
