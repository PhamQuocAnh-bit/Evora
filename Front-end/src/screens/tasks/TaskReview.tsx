import { useState, type ReactNode } from 'react'
import { Check, ClipboardCheck, RotateCcw } from 'lucide-react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Alert } from '../../components/ui/Card'
import { Field, Textarea } from '../../components/ui/Form'
import { eventApi } from '../../data/api/endpoints'
import type { ApiFileView, ApiTaskDetail, ApiTaskUpdate } from '../../data/api/tasks'
import { useApi } from '../../data/api/useApi'
import { userName } from '../../data/selectors'
import { useStore } from '../../data/store'
import { cn, dateTime } from '../../utils/format'
import { TaskFiles } from './TaskFiles'
import { submittedReport } from './useTaskWork'

interface Props {
  detail: ApiTaskDetail
  updates: ApiTaskUpdate[]
  files: ApiFileView[]
  filesError: string | null
  /** Quản lý sự kiện phụ trách hoặc Quản lý, khi sự kiện đang thực hiện; còn lại chỉ xem kết quả đánh giá */
  canReview: boolean
  onChanged: () => void
}

/** UC-12: "Đánh giá của quản lý" – luôn hiện trong chi tiết công việc để biết đã hoàn thành chưa, ai đánh giá, nhận xét gì */
export function TaskReview({ detail, updates, files, filesError, canReview, onChanged }: Props) {
  const { data } = useStore()
  const api = useApi()
  const [passed, setPassed] = useState<boolean | null>(null)
  const [note, setNote] = useState('')

  const review = updates.find((u) => u.kind === 'review')
  const submitted = submittedReport(updates)
  const pending = detail.status === 'pending_review'
  const done = detail.status === 'done'
  const needsEvidence = detail.requires_evidence !== false
  const evidence = files.filter((f) => f.document_type === 'evidence').length
  // Việc cần minh chứng: chưa xem được tệp hoặc tệp đã bị xóa thì chưa thể đánh giá hoàn thành (máy chủ cũng kiểm)
  const blocked = needsEvidence && (!!filesError || !evidence)

  const badge = done ? <Badge tone="green">Đã hoàn thành</Badge> : pending ? <Badge tone="amber">Chờ đánh giá</Badge> : review ? <Badge tone="red">Chưa hoàn thành</Badge> : <Badge tone="gray">Chưa gửi kết quả</Badge>
  const save = () => void api.run(
    () => eventApi.reviewTask(detail.id, { decision: passed ? 'approve' : 'request_revision', note: note.trim() || undefined }),
    passed ? 'Đã đánh giá: hoàn thành' : 'Đã đánh giá: chưa hoàn thành', passed ? undefined : 'Nhân viên nhận được nội dung cần bổ sung.',
  ).then((ok) => { if (ok) { setPassed(null); setNote(''); onChanged() } })

  return (
    <section className={cn('space-y-3 rounded-lg border p-4', pending && canReview ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><ClipboardCheck className="size-4 text-brand-600" />Đánh giá của quản lý</h3>
        {badge}
      </div>

      {review && !pending && (
        <div className="text-sm">
          {review.note && <p className="whitespace-pre-line text-slate-800">{review.note}</p>}
          <p className="text-xs text-slate-500">{userName(data, review.updated_by)} · {dateTime(review.created_at)}</p>
        </div>
      )}
      {!pending && !done && (
        <p className="text-sm text-slate-600">{review ? 'Nhân viên cần bổ sung rồi gửi lại để được đánh giá.' : `Quản lý đánh giá sau khi nhân viên gửi kết quả${needsEvidence ? ' kèm tệp minh chứng' : ''}.`}</p>
      )}

      {(pending || done) && (
        <div className="space-y-2">
          <p className="text-sm whitespace-pre-line text-slate-800"><span className="text-slate-500">Kết quả nhân viên gửi: </span>{submitted?.result ?? 'Không đọc được kết quả.'}</p>
          {needsEvidence || files.length ? <TaskFiles files={files} error={filesError} /> : <p className="text-sm text-slate-500">Công việc này không cần tệp minh chứng.</p>}
        </div>
      )}
      {pending && !canReview && <p className="text-sm text-slate-600">Đã gửi kết quả, đang chờ quản lý đánh giá.</p>}

      {pending && canReview && (
        <div className="space-y-3 border-t border-amber-200 pt-3">
          {needsEvidence && !filesError && !evidence && <Alert tone="red">Công việc này cần minh chứng nhưng không còn tệp nào – hãy chọn “Chưa hoàn thành” để nhân viên bổ sung.</Alert>}
          <div role="radiogroup" aria-label="Kết quả đánh giá" className="grid gap-2 sm:grid-cols-2">
            <Choice on={passed === true} tone="green" disabled={blocked} onClick={() => setPassed(true)} icon={<Check className="size-4" />} title="Đã hoàn thành" hint="Kết quả đạt yêu cầu" />
            <Choice on={passed === false} tone="red" onClick={() => setPassed(false)} icon={<RotateCcw className="size-4" />} title="Chưa hoàn thành" hint="Trả lại để bổ sung, làm tiếp" />
          </div>
          {passed !== null && (
            <Field label={passed ? 'Nhận xét' : 'Nội dung cần bổ sung'} required={!passed} hint={passed ? 'Không bắt buộc' : undefined}>
              {(id) => <Textarea id={id} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}
            </Field>
          )}
          <div className="flex justify-end"><Button disabled={api.busy || passed === null || (passed ? blocked : !note.trim())} onClick={save}>Lưu đánh giá</Button></div>
        </div>
      )}
    </section>
  )
}

function Choice({ on, tone, disabled, onClick, icon, title, hint }: { on: boolean; tone: 'green' | 'red'; disabled?: boolean; onClick: () => void; icon: ReactNode; title: string; hint: string }) {
  const active = tone === 'green' ? 'bg-emerald-50 text-emerald-800 ring-2 ring-emerald-500' : 'bg-red-50 text-red-800 ring-2 ring-red-500'
  return (
    <button type="button" role="radio" aria-checked={on} disabled={disabled} onClick={onClick}
      className={cn('flex items-center gap-3 rounded-lg px-3 py-2.5 text-left ring-inset disabled:cursor-not-allowed disabled:opacity-50', on ? active : 'bg-white text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50')}>
      {icon}<span><span className="block text-sm font-semibold">{title}</span><span className="block text-xs opacity-80">{hint}</span></span>
    </button>
  )
}
