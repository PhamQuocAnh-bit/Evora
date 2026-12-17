import type { ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button, IconButton } from '../../components/ui/Button'
import { Card, CardHeader } from '../../components/ui/Card'
import { Input, Select } from '../../components/ui/Form'
import type { ApiPackageTask } from '../../data/api/operations'
import type { QuotationItem } from '../../types/models'
import { cn, uid } from '../../utils/format'
import { COMMON_PHASE, offsetLabel, PACKAGE_PRIORITY, packageTaskSections } from './packageTasks'

/** itemId: hạng mục báo giá mà công việc thực hiện; rỗng = việc chung, ngoài báo giá */
export interface PackageTaskDraft extends ApiPackageTask { key: string; itemId: string }

// Việc theo hạng mục để trống nguồn lực: khi lập kế hoạch lấy theo chi tiết của hạng mục báo giá
const newTask = (itemId: string): PackageTaskDraft => ({
  key: uid('pt'), itemId, phase_name: COMMON_PHASE, title: '', description: null, start_offset_days: -7, due_offset_days: -3, priority: 'medium', estimated_hours: null, deliverable: null,
  planned_resources: itemId ? [] : [{ type: 'personnel', name: 'Điều phối', quantity: 1, unit: 'người' }],
})
const PRIORITIES = Object.entries(PACKAGE_PRIORITY).map(([value, { label }]) => ({ value, label }))

/** Soạn công việc của gói theo đúng báo giá: mỗi hạng mục có danh sách việc riêng, việc chung nằm ở cuối */
export function PackageTasksEditor({ items, tasks, onChange }: { items: QuotationItem[]; tasks: PackageTaskDraft[]; onChange: (next: PackageTaskDraft[]) => void }) {
  const set = (key: string, patch: Partial<PackageTaskDraft>) => onChange(tasks.map((t) => (t.key === key ? { ...t, ...patch } : t)))
  const sections = packageTaskSections(items, tasks, (t) => items.find((i) => i.id === t.itemId))
  const row = (t: PackageTaskDraft, no: string, common = false) => (
    <li key={t.key} className="flex items-start gap-2 px-4 py-3 text-sm">
      <span className="w-10 shrink-0 pt-2 text-slate-500 tabular-nums">{no}</span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <Input value={t.title} onChange={(e) => set(t.key, { title: e.target.value })} placeholder="Tên công việc *" aria-label={`Tên công việc ${no}`} className="font-medium" />
        <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_8.5rem_4.5rem]">
          <Cell hint="Kết quả bàn giao" className="max-sm:col-span-2"><Input value={t.deliverable ?? ''} onChange={(e) => set(t.key, { deliverable: e.target.value || null })} placeholder="Không có" aria-label={`Kết quả bàn giao ${no}`} /></Cell>
          <Cell hint={`Từ ${offsetLabel(t.start_offset_days).toLowerCase()}`}><Input type="number" value={t.start_offset_days} onChange={(e) => set(t.key, { start_offset_days: Number(e.target.value) })} aria-label={`Bắt đầu ${no} (ngày so với ngày tổ chức)`} /></Cell>
          <Cell hint={`Đến ${offsetLabel(t.due_offset_days).toLowerCase()}`} wrong={t.due_offset_days < t.start_offset_days}><Input type="number" value={t.due_offset_days} onChange={(e) => set(t.key, { due_offset_days: Number(e.target.value) })} aria-label={`Kết thúc ${no} (ngày so với ngày tổ chức)`} /></Cell>
          <Cell hint="Ưu tiên"><Select value={t.priority} onChange={(e) => set(t.key, { priority: e.target.value as PackageTaskDraft['priority'] })} options={PRIORITIES} aria-label={`Ưu tiên ${no}`} /></Cell>
          <Cell hint="Số giờ"><Input inputMode="numeric" value={t.estimated_hours ?? ''} onChange={(e) => set(t.key, { estimated_hours: Number(e.target.value.replace(/\D/g, '')) || null })} aria-label={`Giờ ước tính ${no}`} /></Cell>
          {common && <>
            <Cell hint="Giai đoạn" className="max-sm:col-span-2"><Input value={t.phase_name} onChange={(e) => set(t.key, { phase_name: e.target.value })} aria-label={`Giai đoạn ${no}`} /></Cell>
            <Cell hint="Nếu việc này thuộc một hạng mục báo giá" className="col-span-2 sm:col-span-4"><Select value="" onChange={(e) => set(t.key, { itemId: e.target.value })} placeholder="Chuyển vào hạng mục…" aria-label={`Chuyển ${no} vào hạng mục`} options={items.filter((i) => i.name.trim()).map((i) => ({ value: i.id, label: i.name }))} /></Cell>
          </>}
        </div>
      </div>
      <IconButton label={`Xóa công việc ${no}`} size="sm" className="mt-0.5 hover:text-red-600" onClick={() => onChange(tasks.filter((x) => x.key !== t.key))}><Trash2 className="size-4" /></IconButton>
    </li>
  )

  return (
    <Card>
      <CardHeader title="Công việc cần làm" description={`${tasks.length} công việc, chia theo hạng mục báo giá của gói`}
        action={<Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => onChange([...tasks, newTask('')])}>Thêm việc chung</Button>} />
      {sections.map((section) => (
        <section key={section.no} className="border-b border-slate-200">
          <p className="bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-900">{section.no}. {section.name}{!section.items.length && <span className="text-xs font-normal text-slate-500"> · việc chung, ngoài báo giá</span>}</p>
          {section.items.map(({ no, item, tasks: own }) => (
            <div key={item.id} className="border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-2 text-sm">
                <p className="min-w-0"><span className="mr-2 text-slate-500 tabular-nums">{no}</span><span className="font-semibold text-slate-800">{item.name || '(hạng mục chưa đặt tên)'}</span>{!own.length && <span className="text-xs text-slate-500"> · chưa có việc riêng</span>}</p>
                <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} aria-label={`Thêm việc cho ${item.name}`} onClick={() => onChange([...tasks, newTask(item.id)])}>Thêm việc</Button>
              </div>
              <ul className="divide-y divide-slate-100">{own.map((t, i) => row(t, `${no}.${i + 1}`))}</ul>
            </div>
          ))}
          {section.common.length > 0 && <ul className="divide-y divide-slate-100">{section.common.map((t, i) => row(t, `${section.no}.${i + 1}`, true))}</ul>}
        </section>
      ))}
      <p className="px-5 py-3 text-xs text-slate-500">Ngày tính so với ngày tổ chức: số âm là trước, 0 là trong ngày, số dương là sau sự kiện. Hạng mục chưa có việc riêng sẽ thành một công việc khi lập kế hoạch. Việc không ghi kết quả bàn giao mặc định không cần minh chứng.</p>
    </Card>
  )
}

const Cell = ({ hint, wrong, className, children }: { hint: string; wrong?: boolean; className?: string; children: ReactNode }) => (
  <div className={cn('min-w-0', className)}>{children}<p className={cn('mt-0.5 text-xs', wrong ? 'text-red-700' : 'text-slate-500')}>{hint}</p></div>
)
