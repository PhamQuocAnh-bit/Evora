import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { LIFECYCLE, LIFECYCLE_KEYS, stageFrom, stageLink } from '../../app/lifecycle'
import { useLive } from '../../data/api/live'
import { useCurrentUser, useStore } from '../../data/store'
import { EMPTY_QUERY, searchLocal, searchServer, type LifecycleResult } from '../../screens/events/lifecycleSearch'
import { cn } from '../../utils/format'

const STAGES = LIFECYCLE_KEYS.filter((key) => key !== 'all')

/** Các giai đoạn của mục "Sự kiện" trên thanh menu, kèm số sự kiện đang ở từng giai đoạn */
export function EventStageNav({ onNavigate }: { onNavigate: () => void }) {
  const { data, apiMode } = useStore()
  const user = useCurrentUser()
  const { pathname, search } = useLocation()
  const [counts, setCounts] = useState<LifecycleResult['counts'] | null>(null)

  const localData = apiMode ? null : data
  const load = useCallback(async () => {
    try {
      setCounts((localData ? searchLocal(localData, user, EMPTY_QUERY) : await searchServer(EMPTY_QUERY, 1)).counts)
    } catch { /* không đếm được thì menu vẫn dùng bình thường, chỉ thiếu số */ }
  }, [localData, user])
  // Đếm lại khi chuyển trang và khi có người tiếp nhận / cập nhật yêu cầu
  useEffect(() => { void load() }, [load, pathname, search])
  useLive(() => { void load() }, apiMode)

  const current = pathname === '/app/events' ? stageFrom(new URLSearchParams(search)) : null
  return (
    <ul className="mt-0.5 ml-[21px] space-y-0.5 border-l border-white/10 pl-3" aria-label="Sự kiện theo giai đoạn">
      {STAGES.map((stage) => {
        const active = current === stage
        return (
          <li key={stage}>
            <Link to={stageLink(stage)} onClick={onNavigate} aria-current={active ? 'page' : undefined}
              className={cn('flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-sm transition-colors', active ? 'bg-white/10 font-medium text-white' : 'text-slate-400 hover:bg-white/5 hover:text-slate-100')}>
              <span className="truncate">{LIFECYCLE[stage]}</span>
              {counts && <span className={cn('shrink-0 text-xs tabular-nums', active ? 'text-white' : 'text-slate-400')}>{counts[stage] ?? 0}</span>}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
