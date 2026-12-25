// EV-S11: cảnh báo trùng lịch nhân sự. Luật trùng nằm ở Event Service (domain/schedule.rs); ở đây chỉ gửi và hiển thị.
import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { eventApi } from './endpoints'

export interface ScheduleProbe { key: string; user_id: string; start?: string; end?: string }
export interface BusyTask { user_id: string; task_id: string; task_title: string; event_id: string; event_code: string; event_name: string; start: string; end: string }
export interface ScheduleConflicts { key: string; user_id: string; total: number; conflicts: BusyTask[] }

/** Ghép khóa dòng kiểm cho một người trong một công việc */
export const probeKey = (taskKey: string, userId: string) => `${taskKey}|${userId}`

/**
 * Hỏi máy chủ việc trùng của các dòng `probes` (chờ 600 ms sau lần sửa cuối).
 * `failed` = không kiểm được – giao diện phải nói rõ là chưa kiểm, không coi như không trùng.
 */
export function useScheduleConflicts(eventId: string | undefined, probes: ScheduleProbe[]) {
  const { apiMode } = useStore()
  const [result, setResult] = useState<Map<string, ScheduleConflicts>>(new Map())
  const [failed, setFailed] = useState(false)
  const signature = JSON.stringify(probes)

  useEffect(() => {
    const items: ScheduleProbe[] = JSON.parse(signature)
    if (!apiMode || !eventId || !items.length) { setResult(new Map()); setFailed(false); return }
    let stale = false
    const timer = window.setTimeout(() => {
      eventApi.scheduleConflicts({ event_id: eventId, items })
        .then((rows) => { if (!stale) { setResult(new Map(rows.map((r) => [r.key, r]))); setFailed(false) } })
        .catch(() => { if (!stale) setFailed(true) })
    }, 600)
    return () => { stale = true; window.clearTimeout(timer) }
  }, [apiMode, eventId, signature])

  return { conflicts: result, failed }
}

/** "Hội nghị ABC (EV-12) – Dựng sân khấu, 03/01 08:00 → 03/01 17:00" */
export function describeBusy(task: BusyTask, format: (value: string) => string) {
  return `${task.event_name} (${task.event_code}) – ${task.task_title}, ${format(task.start)} → ${format(task.end)}`
}
