import { useState } from 'react'
import { Download, FileImage, FileSpreadsheet, FileText, Trash2 } from 'lucide-react'
import { Alert } from '../../components/ui/Card'
import { useToast } from '../../components/ui/Toast'
import { fileApi, type ApiFileView } from '../../data/api/tasks'
import { relative } from '../../utils/format'
import { canPreview, FilePreview } from './FilePreview'

export const DOCUMENT_TYPES: { value: string; label: string }[] = [
  { value: 'evidence', label: 'Minh chứng (tài liệu / hình ảnh)' },
  { value: 'invoice', label: 'Hóa đơn' },
  { value: 'receipt', label: 'Chứng từ / biên nhận' },
  { value: 'other', label: 'Giấy tờ khác' },
]
const LABEL: Record<string, string> = Object.fromEntries(DOCUMENT_TYPES.map((d) => [d.value, d.label.split(' (')[0]]))

const icon = (file: ApiFileView) =>
  file.file_kind === 'image' ? <FileImage className="size-4 text-sky-500" /> : /sheet|xlsx/.test(file.mime_type ?? file.original_name) ? <FileSpreadsheet className="size-4 text-emerald-600" /> : <FileText className="size-4 text-red-500" />

const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/** Tệp đính kèm của báo cáo công việc (File Service). URL tải là URL ký ngắn hạn – lấy mới mỗi lần bấm. */
export function TaskFiles({ files, error, canDelete, onChanged }: { files: ApiFileView[]; error?: string | null; canDelete?: (file: ApiFileView) => boolean; onChanged?: () => void }) {
  const toast = useToast()
  const [viewing, setViewing] = useState<ApiFileView | null>(null)

  const download = async (file: ApiFileView) => {
    try {
      const { url } = await fileApi.downloadUrl(file.id)
      window.open(url, '_blank', 'noopener')
    } catch (e) {
      toast.error('Không tải được tệp', (e as Error).message)
    }
  }
  const remove = async (file: ApiFileView) => {
    try {
      await fileApi.remove(file.id)
      toast.success('Đã xóa tệp')
      onChanged?.()
    } catch (e) {
      toast.error('Không xóa được tệp', (e as Error).message)
    }
  }

  if (error) return <Alert tone="red" title="Không tải được tài liệu / minh chứng">{error} – vui lòng thử lại. Chưa đủ thông tin thì không xác nhận hoàn thành.</Alert>
  if (!files.length) return <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-center text-sm text-slate-500">Chưa có tệp nào.</p>
  return (
    <>
    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
      {files.map((file) => (
        <li key={file.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
          {icon(file)}
          <button type="button" onClick={() => (canPreview(file) ? setViewing(file) : void download(file))} title={canPreview(file) ? `Xem ${file.original_name}` : `Tải ${file.original_name}`}
            className="min-w-40 flex-1 truncate text-left font-medium text-slate-800 hover:text-brand-700 hover:underline">{file.original_name}</button>
          <span className="text-xs text-slate-500">{LABEL[file.document_type ?? 'other'] ?? 'Khác'} · {size(file.size_bytes)}{file.uploaded_at && ` · ${relative(file.uploaded_at)}`}</span>
          <span className="flex gap-1">
            <button onClick={() => void download(file)} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800" aria-label={`Tải ${file.original_name}`}><Download className="size-4" /></button>
            {canDelete?.(file) && <button onClick={() => void remove(file)} className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600" aria-label={`Xóa ${file.original_name}`}><Trash2 className="size-4" /></button>}
          </span>
        </li>
      ))}
    </ul>
    <FilePreview file={viewing} onClose={() => setViewing(null)} />
    </>
  )
}
