import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Plus } from 'lucide-react'
import { StatusBadge } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { Card, EmptyState } from '../../../components/ui/Card'
import { Field, Input, Select, Textarea } from '../../../components/ui/Form'
import { Modal } from '../../../components/ui/Overlay'
import { useToast } from '../../../components/ui/Toast'
import { ISSUE_STATUS, SEVERITY } from '../../../constants/status'
import { userName } from '../../../data/selectors'
import { useCurrentUser, useStore } from '../../../data/store'
import type { EventIssue, EventRecord, IssueSeverity } from '../../../types/models'
import { cn, dateTime, uid } from '../../../utils/format'

type Draft = Pick<EventIssue, 'title' | 'description' | 'severity' | 'solution' | 'result' | 'status'> & { id?: string; task_id?: string }
const blank: Draft = { title: '', description: '', severity: 'MEDIUM', solution: '', result: '', status: 'OPEN' }

/** UC-15: ghi nhận vấn đề, phương án xử lý và kết quả */
export function IssuesTab({ event, canManage }: { event: EventRecord; canManage: boolean }) {
  const { data, commit } = useStore()
  const user = useCurrentUser()
  const toast = useToast()
  const [editing, setEditing] = useState<Draft | null>(null)
  const issues = data.issues.filter((item) => item.event_id === event.id)

  const save = () => {
    if (!editing || !editing.title.trim()) { toast.error('Nhập tiêu đề vấn đề'); return }
    if (editing.status === 'RESOLVED' && !editing.result?.trim()) { toast.error('Nhập kết quả xử lý trước khi đóng vấn đề'); return }
    const id = editing.id ?? uid('is')
    commit((draft) => {
      const target = draft.issues.find((item) => item.id === id)
      if (target) Object.assign(target, editing)
      else draft.issues.unshift({ ...editing, id, event_id: event.id, reported_by: user.id, created_at: new Date().toISOString() })
      if (editing.status === 'RESOLVED' && editing.task_id) {
        const task = draft.tasks.find((item) => item.id === editing.task_id)
        if (task && task.status === 'ISSUE') { task.status = 'IN_PROGRESS'; task.flagged = false }
      }
    }, { entity_type: 'EVENT', entity_id: event.id, action: editing.id ? `Cập nhật vấn đề "${editing.title}"` : `Ghi nhận vấn đề "${editing.title}"`, to_status: editing.status })
    toast.success('Đã lưu vấn đề')
    setEditing(null)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500"><b className="text-slate-900">{issues.filter((i) => i.status !== 'RESOLVED').length}</b> vấn đề đang mở · {issues.length} tổng</p>
        {canManage && <Button icon={<Plus className="size-4" />} onClick={() => setEditing(blank)}>Ghi nhận vấn đề</Button>}
      </div>
      {!issues.length ? <Card><EmptyState icon={<CheckCircle2 className="size-6" />} title="Không có vấn đề phát sinh" description="Các rủi ro, sự cố trong quá trình tổ chức sẽ được ghi nhận tại đây." /></Card> : (
        <div className="grid gap-4 lg:grid-cols-2">
          {issues.map((issue) => {
            const task = data.tasks.find((t) => t.id === issue.task_id)
            return (
              <Card key={issue.id} className={cn('p-5', issue.status !== 'RESOLVED' && issue.severity === 'HIGH' && 'border-orange-200', issue.severity === 'CRITICAL' && issue.status !== 'RESOLVED' && 'border-red-300')}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 gap-3">
                    <AlertTriangle className={cn('mt-0.5 size-5 shrink-0', issue.status === 'RESOLVED' ? 'text-emerald-500' : 'text-orange-500')} />
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{issue.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{userName(data, issue.reported_by)} · {dateTime(issue.created_at)}{task && ` · ${task.title}`}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5"><StatusBadge map={ISSUE_STATUS} value={issue.status} /><StatusBadge map={SEVERITY} value={issue.severity} /></div>
                </div>
                <p className="mt-3 text-sm text-slate-700">{issue.description}</p>
                {issue.solution && <div className="mt-3 rounded-lg bg-brand-50/70 px-3 py-2 text-sm"><b className="text-brand-900">Phương án:</b> <span className="text-slate-700">{issue.solution}</span></div>}
                {issue.result && <div className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm"><b className="text-emerald-900">Kết quả:</b> <span className="text-slate-700">{issue.result}</span></div>}
                {canManage && <div className="mt-4 flex justify-end"><Button size="sm" variant="secondary" onClick={() => setEditing({ ...blank, ...issue })}>Cập nhật xử lý</Button></div>}
              </Card>
            )
          })}
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} size="lg" title={editing?.id ? 'Cập nhật vấn đề' : 'Ghi nhận vấn đề'} footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Hủy</Button><Button onClick={save}>Lưu</Button></>}>
        {editing && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tiêu đề" required className="sm:col-span-2">{(id) => <Input id={id} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />}</Field>
            <Field label="Mức độ">{(id) => <Select id={id} value={editing.severity} onChange={(e) => setEditing({ ...editing, severity: e.target.value as IssueSeverity })} options={Object.entries(SEVERITY).map(([v, m]) => ({ value: v, label: m.label }))} />}</Field>
            <Field label="Trạng thái">{(id) => <Select id={id} value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as EventIssue['status'] })} options={Object.entries(ISSUE_STATUS).map(([v, m]) => ({ value: v, label: m.label }))} />}</Field>
            <Field label="Mô tả" className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />}</Field>
            <Field label="Phương án xử lý đã thống nhất" className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={editing.solution ?? ''} onChange={(e) => setEditing({ ...editing, solution: e.target.value })} />}</Field>
            <Field label="Kết quả xử lý" className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={editing.result ?? ''} onChange={(e) => setEditing({ ...editing, result: e.target.value })} />}</Field>
          </div>
        )}
      </Modal>
    </div>
  )
}
