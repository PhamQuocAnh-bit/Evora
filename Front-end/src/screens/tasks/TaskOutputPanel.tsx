// Góp ý GVHD 17/12/2026: khách chỉ xem KẾT QUẢ của công việc; quản lý đánh dấu rõ thứ nào đưa cho khách để không bị nhầm.
import { useCallback, useEffect, useState } from 'react'
import { Eye, EyeOff, PackageCheck } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Field, Textarea } from '../../components/ui/Form'
import { useToast } from '../../components/ui/Toast'
import { outputApi, type TaskOutput } from '../../data/api/reports'
import { fileApi, type ApiFileView } from '../../data/api/tasks'
import { useApi } from '../../data/api/useApi'
import { cn } from '../../utils/format'
import { TaskFiles } from './TaskFiles'

/** Hóa đơn, chứng từ là giấy tờ nội bộ – máy chủ cũng từ chối chia sẻ */
const SHAREABLE = ['evidence', 'other']

/** Bảng của quản lý: cho khách thấy công việc hay không, kết quả công bố, tệp nào khách xem được */
export function TaskOutputPanel({ taskId, files, suggested, onChanged }: { taskId: string; files: ApiFileView[]; suggested?: string | null; onChanged: () => void }) {
  const api = useApi()
  const toast = useToast()
  const [saved, setSaved] = useState<TaskOutput | null>(null)
  const [visible, setVisible] = useState(false)
  const [output, setOutput] = useState('')
  const load = useCallback(() => outputApi.get(taskId).then((o) => { setSaved(o); setVisible(o.visible); setOutput(o.output ?? '') }).catch(() => setSaved(null)), [taskId])
  useEffect(() => { void load() }, [load])
  if (!saved) return null
  const dirty = visible !== saved.visible || output.trim() !== (saved.output ?? '')
  const shareable = files.filter((f) => SHAREABLE.includes(f.document_type ?? 'other'))
  const shared = shareable.filter((f) => f.is_customer_visible).length
  const toggle = async (file: ApiFileView) => {
    try {
      await outputApi.shareFile(file.id, !file.is_customer_visible)
      toast.success(file.is_customer_visible ? 'Đã ẩn tệp với khách' : 'Khách đã xem được tệp này', file.original_name)
      onChanged()
    } catch (e) { toast.error('Chưa đổi được', (e as Error).message) }
  }
  return (
    <section className={cn('space-y-3 rounded-lg border p-4', saved.visible ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><PackageCheck className="size-4 text-brand-600" />Kết quả đưa cho khách</h3>
        <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold', saved.visible ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700')}>{saved.visible ? <><Eye className="size-3.5" />Khách thấy công việc này</> : <><EyeOff className="size-3.5" />Chỉ nội bộ</>}</span>
      </div>
      <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" className="mt-0.5" checked={visible} onChange={(e) => setVisible(e.target.checked)} /><span>Cho khách thấy tên công việc, tiến độ và kết quả. Mô tả cách làm, người làm, ghi chú và chi phí luôn được giữ nội bộ.</span></label>
      {visible && (
        <Field label="Kết quả công bố" hint="Viết cho khách đọc: đã có gì, số lượng, ở đâu. Để trống thì khách chỉ thấy tiến độ.">
          {(id) => <Textarea id={id} rows={2} maxLength={2000} value={output} onChange={(e) => setOutput(e.target.value)} placeholder="Ví dụ: Sân khấu 8×5 m và màn LED P3 đã lắp xong, chạy thử đạt." />}
        </Field>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {visible && !output.trim() && suggested && <Button size="sm" variant="ghost" onClick={() => setOutput(suggested)}>Lấy từ kết quả nhân viên gửi</Button>}
        <Button size="sm" disabled={api.busy || !dirty} onClick={() => void api.run(() => outputApi.save(taskId, visible, visible ? output.trim() || undefined : undefined), visible ? 'Đã cập nhật phần khách xem' : 'Đã ẩn công việc với khách').then((ok) => { if (ok) void load() })}>Lưu</Button>
      </div>
      {shareable.length > 0 && (
        <div className="border-t border-slate-200 pt-3">
          <p className="mb-2 text-xs font-medium text-slate-600">Tệp khách xem được: {shared}/{shareable.length}</p>
          <ul className="space-y-1.5">
            {shareable.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-1.5 text-sm ring-1 ring-slate-200">
                <span className="min-w-0 truncate text-slate-800">{f.original_name}</span>
                <button type="button" aria-pressed={f.is_customer_visible} disabled={!saved.visible} title={saved.visible ? undefined : 'Cho khách thấy công việc trước'} onClick={() => void toggle(f)}
                  className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium ring-1 ring-inset disabled:opacity-50', f.is_customer_visible ? 'bg-emerald-50 text-emerald-800 ring-emerald-600/30' : 'bg-slate-50 text-slate-600 ring-slate-300')}>
                  {f.is_customer_visible ? <><Eye className="size-3.5" />Khách xem</> : <><EyeOff className="size-3.5" />Nội bộ</>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

/** Phía khách hàng: kết quả đã công bố + tệp được chia sẻ */
export function CustomerTaskOutput({ taskId }: { taskId: string }) {
  const [output, setOutput] = useState<TaskOutput | null>(null)
  const [files, setFiles] = useState<ApiFileView[]>([])
  useEffect(() => {
    let live = true
    outputApi.get(taskId).then(async (o) => {
      const lists = await Promise.all(o.report_ids.map((id) => fileApi.list('task_progress', id).catch(() => [])))
      if (live) { setOutput(o); setFiles(lists.flat()) }
    }).catch(() => undefined)
    return () => { live = false }
  }, [taskId])
  if (!output) return null
  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><PackageCheck className="size-4 text-brand-600" />Kết quả bàn giao</h3>
      {output.output ? <p className="rounded-lg bg-emerald-50 p-4 text-sm whitespace-pre-line text-emerald-950">{output.output}</p>
        : <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">Evora sẽ cập nhật kết quả tại đây khi hạng mục hoàn thành.</p>}
      {files.length > 0 && <TaskFiles files={files} />}
    </section>
  )
}
