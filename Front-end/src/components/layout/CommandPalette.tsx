import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router'
import { CalendarRange, CornerDownLeft, FileText, Inbox, Search } from 'lucide-react'
import { navFor } from '../../app/navigation'
import { useCurrentUser, useStore } from '../../data/store'
import { latestQuotations, visibleEvents, visibleQuotations, visibleRequests } from '../../data/selectors'
import { cn, normalize } from '../../utils/format'

interface Result { id: string; group: string; title: string; subtitle: string; to: string; icon: React.ReactNode }

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data } = useStore()
  const user = useCurrentUser()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
      window.setTimeout(() => inputRef.current?.focus(), 10)
    }
  }, [open])

  const results = useMemo<Result[]>(() => {
    const q = normalize(query.trim())
    const match = (...values: string[]) => !q || values.some((value) => normalize(value).includes(q))
    const pages: Result[] = navFor(user).flatMap((group) => group.items)
      .filter((item) => match(item.label))
      .map((item) => ({ id: item.to, group: 'Trang', title: item.label, subtitle: 'Đi tới trang', to: item.to, icon: item.icon }))
    const canSeeRequests = navFor(user).some((group) => group.items.some((item) => item.to === '/app/requests'))
    const requests: Result[] = canSeeRequests ? visibleRequests(data, user)
      .filter((item) => match(item.code, item.requester_name, item.event_type))
      .slice(0, 5)
      .map((item) => ({ id: item.id, group: 'Yêu cầu', title: `${item.code} · ${item.event_type}`, subtitle: item.requester_name, to: `/app/requests/${item.id}`, icon: <Inbox /> })) : []
    const events: Result[] = visibleEvents(data, user)
      .filter((item) => match(item.event_code, item.name, item.location))
      .slice(0, 5)
      .map((item) => ({ id: item.id, group: 'Sự kiện', title: item.name, subtitle: `${item.event_code} · ${item.location}`, to: `/app/events/${item.id}`, icon: <CalendarRange /> }))
    const canSeeQuotes = navFor(user).some((group) => group.items.some((item) => item.to === '/app/quotations'))
    const quotes: Result[] = canSeeQuotes ? latestQuotations(visibleQuotations(data, user))
      .filter((item) => match(item.quotation_code))
      .slice(0, 4)
      .map((item) => ({ id: item.id, group: 'Báo giá', title: `${item.quotation_code} · v${item.version}`, subtitle: data.requests.find((r) => r.id === item.event_request_id)?.requester_name ?? '', to: `/app/quotations/${item.id}`, icon: <FileText /> })) : []
    return [...pages, ...requests, ...events, ...quotes]
  }, [query, data, user])

  if (!open) return null

  const go = (result?: Result) => {
    if (!result) return
    navigate(result.to)
    onClose()
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((i) => Math.min(i + 1, results.length - 1)) }
    if (event.key === 'ArrowUp') { event.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
    if (event.key === 'Enter') go(results[active])
    if (event.key === 'Escape') onClose()
  }

  let lastGroup = ''
  return createPortal(
    <div className="fixed inset-0 z-[65] flex items-start justify-center p-3 pt-[6dvh] sm:p-4 sm:pt-[12vh]" role="dialog" aria-modal="true" aria-label="Tìm kiếm nhanh">
      <div className="absolute inset-0 animate-fade-in bg-slate-900/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full max-w-xl animate-pop-in overflow-hidden rounded-2xl bg-white shadow-pop" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-3 border-b border-slate-100 px-4">
          <Search className="size-5 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setActive(0) }}
            placeholder="Tìm yêu cầu, sự kiện, báo giá hoặc trang..."
            className="h-14 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
          />
          <kbd className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-500">ESC</kbd>
        </div>
        <div className="scrollbar-thin max-h-[50vh] overflow-y-auto p-2">
          {!results.length && <p className="px-3 py-10 text-center text-sm text-slate-500">Không tìm thấy kết quả cho “{query}”.</p>}
          {results.map((result, index) => {
            const header = result.group !== lastGroup ? result.group : null
            lastGroup = result.group
            return (
              <div key={`${result.group}-${result.id}`}>
                {header && <p className="px-3 pt-3 pb-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{header}</p>}
                <button
                  onMouseEnter={() => setActive(index)}
                  onClick={() => go(result)}
                  className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left', index === active ? 'bg-brand-50' : 'hover:bg-slate-50')}
                >
                  <span className={cn('flex size-8 items-center justify-center rounded-lg [&>svg]:size-4', index === active ? 'bg-brand-100 text-brand-700' : 'bg-slate-100 text-slate-500')}>{result.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{result.title}</span>
                    <span className="block truncate text-xs text-slate-500">{result.subtitle}</span>
                  </span>
                  {index === active && <CornerDownLeft className="size-4 text-brand-500" />}
                </button>
              </div>
            )
          })}
        </div>
        <div className="hidden items-center gap-4 border-t sm:flex border-slate-100 bg-slate-50 px-4 py-2.5 text-[11px] text-slate-500">
          <span><kbd className="font-sans font-semibold">↑↓</kbd> di chuyển</span>
          <span><kbd className="font-sans font-semibold">Enter</kbd> mở</span>
          <span><kbd className="font-sans font-semibold">Esc</kbd> đóng</span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
