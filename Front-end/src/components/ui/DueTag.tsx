import { AlertTriangle, CalendarDays, Clock } from 'lucide-react'
import { isOverdue } from '../../data/selectors'
import type { EventTask } from '../../types/models'
import { cn, date, daysUntil } from '../../utils/format'

/** Việc còn từ 0 đến số ngày này là "sắp đến hạn" */
export const DUE_SOON_DAYS = 3
export type DueState = 'overdue' | 'soon' | 'normal' | 'done'

/** Một quy tắc duy nhất cho mọi màn hình: quá hạn / sắp đến hạn / bình thường / đã xong */
export function dueState(task: Pick<EventTask, 'status' | 'due_date' | 'overdue'>): DueState {
  if (task.status === 'DONE') return 'done'
  if (isOverdue(task as EventTask)) return 'overdue'
  // Đã gửi kết quả: đang chờ quản lý, không giục nhân viên nữa
  if (task.status === 'REVIEW') return 'normal'
  const left = daysUntil(task.due_date)
  return left >= 0 && left <= DUE_SOON_DAYS ? 'soon' : 'normal'
}

export function dueText(task: Pick<EventTask, 'status' | 'due_date' | 'overdue'>) {
  const state = dueState(task)
  const left = daysUntil(task.due_date)
  if (state === 'overdue') return left < 0 ? `Trễ ${-left} ngày` : 'Quá giờ hạn'
  if (state === 'soon') return left === 0 ? 'Hạn hôm nay' : left === 1 ? 'Hạn ngày mai' : `Còn ${left} ngày`
  return ''
}

/** Viền trái + nền của dòng / thẻ công việc theo tình trạng hạn */
export const DUE_ROW: Record<DueState, string> = {
  overdue: 'bg-red-50 shadow-[inset_4px_0_0_var(--color-red-600)] hover:bg-red-100/70',
  soon: 'bg-amber-50 shadow-[inset_4px_0_0_var(--color-amber-500)] hover:bg-amber-100/60',
  normal: 'bg-white hover:bg-slate-50',
  done: 'bg-white hover:bg-slate-50',
}

/** Ngày hạn kèm nhãn nổi bật: đỏ đặc = quá hạn, vàng đặc = sắp đến hạn */
export function DueTag({ task, className }: { task: Pick<EventTask, 'status' | 'due_date' | 'overdue'>; className?: string }) {
  const state = dueState(task)
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-x-2 gap-y-1 whitespace-nowrap', className)}>
      <span className={cn('inline-flex items-center gap-1 tabular-nums', state === 'overdue' ? 'font-semibold text-red-700' : state === 'soon' ? 'font-semibold text-amber-800' : 'text-slate-600')}>
        {state !== 'overdue' && state !== 'soon' && <CalendarDays className="size-3.5 text-slate-400" />}{date(task.due_date)}
      </span>
      {state === 'overdue' && <span className="inline-flex items-center gap-1 rounded-md bg-red-600 px-1.5 py-0.5 text-xs font-semibold text-white"><AlertTriangle className="size-3" />{dueText(task)}</span>}
      {state === 'soon' && <span className="inline-flex items-center gap-1 rounded-md bg-amber-400 px-1.5 py-0.5 text-xs font-semibold text-amber-950"><Clock className="size-3" />{dueText(task)}</span>}
    </span>
  )
}
