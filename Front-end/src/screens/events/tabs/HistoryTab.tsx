import { FileImage, FileSpreadsheet, FileText } from 'lucide-react'
import { can, PERM } from '../../../app/permissions'
import { StatusTimeline } from '../../../components/portal/StatusTimeline'
import { StatusBadge } from '../../../components/ui/Badge'
import { Avatar, Card, CardHeader, EmptyState } from '../../../components/ui/Card'
import { EVENT_STATUS, TASK_STATUS } from '../../../constants/status'
import { userName } from '../../../data/selectors'
import { useCurrentUser, useStore } from '../../../data/store'
import type { EventRecord, EventStatus, TaskStatus } from '../../../types/models'
import { dateTime, relative } from '../../../utils/format'
import { LiveActivityFeed } from '../../dashboard/LiveActivityFeed'

const ICON = { IMAGE: <FileImage className="size-5 text-sky-500" />, PDF: <FileText className="size-5 text-red-500" />, EXCEL: <FileSpreadsheet className="size-5 text-emerald-600" /> }

/** Tài liệu / minh chứng của sự kiện và lịch sử thay đổi trạng thái (FR-31) */
export function HistoryTab({ event }: { event: EventRecord }) {
  const { data, apiMode } = useStore()
  const user = useCurrentUser()
  const tasks = data.tasks.filter((task) => task.event_id === event.id)
  const files = tasks.flatMap((task) => task.evidences.map((file) => ({ ...file, task: task.title })))
  const taskIds = new Set(tasks.map((task) => task.id))
  const logs = data.activities
    .filter((item) => (item.entity_type === 'EVENT' && item.entity_id === event.id) || (item.entity_type === 'TASK' && taskIds.has(item.entity_id)))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))

  return (
    <div className="grid items-start gap-6 xl:grid-cols-5">
      {apiMode && can(user, [PERM.EVENT_SUPERVISE, PERM.EVENT_MANAGE]) ? (
        <div className="xl:col-span-3"><LiveActivityFeed title="Lịch sử sự kiện" requestId={event.event_request_id} version={event.status} /></div>
      ) : <Card className="xl:col-span-3">
        <CardHeader title={apiMode ? 'Lịch sử trạng thái' : 'Lịch sử hoạt động'} description={apiMode ? 'Ai đổi trạng thái, khi nào, lý do' : `${logs.length} bản ghi`} />
        {apiMode ? <StatusTimeline kind="event" id={event.id} version={event.status} /> : !logs.length ? <EmptyState title="Chưa có hoạt động" /> : (
          <ol className="px-5 py-4">
            {logs.map((log, index) => {
              const task = log.entity_type === 'TASK' ? tasks.find((t) => t.id === log.entity_id) : undefined
              return (
                <li key={log.id} className="relative flex gap-3 pb-6 last:pb-0">
                  {index < logs.length - 1 && <span className="absolute top-8 bottom-0 left-[13px] w-px bg-slate-200" />}
                  <Avatar name={userName(data, log.actor_id)} size="xs" className="mt-0.5 size-7" />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="text-slate-700"><b className="font-medium text-slate-900">{userName(data, log.actor_id)}</b> · {log.action}</p>
                    {task && <p className="mt-0.5 truncate text-xs text-slate-500">Công việc: {task.title}</p>}
                    {log.to_status && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                        {log.from_status && <><Status entity={log.entity_type} value={log.from_status} /> →</>}
                        <Status entity={log.entity_type} value={log.to_status} />
                      </div>
                    )}
                    {log.note && <p className="mt-1.5 rounded-md bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">“{log.note}”</p>}
                    <p className="mt-1 text-xs text-slate-500" title={dateTime(log.created_at)}>{relative(log.created_at)}</p>
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </Card>}
      <Card className="xl:col-span-2">
        <CardHeader title="Tài liệu & minh chứng" description={`${files.length} tệp`} />
        {!files.length ? <EmptyState title="Chưa có tài liệu" description="Minh chứng công việc nhân viên tải lên sẽ hiển thị tại đây." /> : (
          <ul className="divide-y divide-slate-100">
            {files.map((file) => (
              <li key={file.id} className="flex items-center gap-3 px-5 py-3">
                <span className="flex size-9 items-center justify-center rounded-lg bg-slate-50">{ICON[file.file_type]}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">{file.file_name}</p>
                  <p className="truncate text-xs text-slate-500">{file.task} · {file.size}</p>
                </div>
                <span className="text-xs text-slate-500">{relative(file.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

function Status({ entity, value }: { entity: string; value: string }) {
  if (entity === 'EVENT' && value in EVENT_STATUS) return <StatusBadge map={EVENT_STATUS} value={value as EventStatus} />
  if (entity === 'TASK' && value in TASK_STATUS) return <StatusBadge map={TASK_STATUS} value={value as TaskStatus} />
  return <span>{value}</span>
}
