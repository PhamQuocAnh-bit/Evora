import { useEffect, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { StatusBadge } from '../ui/Badge'
import { Avatar, EmptyState } from '../ui/Card'
import { EVENT_STATUS, REQUEST_STATUS } from '../../constants/status'
import type { ApiStatusHistory } from '../../data/api/contracts'
import { eventApi, requestApi } from '../../data/api/endpoints'
import { mapEventStatus, mapRequestStatus } from '../../data/api/mapping'
import { userName } from '../../data/selectors'
import { useStore } from '../../data/store'
import type { EventStatus, RequestStatus } from '../../types/models'
import { dateTime, relative } from '../../utils/format'

interface Entry { id: string; from?: string; to: string; actor?: string | null; note?: string | null; at: string; action?: string }

/**
 * Dòng thời gian đổi trạng thái của yêu cầu / sự kiện.
 * Chế độ API: đọc bảng status_histories ở Event Service (tải lại khi `version` đổi – sau mỗi thao tác);
 * chế độ demo: nhật ký trong bộ nhớ.
 */
export function StatusTimeline({ kind, id, version }: { kind: 'request' | 'event'; id: string; version?: string }) {
  const { data, apiMode } = useStore()
  const [remote, setRemote] = useState<ApiStatusHistory[] | null>(null)

  useEffect(() => {
    if (!apiMode) return
    let alive = true
    ;(kind === 'request' ? requestApi.history(id) : eventApi.history(id))
      .then((rows) => { if (alive) setRemote(rows) })
      .catch(() => { if (alive) setRemote([]) })
    return () => { alive = false }
  }, [apiMode, kind, id, version])

  const label = (value: string) => (kind === 'request'
    ? <StatusBadge map={REQUEST_STATUS} value={(apiMode ? mapRequestStatus(value) : value) as RequestStatus} />
    : <StatusBadge map={EVENT_STATUS} value={(apiMode ? mapEventStatus(value) : value) as EventStatus} />)

  const entries: Entry[] = apiMode
    ? (remote ?? []).map((row) => ({ id: row.id, from: row.old_status ?? undefined, to: row.new_status, actor: row.actor_id, note: row.note, at: row.created_at }))
    : data.activities
      .filter((item) => item.entity_type === (kind === 'request' ? 'EVENT_REQUEST' : 'EVENT') && item.entity_id === id && item.to_status)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((item) => ({ id: item.id, from: item.from_status, to: item.to_status!, actor: item.actor_id, note: item.note, at: item.created_at, action: item.action }))

  if (apiMode && remote === null) return <p className="px-5 py-6 text-sm text-slate-500">Đang tải lịch sử…</p>
  if (!entries.length) return <EmptyState title="Chưa có thay đổi trạng thái" />

  return (
    <ol className="px-5 py-4">
      {entries.map((entry, index) => {
        // Ngoài danh bạ nhân sự: người gửi / phản hồi hồ sơ là khách hàng
        const fromCustomer = kind === 'request' && !data.users.some((user) => user.id === entry.actor)
        const who = !entry.actor ? 'Khách gửi từ website' : fromCustomer ? 'Khách hàng' : userName(data, entry.actor)
        return (
          <li key={entry.id} className="relative flex gap-3 pb-5 last:pb-0">
            {index < entries.length - 1 && <span className="absolute top-8 bottom-0 left-[13px] w-px bg-slate-200" />}
            <Avatar name={who} size="xs" className="mt-0.5 size-7" />
            <div className="min-w-0 flex-1 text-sm">
              <p className="text-slate-700"><b className="font-medium text-slate-900">{who}</b>{entry.action && <> · {entry.action}</>}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {entry.from && <>{label(entry.from)}<ArrowRight className="size-3.5 text-slate-300" /></>}
                {label(entry.to)}
              </div>
              {entry.note && <p className="mt-1.5 rounded-md bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">“{entry.note}”</p>}
              <p className="mt-1 text-xs text-slate-500" title={dateTime(entry.at)}>{relative(entry.at)}</p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
