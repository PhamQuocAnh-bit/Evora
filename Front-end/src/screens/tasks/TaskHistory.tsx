import type { ApiTaskUpdate, TaskUpdateKind } from '../../data/api/tasks'
import { userName } from '../../data/selectors'
import { useStore } from '../../data/store'
import { dateTime } from '../../utils/format'

const KIND: Record<TaskUpdateKind, string> = {
  start: 'Bắt đầu thực hiện',
  progress: 'Cập nhật tiến độ',
  report: 'Báo cáo kết quả',
  submit: 'Gửi xác nhận hoàn thành',
  issue: 'Báo vấn đề',
  review: 'Xem xét kết quả',
  remind: 'Nhắc nhở',
  extend: 'Điều chỉnh thời hạn',
  reassign: 'Phân công lại',
  overdue: 'Hệ thống báo trễ hạn',
}

function title(u: ApiTaskUpdate) {
  if (u.kind === 'review') return u.new_status === 'done' ? 'Xác nhận hoàn thành' : 'Yêu cầu bổ sung / chỉnh sửa'
  if (u.kind === 'progress') return `${KIND.progress} ${u.old_progress}% → ${u.new_progress}%`
  return KIND[u.kind] ?? u.kind
}

/** UC-11 / UC-12: lịch sử cập nhật công việc (mới nhất trước) */
export function TaskHistory({ updates }: { updates: ApiTaskUpdate[] }) {
  const { data } = useStore()
  if (!updates.length) return <p className="text-sm text-slate-500">Chưa có cập nhật nào.</p>
  return (
    <ol className="space-y-3">
      {updates.map((u) => (
        <li key={u.id} className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3">
            <b className="font-medium text-slate-900">{title(u)}</b>
            <span className="text-xs text-slate-500">{u.kind === 'overdue' ? 'Hệ thống' : userName(data, u.updated_by)} · {dateTime(u.created_at)}</span>
          </p>
          {u.kind === 'overdue' ? <p className="mt-0.5 text-slate-600">Quá hạn {dateTime(u.note ?? '')}</p> : u.note && u.kind !== 'report' && <p className="mt-0.5 whitespace-pre-line text-slate-700">{u.note}</p>}
          {u.interim_result && <p className="mt-0.5 text-slate-600">Kết quả tạm thời: {u.interim_result}</p>}
          {u.result && <p className="mt-0.5 whitespace-pre-line text-slate-600">{u.kind === 'issue' ? u.result : `Kết quả: ${u.result}`}</p>}
        </li>
      ))}
    </ol>
  )
}
