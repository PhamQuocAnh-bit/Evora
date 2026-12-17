import { useState, type ReactNode } from 'react'
import { FileDown } from 'lucide-react'
import { Button } from '../components/ui/Button'
import { useToast } from '../components/ui/Toast'
import type { PdfDoc } from './pdf'

/** Nút xuất PDF: soạn văn bản lúc bấm, báo rõ khi đang tạo hoặc lỗi */
export function PdfButton({ make, children = 'Xuất PDF', size, variant = 'secondary' }: { make: () => PdfDoc | Promise<PdfDoc>; children?: ReactNode; size?: 'sm' | 'md' | 'lg'; variant?: 'primary' | 'secondary' | 'ghost' }) {
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const run = async () => {
    setBusy(true)
    try {
      const [doc, { exportPdf }] = await Promise.all([make(), import('./pdf')])
      await exportPdf(doc)
      toast.success('Đã tạo tệp PDF', `${doc.file}.pdf`)
    } catch (e) {
      toast.error('Không tạo được tệp PDF', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return <Button size={size} variant={variant} icon={<FileDown className="size-4" />} disabled={busy} onClick={() => void run()}>{busy ? 'Đang tạo PDF…' : children}</Button>
}
