import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Alert } from '../../components/ui/Card'
import { Modal } from '../../components/ui/Overlay'
import { fileApi } from '../../data/api/tasks'

export interface PreviewTarget { id: string; original_name: string; mime_type?: string | null }

const PREVIEWABLE = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif']
export const canPreview = (file?: { mime_type?: string | null }) => PREVIEWABLE.includes(file?.mime_type ?? '')

/** Xem PDF / ảnh ngay trong trang. Kho tệp luôn trả về dạng tải xuống nên đọc nội dung về rồi hiện từ bộ nhớ. */
export function FilePreview({ file, onClose }: { file: PreviewTarget | null; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const id = file?.id, type = file?.mime_type ?? ''
  useEffect(() => {
    if (!id) return
    let live = true
    let made: string | null = null
    setUrl(null)
    setError(null)
    void (async () => {
      try {
        const signed = await fileApi.downloadUrl(id)
        const response = await fetch(signed.url, { credentials: 'omit' })
        if (!response.ok) throw new Error(`Kho tệp trả lỗi ${response.status}`)
        const blob = new Blob([await response.arrayBuffer()], { type })
        if (!live) return
        made = URL.createObjectURL(blob)
        setUrl(made)
      } catch (e) {
        if (live) setError((e as Error).message)
      }
    })()
    return () => { live = false; if (made) URL.revokeObjectURL(made) }
  }, [id, type])

  const download = () => { if (id) void fileApi.downloadUrl(id).then((r) => window.open(r.url, '_blank', 'noopener')).catch((e: Error) => setError(e.message)) }
  return (
    <Modal open={!!file} onClose={onClose} size="xl" title={file?.original_name ?? ''}
      footer={<><Button variant="secondary" onClick={onClose}>Đóng</Button><Button icon={<Download className="size-4" />} onClick={download}>Tải xuống</Button></>}>
      {error ? <Alert tone="red" title="Không mở được tệp">{error}. Bạn vẫn có thể bấm Tải xuống.</Alert>
        : !url ? <p className="grid h-[68dvh] place-items-center text-sm text-slate-500">Đang mở tệp…</p>
          : type === 'application/pdf' ? <iframe src={url} title={file?.original_name} className="h-[68dvh] w-full rounded-lg border border-slate-200" />
            : <img src={url} alt={file?.original_name} className="mx-auto max-h-[68dvh] rounded-lg object-contain" />}
    </Modal>
  )
}
