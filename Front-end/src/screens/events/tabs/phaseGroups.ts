import { TASK_PHASE } from '../../../constants/status'
import type { EventTask, TaskPhase } from '../../../types/models'

export interface PhaseGroup { key: string; label: string; tasks: EventTask[] }

/** Nhóm công việc theo giai đoạn: API = giai đoạn kế hoạch (tên + thứ tự); dữ liệu mẫu = trước / trong / sau sự kiện */
export function phaseGroups(tasks: EventTask[], apiMode: boolean): PhaseGroup[] {
  if (!apiMode) {
    return (Object.keys(TASK_PHASE) as TaskPhase[]).map((phase) => ({ key: phase, label: TASK_PHASE[phase], tasks: tasks.filter((t) => t.phase === phase) }))
  }
  const map = new Map<string, PhaseGroup & { order: number }>()
  for (const task of tasks) {
    const key = task.phase_id ?? 'other'
    const group = map.get(key) ?? { key, label: task.phase_name ?? 'Công việc khác', tasks: [], order: task.phase_order ?? Number.MAX_SAFE_INTEGER }
    group.tasks.push(task)
    map.set(key, group)
  }
  return [...map.values()].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'vi'))
}
