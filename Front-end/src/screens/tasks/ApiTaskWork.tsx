import type { ReactNode } from 'react'
import { AlertTriangle, ChevronDown, RefreshCw } from 'lucide-react'
import { can, PERM } from '../../app/permissions'
import { Button } from '../../components/ui/Button'
import { Alert, Progress } from '../../components/ui/Card'
import { userName } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import { dateTime } from '../../utils/format'
import { TaskHistory } from './TaskHistory'
import { TaskManagerPanel } from './TaskManagerPanel'
import { TaskReview } from './TaskReview'
import { TaskOutputPanel } from './TaskOutputPanel'
import { submittedReport } from './useTaskWork'
import { TaskStaffPanel } from './TaskStaffPanel'
import { TaskChecklist } from './TaskChecklist'
import { TaskLayout, TaskProps, type TaskProp } from './TaskLayout'
import { useTaskWork } from './useTaskWork'

/**
 * Chế độ API (T-306): thân ngăn chi tiết công việc – UC-11 (nhân viên được giao) + UC-12 (QLSK phụ trách / Quản lý).
 * Mọi thao tác gọi máy chủ; xong thì tải lại chi tiết + dữ liệu chung (không đổi trạng thái tạm trên trình duyệt).
 */
export function ApiTaskWork({ taskId, baseProps = [], description, extras }: { taskId: string; baseProps?: TaskProp[]; description?: string; extras?: ReactNode }) {
  const { data } = useStore()
  const user = useCurrentUser()
  const work = useTaskWork(taskId, true)
  // useApi().run đã tải lại dữ liệu chung sau mỗi thao tác – ở đây chỉ nạp lại chi tiết / lịch sử / tệp
  const refresh = () => { void work.reload() }

  if (work.error) {
    return <Alert tone="red" title="Không tải được thông tin công việc">{work.error} <Button size="sm" variant="secondary" icon={<RefreshCw className="size-3.5" />} onClick={() => void work.reload()}>Thử lại</Button></Alert>
  }
  const detail = work.detail
  if (!detail) return <p className="text-sm text-slate-500">{work.loading ? 'Đang tải…' : ''}</p>

  const isAssignee = detail.assignee_ids.includes(user.id) && can(user, PERM.TASK_UPDATE)
  const canReview = can(user, PERM.EVENT_SUPERVISE) || (detail.event_manager_id === user.id && can(user, PERM.EVENT_MANAGE))
  const eventActive = detail.event_status === 'in_progress' || detail.event_status === 'assigned'

  const aside = (
    <>
      <TaskProps items={[...baseProps, { label: 'Tiến độ', value: <span className="block w-28"><Progress value={detail.progress_percent} size="sm" showLabel /></span> }]} />
      <TaskProps title="Mốc thực hiện" items={[
        { label: 'Bắt đầu làm', value: detail.started_at ? dateTime(detail.started_at) : '—' },
        { label: 'Minh chứng', value: detail.requires_evidence === false ? 'Không cần' : 'Cần khi hoàn thành' },
        { label: 'Gửi xác nhận', value: detail.submitted_at ? dateTime(detail.submitted_at) : '—' },
        { label: 'Hoàn thành', value: detail.confirmed_at ? <>{dateTime(detail.confirmed_at)}<span className="block text-xs font-normal text-slate-500">{userName(data, detail.confirmed_by ?? undefined)}</span></> : '—' },
      ]} />
    </>
  )

  const main = (
    <>
      {detail.display_status === 'overdue' && (
        <p className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-3 text-sm font-semibold text-white"><AlertTriangle className="size-5 shrink-0" />Công việc đã quá hạn{detail.due_date && ` từ ${dateTime(detail.due_date)}`}</p>
      )}
      {!eventActive && detail.status !== 'done' && <Alert tone="amber">Sự kiện chưa ở giai đoạn thực hiện (chưa hoàn tất phân công, tạm dừng hoặc đã kết thúc) – chưa thao tác được.</Alert>}
      {description && <p className="whitespace-pre-line rounded-lg bg-slate-50 p-4 text-sm text-slate-700">{description}</p>}

      {/* Checklist riêng của người được giao – đặt trên cùng như danh sách việc cần làm */}
      {isAssignee && <TaskChecklist key={detail.id} taskId={detail.id} locked={['pending_review', 'done'].includes(detail.status) || ['paused', 'completed', 'cancelled'].includes(detail.event_status)} />}
      {isAssignee && eventActive && (
        <TaskStaffPanel detail={detail} report={work.report} files={work.files} filesError={work.filesError} revision={work.lastReview} userId={user.id} onChanged={refresh} />
      )}
      {canReview && eventActive && (
        // key theo người đang thực hiện: sau khi phân công lại, ô "Người đang thực hiện" lấy lại mặc định đúng (Tester T-306 MINOR b)
        <TaskManagerPanel key={detail.assignee_ids.join(',')} detail={detail} onChanged={refresh} />
      )}
      <TaskReview key={`review-${detail.status}`} detail={detail} updates={work.updates} files={work.files} filesError={work.filesError} canReview={canReview && eventActive} onChanged={refresh} />
      {canReview && detail.event_status !== 'cancelled' && <TaskOutputPanel key={`output-${detail.id}`} taskId={detail.id} files={work.files} suggested={submittedReport(work.updates)?.result} onChanged={refresh} />}
      {extras}

      {/* Lịch sử thu gọn mặc định – mở khi cần tra cứu */}
      <details className="group rounded-lg border border-slate-200">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-sm font-semibold text-slate-900">
          Lịch sử cập nhật ({work.updates.length})
          <ChevronDown className="size-4 text-slate-400 transition group-open:rotate-180" />
        </summary>
        <div className="border-t border-slate-100 p-4"><TaskHistory updates={work.updates} /></div>
      </details>
    </>
  )

  return <TaskLayout main={main} aside={aside} />
}
