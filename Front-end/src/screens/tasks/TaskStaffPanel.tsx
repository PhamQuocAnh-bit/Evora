import { useState } from 'react'
import { Flag, Play, Send, Upload } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Alert } from '../../components/ui/Card'
import { Field, Input, Select, Textarea } from '../../components/ui/Form'
import { useToast } from '../../components/ui/Toast'
import { eventApi } from '../../data/api/endpoints'
import { FILE_ACCEPT, fileApi, fileProblem, type ApiFileView, type ApiTaskDetail, type ApiTaskUpdate } from '../../data/api/tasks'
import { useApi } from '../../data/api/useApi'
import { DOCUMENT_TYPES, TaskFiles } from './TaskFiles'

interface Props {
  detail: ApiTaskDetail
  report: ApiTaskUpdate | null
  files: ApiFileView[]
  filesError: string | null
  revision: ApiTaskUpdate | null
  userId: string
  onChanged: () => void
}

/** UC-11 (chế độ API): nhân viên được giao – bắt đầu, lưu cập nhật, báo vấn đề, báo cáo + minh chứng, gửi xác nhận */
export function TaskStaffPanel({ detail, report, files, filesError, revision, userId, onChanged }: Props) {
  const api = useApi()
  const toast = useToast()
  const [progress, setProgress] = useState(Math.min(detail.progress_percent, 95))
  const [note, setNote] = useState('')
  const [interim, setInterim] = useState('')
  const [issue, setIssue] = useState<{ content: string; cause: string; support: string } | null>(null)
  const [docType, setDocType] = useState('evidence')
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState(report?.result ?? '')

  const done = (ok: boolean) => { if (ok) onChanged(); return ok }

  if (detail.status === 'assigned') {
    return (
      <section className="space-y-3 rounded-lg border border-brand-200 bg-brand-50/40 p-4">
        <p className="text-sm text-slate-700">Bấm <b>Bắt đầu thực hiện</b> khi bạn bắt tay vào công việc – hệ thống ghi nhận thời điểm bắt đầu.</p>
        <div className="flex flex-wrap gap-2">
          <Button icon={<Play className="size-4" />} disabled={api.busy} onClick={() => void api.run(() => eventApi.startTask(detail.id), 'Đã bắt đầu thực hiện').then(done)}>Bắt đầu thực hiện</Button>
          <Button variant="ghost" className="text-red-600" icon={<Flag className="size-4" />} onClick={() => setIssue({ content: '', cause: '', support: '' })}>Báo vấn đề</Button>
        </div>
        {issue && issueForm()}
      </section>
    )
  }
  if (detail.status !== 'in_progress') return null

  const saveProgress = () => {
    if (!note.trim()) { toast.error('Nhập nội dung đã thực hiện'); return }
    void api.run(() => eventApi.updateTaskProgress(detail.id, { progress_percent: progress, note: note.trim(), interim_result: interim.trim() || undefined }), 'Đã lưu cập nhật')
      .then((ok) => { if (done(ok)) { setNote(''); setInterim('') } })
  }

  const upload = async (list: FileList | null) => {
    const chosen = [...(list ?? [])]
    if (!chosen.length) return
    const bad = chosen.map((f) => [f.name, fileProblem(f)] as const).filter(([, p]) => p)
    if (bad.length) { toast.error('Tệp không hợp lệ', bad.map(([n, p]) => `${n}: ${p}`).join('; ')); return }
    setUploading(true)
    try {
      // Lần tải đầu tạo báo cáo nháp – minh chứng gắn vào báo cáo (File: entity_type = task_progress)
      const reportId = report?.id ?? (await eventApi.createTaskReport(detail.id, result.trim() || undefined)).report_id
      for (const file of chosen) await fileApi.upload(file, 'task_progress', reportId, docType)
      toast.success(`Đã tải lên ${chosen.length} tệp`)
    } catch (e) {
      toast.error('Không tải được tệp', (e as Error).message)
    } finally {
      setUploading(false)
      onChanged()
    }
  }

  const evidenceCount = files.filter((f) => f.document_type === 'evidence').length
  const submit = () => {
    const missing = [!result.trim() && 'Kết quả công việc', !evidenceCount && 'Ít nhất 1 tệp "Minh chứng"'].filter(Boolean)
    if (!report || missing.length) { toast.error('Chưa gửi được', `Còn thiếu: ${(missing.length ? missing : ['Tệp minh chứng']).join('; ')}`); return }
    void api.run(() => eventApi.submitTask(detail.id, { report_id: report.id, result: result.trim() }), 'Đã gửi xác nhận hoàn thành', 'Quản lý sự kiện sẽ kiểm tra kết quả và minh chứng.').then(done)
  }

  function issueForm() {
    return issue && (
      <div className="grid animate-pop-in gap-3 rounded-lg border border-red-200 bg-red-50/50 p-4">
        <Field label="Nội dung vấn đề" required>{(id) => <Input id={id} maxLength={200} value={issue.content} onChange={(e) => setIssue({ ...issue, content: e.target.value })} />}</Field>
        <Field label="Nguyên nhân">{(id) => <Textarea id={id} rows={2} value={issue.cause} onChange={(e) => setIssue({ ...issue, cause: e.target.value })} />}</Field>
        <Field label="Nhu cầu hỗ trợ">{(id) => <Textarea id={id} rows={2} value={issue.support} onChange={(e) => setIssue({ ...issue, support: e.target.value })} />}</Field>
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="secondary" onClick={() => setIssue(null)}>Hủy</Button>
          <Button size="sm" variant="danger" disabled={api.busy || !issue.content.trim()} onClick={() => void api.run(() => eventApi.reportTaskIssue(detail.id, { content: issue.content.trim(), cause: issue.cause.trim() || undefined, support_needed: issue.support.trim() || undefined }), 'Đã báo vấn đề', 'Quản lý sự kiện đã được thông báo.').then((ok) => { if (done(ok)) setIssue(null) })}>Gửi</Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {revision && (
        <Alert tone="amber" title="Quản lý sự kiện yêu cầu bổ sung / chỉnh sửa">
          <span className="whitespace-pre-line">{revision.note}</span>
          <span className="mt-1 block text-xs">Khi gửi lại, bạn cần tải lại tài liệu / hình ảnh minh chứng vào báo cáo mới bên dưới.</span>
        </Alert>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between"><p className="text-sm font-semibold text-slate-900">Cập nhật tiến độ</p><span className="text-sm font-semibold tabular-nums text-brand-700">{progress}%</span></div>
        <input type="range" min={0} max={95} step={5} value={progress} onChange={(e) => setProgress(Number(e.target.value))} className="w-full accent-brand-600" aria-label="Phần trăm tiến độ" />
        <Field label="Nội dung đã thực hiện" required>{(id) => <Textarea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        <Field label="Kết quả tạm thời">{(id) => <Input id={id} value={interim} onChange={(e) => setInterim(e.target.value)} />}</Field>
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="ghost" className="text-red-600" icon={<Flag className="size-3.5" />} onClick={() => setIssue(issue ? null : { content: '', cause: '', support: '' })}>Báo vấn đề</Button>
          <Button size="sm" disabled={api.busy || !note.trim()} onClick={saveProgress}>Lưu cập nhật</Button>
        </div>
        {issueForm()}
      </section>

      <section className="space-y-3">
        <p className="text-sm font-semibold text-slate-900">Kết quả & minh chứng</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <Field label="Loại tài liệu" className="sm:w-64">{(id) => <Select id={id} value={docType} onChange={(e) => setDocType(e.target.value)} options={DOCUMENT_TYPES} />}</Field>
          <label className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium ring-1 ring-inset ring-slate-300 hover:bg-slate-50 ${uploading ? 'pointer-events-none opacity-60' : ''}`}>
            <Upload className="size-4" /> {uploading ? 'Đang tải lên…' : 'Chọn tệp'}
            <input type="file" multiple accept={FILE_ACCEPT} className="sr-only" disabled={uploading} onChange={(e) => { void upload(e.target.files); e.target.value = '' }} />
          </label>
        </div>
        <p className="text-xs text-slate-500">JPG, PNG, WEBP, PDF, DOCX, XLSX – tối đa 20 MB mỗi tệp. Cần ít nhất 1 tệp loại "Minh chứng" để gửi xác nhận.</p>
        <TaskFiles files={files} error={filesError} canDelete={(f) => f.uploaded_by === userId} onChanged={onChanged} />
        <Field label="Kết quả công việc" required>{(id) => <Textarea id={id} rows={3} value={result} onChange={(e) => setResult(e.target.value)} />}</Field>
        <div className="flex justify-end">
          <Button icon={<Send className="size-4" />} disabled={api.busy || uploading} onClick={submit}>Gửi xác nhận hoàn thành</Button>
        </div>
      </section>
    </div>
  )
}
