import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, X } from 'lucide-react'
import { cn } from '../../utils/format'
import { Button } from './Button'

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
/** Các lớp đang mở, lớp trên cùng ở cuối – Esc / Tab chỉ tác động lớp trên cùng */
const layers: HTMLElement[] = []

/** Hành vi chung của hộp thoại: khóa cuộn nền, Esc để đóng, giữ tiêu điểm bàn phím trong hộp và trả về nút đã mở khi đóng */
function useOverlay(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    const box = ref.current
    if (!open || !box) return
    const opener = document.activeElement as HTMLElement | null
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    layers.push(box)
    // Ô có autoFocus đã nhận tiêu điểm thì giữ nguyên; không thì đặt vào hộp để trình đọc màn hình đọc tiêu đề
    if (!box.contains(opener)) box.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => {
      if (layers.at(-1) !== box) return
      if (event.key === 'Escape') { close.current(); return }
      if (event.key !== 'Tab') return
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0)
      const [first, last] = [items[0], items.at(-1)]
      if (!first || !last) { event.preventDefault(); return }
      const active = document.activeElement
      if (event.shiftKey ? active === first || active === box || !box.contains(active) : active === last || !box.contains(active)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
      layers.splice(layers.indexOf(box), 1)
      if (opener?.isConnected && !box.contains(opener)) opener.focus({ preventScroll: true })
    }
  }, [open])
  return { ref, titleId }
}

interface ModalProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
}

export function Modal({ open, onClose, title, description, children, footer, size = 'md' }: ModalProps) {
  const { ref, titleId } = useOverlay(open, onClose)
  if (!open) return null
  const width = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size]
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end outline-none justify-center p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" ref={ref} tabIndex={-1} aria-labelledby={titleId}>
      <div className="absolute inset-0 animate-fade-in bg-slate-900/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className={cn('relative flex max-h-[92dvh] w-full animate-pop-in flex-col rounded-t-2xl bg-white shadow-pop sm:rounded-2xl', width)}>
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-4 py-4 sm:px-6">
          <div>
            <h2 id={titleId} className="text-base font-semibold text-slate-900">{title}</h2>
            {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
          </div>
          <button onClick={onClose} className="-mr-2 rounded-lg p-2.5 text-slate-500 sm:p-1.5 hover:bg-slate-100 hover:text-slate-600" aria-label="Đóng">
            <X className="size-5" />
          </button>
        </header>
        {children && <div className="scrollbar-thin overflow-y-auto px-4 py-5 sm:px-6">{children}</div>}
        {footer && <footer className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50/60 px-4 pt-3.5 pb-[max(env(safe-area-inset-bottom),0.875rem)] sm:flex-row sm:flex-wrap sm:justify-end sm:px-6">{footer}</footer>}
      </div>
    </div>,
    document.body,
  )
}

export function Drawer({ open, onClose, title, description, children, footer, width = 'max-w-xl' }: Omit<ModalProps, 'size'> & { width?: string }) {
  const { ref, titleId } = useOverlay(open, onClose)
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50 outline-none" role="dialog" aria-modal="true" ref={ref} tabIndex={-1} aria-labelledby={titleId}>
      <div className="absolute inset-0 animate-fade-in bg-slate-900/40" onClick={onClose} />
      <aside className={cn('absolute inset-y-0 right-0 flex w-full animate-slide-in flex-col bg-white shadow-pop', width)}>
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-slate-900">{title}</h2>
            {description && <div className="mt-1 text-sm text-slate-500">{description}</div>}
          </div>
          <button onClick={onClose} className="-mr-2 rounded-lg p-2.5 text-slate-500 sm:p-1.5 hover:bg-slate-100 hover:text-slate-600" aria-label="Đóng">
            <X className="size-5" />
          </button>
        </header>
        <div className="scrollbar-thin flex-1 overflow-y-auto px-4 py-5 sm:px-6">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 pt-3.5 pb-[max(env(safe-area-inset-bottom),0.875rem)] sm:px-6">{footer}</footer>}
      </aside>
    </div>,
    document.body,
  )
}

interface ConfirmProps {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title: string
  message: ReactNode
  confirmLabel?: string
  tone?: 'primary' | 'danger' | 'success'
  children?: ReactNode
  /** Điều còn thiếu (vd. chưa nhập lý do): bấm xác nhận thì giữ hộp thoại và hiện dòng lỗi này */
  blocked?: string | false
}

export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel = 'Xác nhận', tone = 'primary', children, blocked }: ConfirmProps) {
  const { ref, titleId } = useOverlay(open, onClose)
  const [tried, setTried] = useState(false)
  useEffect(() => { if (!open) setTried(false) }, [open])
  const submit = () => {
    if (blocked) {
      setTried(true)
      ref.current?.querySelector<HTMLElement>('textarea,input,select')?.focus()
      return
    }
    onConfirm()
    onClose()
  }
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-[60] flex outline-none items-center justify-center p-4" role="alertdialog" aria-modal="true" ref={ref} tabIndex={-1} aria-labelledby={titleId}>
      <div className="absolute inset-0 animate-fade-in bg-slate-900/50" onClick={onClose} />
      <div className="relative w-full max-w-md animate-pop-in rounded-2xl bg-white p-5 shadow-pop sm:p-6">
        <div className="flex gap-4">
          <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-full', tone === 'danger' ? 'bg-red-100 text-red-600' : tone === 'success' ? 'bg-emerald-100 text-emerald-600' : 'bg-brand-100 text-brand-600')}>
            <AlertTriangle className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-semibold text-slate-900">{title}</h2>
            <div className="mt-1.5 text-sm text-slate-600">{message}</div>
            {children && <div className="mt-4">{children}</div>}
            {tried && blocked && <p role="alert" className="mt-1.5 text-xs text-red-600">{blocked}</p>}
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Hủy</Button>
          <Button variant={tone} onClick={submit}>{confirmLabel}</Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
