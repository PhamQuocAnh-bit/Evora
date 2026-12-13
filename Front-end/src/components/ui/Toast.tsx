import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { cn } from '../../utils/format'

type ToastKind = 'success' | 'error' | 'info'
interface ToastItem { id: number; kind: ToastKind; title: string; description?: string }

interface ToastApi {
  success: (title: string, description?: string) => void
  error: (title: string, description?: string) => void
  info: (title: string, description?: string) => void
}

const ToastContext = createContext<ToastApi | null>(null)

const icons = {
  success: <CheckCircle2 className="size-5 text-emerald-500" />,
  error: <XCircle className="size-5 text-red-500" />,
  info: <Info className="size-5 text-brand-500" />,
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])

  const dismiss = useCallback((id: number) => setItems((list) => list.filter((item) => item.id !== id)), [])

  const push = useCallback((kind: ToastKind, title: string, description?: string) => {
    const id = Date.now() + Math.random()
    setItems((list) => [...list.slice(-3), { id, kind, title, description }])
    window.setTimeout(() => dismiss(id), 4000)
  }, [dismiss])

  const api: ToastApi = {
    success: (title, description) => push('success', title, description),
    error: (title, description) => push('error', title, description),
    info: (title, description) => push('info', title, description),
  }

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed inset-x-4 bottom-4 z-[70] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-6 sm:bottom-6" aria-live="polite">
          {items.map((item) => (
            <div key={item.id} className={cn('pointer-events-auto flex w-full max-w-sm animate-pop-in gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-pop')}>
              {icons[item.kind]}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                {item.description && <p className="mt-0.5 text-sm text-slate-500">{item.description}</p>}
              </div>
              <button onClick={() => dismiss(item.id)} className="self-start rounded p-0.5 text-slate-500 hover:text-slate-600" aria-label="Đóng thông báo">
                <X className="size-4" />
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  )
}

export function useToast() {
  const value = useContext(ToastContext)
  if (!value) throw new Error('useToast phải nằm trong ToastProvider')
  return value
}
