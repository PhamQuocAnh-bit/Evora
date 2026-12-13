import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router'
import { cn } from '../../utils/format'

export interface MenuItem {
  label: string
  icon?: ReactNode
  onClick: () => void
  danger?: boolean
  disabled?: boolean
}

export function Dropdown({ trigger, items, header, align = 'right', width = 'w-56' }: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode
  items?: (MenuItem | 'divider')[]
  header?: ReactNode
  align?: 'left' | 'right'
  width?: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<CSSProperties>({ visibility: 'hidden' })
  const { pathname, search } = useLocation()
  useEffect(() => { setOpen(false) }, [pathname, search])

  // Menu nằm ở body nên không bị bảng cuộn ngang cắt; giữ trong màn hình và lật lên khi phía dưới thiếu chỗ
  useLayoutEffect(() => {
    if (!open || !ref.current || !menu.current) return
    const box = ref.current.getBoundingClientRect()
    const { offsetWidth: w, offsetHeight: h } = menu.current
    const wanted = align === 'right' ? box.right - w : box.left
    const left = Math.max(8, Math.min(wanted, document.documentElement.clientWidth - w - 8))
    const up = box.bottom + 8 + h > window.innerHeight && box.top - 8 - h > 0
    setPlace({ left, top: up ? box.top - 8 - h : box.bottom + 8 })
  }, [open, align])

  // Đặt tiêu điểm sau khi menu đã có vị trí (lúc còn ẩn thì không nhận tiêu điểm được)
  useEffect(() => {
    if (open && place.visibility !== 'hidden') menu.current?.querySelector<HTMLElement>('[role=menuitem]:not([disabled])')?.focus({ preventScroll: true })
  }, [open, place])

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      const target = event.target as Node
      if (!ref.current?.contains(target) && !menu.current?.contains(target)) setOpen(false)
    }
    // Bàn phím: mở menu thì vào mục đầu tiên, mũi tên lên / xuống để chọn, Esc trả về nút mở menu
    const entries = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not([disabled])') ?? [])]
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        ref.current?.querySelector<HTMLElement>('button,a[href]')?.focus({ preventScroll: true })
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const list = entries()
        if (!list.length) return
        event.preventDefault()
        const at = list.indexOf(document.activeElement as HTMLElement)
        list[(at + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus()
      } else if (event.key === 'Tab' && entries().length) setOpen(false)
    }
    const onResize = () => setOpen(false)
    const onScroll = (event: Event) => { if (!menu.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      {trigger({ open, toggle: () => setOpen((value) => !value) })}
      {open && createPortal(
        <div ref={menu} style={place} className={cn('fixed z-[55] max-w-[calc(100vw-1rem)] animate-pop-in overflow-hidden rounded-xl border border-slate-200 bg-white shadow-pop', width)}>
          {header}
          {items && (
            <div className="p-1.5" role="menu">
              {items.map((item, index) =>
                item === 'divider' ? (
                  <div key={`d${index}`} className="my-1.5 h-px bg-slate-100" />
                ) : (
                  <button
                    key={item.label} role="menuitem"
                    disabled={item.disabled}
                    onClick={() => { item.onClick(); setOpen(false) }}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left sm:py-2 text-sm transition disabled:opacity-40',
                      item.danger ? 'text-red-600 hover:bg-red-50' : 'text-slate-700 hover:bg-slate-100',
                    )}
                  >
                    {item.icon && <span className="text-slate-400 [&>svg]:size-4">{item.icon}</span>}
                    {item.label}
                  </button>
                ),
              )}
            </div>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
}
