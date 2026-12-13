// T-403 / UC-15: sổ vấn đề / rủi ro của sự kiện (chế độ API). QLSK phụ trách / Quản lý: ghi nhận, đổi mức độ, ghi phương án
// xử lý (Đã xử lý / Đang xử lý – mở lại), xem lịch sử. Nhân viên: xem vấn đề mình đã báo. Khách: không có tab này.
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, History, Plus } from 'lucide-react'
import { Badge } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { Card, CardHeader, EmptyState } from '../../../components/ui/Card'
import { ChipMulti } from '../../../components/ui/Choice'
import { Field, Input, Segmented, Select, Textarea } from '../../../components/ui/Form'
import { Modal } from '../../../components/ui/Overlay'
import { ISSUE_SEVERITY, ISSUE_SOURCE, opsApi, type ApiIssue, type ApiIssueDetail, type IssueSeverity, type IssueSource } from '../../../data/api/operations'
import { useApi } from '../../../data/api/useApi'
import { userName } from '../../../data/selectors'
import { useStore } from '../../../data/store'
import type { EventRecord } from '../../../types/models'
import { cn, dateTime } from '../../../utils/format'

type Filter = 'unresolved' | 'resolved' | 'all'
const SOLUTIONS = ['Đổi nhà cung cấp dự phòng', 'Bổ sung nhân sự', 'Thay thiết bị dự phòng', 'Điều chỉnh lịch trình', 'Trao đổi lại với khách hàng', 'Dùng quỹ dự phòng rủi ro']
const localNow = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }

export function IssuesApiTab({ event, canManage, initialIssue }: { event: EventRecord; canManage: boolean; initialIssue?: string }) {
  const { data } = useStore()
  const api = useApi()
  const [filter, setFilter] = useState<Filter>('unresolved')
  const [list, setList] = useState<ApiIssue[] | null>(null)
  const [selected, setSelected] = useState<string | null>(initialIssue ?? null)
  const [creating, setCreating] = useState(false)
  const closed = ['COMPLETED', 'CANCELLED'].includes(event.status)
  const load = useCallback(() => opsApi.issues(event.id).then(setList).catch(() => setList([])), [event.id])
  useEffect(() => { void load() }, [load])

  if (!list) return <p className="py-10 text-center text-sm text-slate-500">Đang tải sổ vấn đề…</p>
  const open = list.filter((i) => i.status === 'unresolved').length
  const shown = filter === 'all' ? list : list.filter((i) => i.status === filter)
  const tasks = data.tasks.filter((t) => t.event_id === event.id)
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
      <Card>
        <CardHeader title="Vấn đề / rủi ro" description={canManage ? `${open} chưa giải quyết · ${list.length} tổng` : 'Các vấn đề bạn đã báo và kết quả xử lý'}
          action={canManage && !closed && <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Ghi nhận</Button>} />
        <div className="px-4 pb-3"><Segmented value={filter} onChange={setFilter} options={[{ value: 'unresolved', label: 'Chưa giải quyết', count: open }, { value: 'resolved', label: 'Đã xử lý', count: list.length - open }, { value: 'all', label: 'Tất cả', count: list.length }]} /></div>
        {!shown.length ? <EmptyState icon={<AlertTriangle className="size-6" />} title="Không có vấn đề" description={canManage ? 'Vấn đề nhân viên báo từ công việc, ghi chú vướng mắc được chuyển, hoặc QLSK ghi nhận sẽ hiện ở đây.' : 'Bạn chưa báo vấn đề nào ở sự kiện này.'} /> : (
          <ul className="max-h-[600px] divide-y divide-slate-100 overflow-y-auto">
            {shown.map((i) => (
              <li key={i.id}>
                <button type="button" onClick={() => setSelected(i.id)} className={cn('w-full px-4 py-3 text-left transition hover:bg-slate-50', selected === i.id && 'bg-brand-50/60')}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900">{i.title}</span>
                    <Badge tone={ISSUE_SEVERITY[i.severity].tone} dot={false}>{ISSUE_SEVERITY[i.severity].label}</Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {i.status === 'resolved' ? <span className="text-emerald-700">Đã xử lý</span> : <span className="text-red-600">Chưa giải quyết</span>} · {ISSUE_SOURCE[i.source]} · {userName(data, i.reported_by)} · {dateTime(i.created_at)}
                  </p>
                  {(i.task_title || i.resolution_count > 0) && <p className="mt-0.5 truncate text-xs text-slate-500">{i.task_title && `Công việc: ${i.task_title}`}{i.task_title && i.resolution_count > 0 && ' · '}{i.resolution_count > 0 && `${i.resolution_count} lần xử lý`}</p>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {selected ? <IssuePanel key={selected} id={selected} canManage={canManage && !closed} onChanged={() => void load()} />
        : <Card className="flex items-center justify-center p-10 text-sm text-slate-500">Chọn một vấn đề để xem chi tiết và ghi nhận xử lý.</Card>}
      <NewIssueModal open={creating} onClose={() => setCreating(false)} tasks={tasks.map((t) => ({ value: t.id, label: t.title }))}
        onSubmit={(input) => api.run(async () => { const saved = await opsApi.createIssue(event.id, input); setSelected(saved.id) }, 'Đã ghi nhận vấn đề').then((ok) => { if (ok) { setCreating(false); void load() } return ok })} />
    </div>
  )
}

function NewIssueModal({ open, onClose, onSubmit, tasks }: {
  open: boolean; onClose: () => void; tasks: { value: string; label: string }[]
  onSubmit: (input: { title: string; description?: string; severity: IssueSeverity; source: IssueSource; task_id?: string }) => Promise<boolean>
}) {
  const empty = { title: '', description: '', severity: 'medium' as IssueSeverity, source: 'manager' as IssueSource, task_id: '' }
  const [form, setForm] = useState(empty)
  return (
    <Modal open={open} onClose={onClose} title="Ghi nhận vấn đề / rủi ro" footer={<>
      <Button variant="secondary" onClick={onClose}>Hủy</Button>
      <Button disabled={!form.title.trim()} onClick={() => void onSubmit({ title: form.title.trim(), description: form.description.trim() || undefined, severity: form.severity, source: form.source, task_id: form.task_id || undefined }).then((ok) => ok && setForm(empty))}>Lưu</Button>
    </>}>
      <div className="space-y-4">
        <Field label="Nội dung vấn đề" required>{(id) => <Input id={id} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="VD: Nhà cung cấp âm thanh báo trễ 1 ngày" />}</Field>
        <ChipMulti suggest value={form.title} onChange={(title) => setForm({ ...form, title })} options={['Nhà cung cấp giao trễ', 'Thời tiết xấu', 'Thiếu nhân sự', 'Thiết bị hỏng', 'Khách đổi yêu cầu gấp', 'Vượt dự toán']} />
        <Field label="Mô tả">{(id) => <Textarea id={id} rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Mức độ" required>{(id) => <Select id={id} value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value as IssueSeverity })} options={Object.entries(ISSUE_SEVERITY).map(([value, s]) => ({ value, label: s.label }))} />}</Field>
          <Field label="Nguồn thông tin" required>{(id) => <Select id={id} value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value as IssueSource })} options={Object.entries(ISSUE_SOURCE).map(([value, label]) => ({ value, label }))} />}</Field>
        </div>
        {tasks.length > 0 && <Field label="Công việc liên quan">{(id) => <Select id={id} value={form.task_id} onChange={(e) => setForm({ ...form, task_id: e.target.value })} placeholder="— Không gắn công việc —" options={tasks} />}</Field>}
      </div>
    </Modal>
  )
}

function IssuePanel({ id, canManage, onChanged }: { id: string; canManage: boolean; onChanged: () => void }) {
  const { data } = useStore()
  const api = useApi()
  const [detail, setDetail] = useState<ApiIssueDetail | null>(null)
  const [missing, setMissing] = useState(false)
  const [form, setForm] = useState({ solution: '', result: 'resolved' as 'resolved' | 'in_progress', performer: '', handled: localNow(), note: '' })
  const load = useCallback(() => opsApi.issue(id).then(setDetail).catch(() => setMissing(true)), [id])
  useEffect(() => { void load() }, [load])

  if (missing) return <Card className="p-6 text-sm text-slate-500">Không xem được vấn đề này.</Card>
  if (!detail) return <Card className="p-6 text-sm text-slate-500">Đang tải…</Card>
  const refresh = () => { void load(); onChanged() }
  const record = () => api.run(() => opsApi.addResolution(id, {
    solution: form.solution.trim(), result: form.result, performer: form.performer.trim() || undefined, handled_at: new Date(form.handled).toISOString(), note: form.note.trim() || undefined,
  }), form.result === 'resolved' ? 'Ghi nhận xử lý thành công' : 'Đã ghi nhận, vấn đề chưa được giải quyết').then((ok) => { if (ok) { setForm({ solution: '', result: 'resolved', performer: '', handled: localNow(), note: '' }); refresh() } })

  return (
    <Card className="flex flex-col">
      <div className="space-y-2 border-b border-slate-100 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={detail.status === 'resolved' ? 'green' : 'red'} dot={false}>{detail.status === 'resolved' ? 'Đã xử lý' : 'Chưa giải quyết'}</Badge>
          <Badge tone="gray" dot={false}>{ISSUE_SOURCE[detail.source]}</Badge>
          {canManage ? (
            <div className="w-40"><Select value={detail.severity} onChange={(e) => void api.run(() => opsApi.updateIssue(id, e.target.value as IssueSeverity), 'Đã đổi mức độ').then((ok) => ok && refresh())} options={Object.entries(ISSUE_SEVERITY).map(([value, s]) => ({ value, label: `Mức độ: ${s.label}` }))} /></div>
          ) : <Badge tone={ISSUE_SEVERITY[detail.severity].tone} dot={false}>{ISSUE_SEVERITY[detail.severity].label}</Badge>}
        </div>
        <h3 className="text-base font-semibold text-slate-900">{detail.title}</h3>
        {detail.description && <p className="text-sm whitespace-pre-line text-slate-700">{detail.description}</p>}
        <p className="text-xs text-slate-500">Báo bởi {userName(data, detail.reported_by)} lúc {dateTime(detail.created_at)}{detail.task_title && ` · công việc ${detail.task_title}`}</p>
      </div>

      <div className="space-y-3 p-5">
        <p className="text-sm font-semibold text-slate-900">Các lần xử lý ({detail.resolutions.length})</p>
        {!detail.resolutions.length && <p className="text-xs text-slate-500">Chưa ghi nhận xử lý.</p>}
        <ol className="space-y-2">
          {detail.resolutions.map((r) => (
            <li key={r.id} className={cn('rounded-lg p-3 text-sm ring-1', r.result === 'resolved' ? 'bg-emerald-50/60 ring-emerald-200' : 'bg-amber-50/60 ring-amber-200')}>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <Badge tone={r.result === 'resolved' ? 'green' : 'amber'} dot={false}>{r.result === 'resolved' ? 'Đã xử lý' : 'Đang xử lý'}</Badge>
                <span>xử lý {dateTime(r.handled_at)}{r.performer && ` · ${r.performer}`} · ghi bởi {userName(data, r.recorded_by)}</span>
              </div>
              <p className="mt-1 whitespace-pre-line text-slate-800">{r.solution}</p>
              {r.note && <p className="mt-1 text-xs text-slate-600">{r.note}</p>}
            </li>
          ))}
        </ol>

        {canManage && (
          <div className="space-y-3 rounded-lg bg-slate-50 p-4 ring-1 ring-slate-200">
            <p className="text-sm font-semibold text-slate-900">Ghi nhận phương án xử lý</p>
            <ChipMulti suggest value={form.solution} onChange={(solution) => setForm({ ...form, solution })} options={SOLUTIONS} />
            <Textarea rows={2} value={form.solution} onChange={(e) => setForm({ ...form, solution: e.target.value })} placeholder="Phương án xử lý đã thống nhất *" />
            <div className="grid gap-3 sm:grid-cols-3">
              <Segmented value={form.result} onChange={(result) => setForm({ ...form, result })} options={[{ value: 'resolved', label: 'Đã xử lý' }, { value: 'in_progress', label: 'Đang xử lý' }]} />
              <Input value={form.performer} onChange={(e) => setForm({ ...form, performer: e.target.value })} placeholder="Người / bộ phận thực hiện" />
              <Input type="datetime-local" value={form.handled} max={localNow()} onChange={(e) => setForm({ ...form, handled: e.target.value })} aria-label="Thời điểm xử lý" />
            </div>
            <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Ghi chú (không bắt buộc)" />
            <div className="flex justify-end"><Button size="sm" icon={<CheckCircle2 className="size-4" />} disabled={!form.solution.trim() || !form.handled} loading={api.busy} onClick={() => void record()}>Lưu</Button></div>
          </div>
        )}

        {!!detail.history.length && (
          <div>
            <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-900"><History className="size-4 text-slate-400" />Lịch sử</p>
            <ul className="space-y-1 text-xs text-slate-600">
              {detail.history.map((h) => <li key={h.id}>{dateTime(h.created_at)} · {userName(data, h.actor_id ?? undefined)}: {h.note ?? h.new_status}</li>)}
            </ul>
          </div>
        )}
      </div>
    </Card>
  )
}
