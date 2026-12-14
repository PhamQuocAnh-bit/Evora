import { Badge } from '../../components/ui/Badge'
import { Card } from '../../components/ui/Card'
import type { ApiPackage, ApiPackageTask } from '../../data/api/operations'
import { cn, num } from '../../utils/format'
import { offsetLabel, PACKAGE_PRIORITY, packageTaskSections } from './packageTasks'

/** Co theo bề rộng khung chứa: trong cửa sổ hẹp bớt cột nguồn lực và giờ; trên điện thoại mỗi việc là một khối */
const COLS = '@2xl:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_6.5rem] @4xl:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_6.5rem_12rem_4rem]'

/** Công việc của gói đánh số theo báo giá: 1. Địa điểm → 1.1 Phòng hội nghị → 1.1.1 Khảo sát phòng */
export function PackageTaskTable({ pkg }: { pkg: Pick<ApiPackage, 'items' | 'tasks'> }) {
  const items = pkg.items.map((i) => ({ ...i, category: i.category ?? undefined }))
  const sections = packageTaskSections(items, pkg.tasks, (t) => items.find((i) => i.line_no === t.item_line_no))
  return (
    <Card className="@container overflow-hidden">
      <div className={cn('hidden gap-3 border-b border-slate-200 bg-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-600 @2xl:grid', COLS)}>
        <span>Hạng mục / công việc</span><span>Bắt đầu</span><span>Kết thúc</span><span>Ưu tiên</span><span className="hidden @4xl:block">Nguồn lực</span><span className="hidden text-right @4xl:block">Giờ</span>
      </div>
      {sections.map((section) => (
        <section key={section.no} className="border-b border-slate-200 last:border-b-0">
          <p className="bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-900">
            {section.no}. {section.name}
            {!section.items.length && <span className="text-xs font-normal text-slate-500"> · việc chung, ngoài báo giá</span>}
          </p>
          {section.items.map(({ no, item, tasks }) => (
            <div key={no} className="border-t border-slate-100">
              <p className="flex gap-2 px-4 pt-3 pb-1 text-sm">
                <span className="w-8 shrink-0 text-slate-500 tabular-nums">{no}</span>
                <span className="min-w-0"><span className="font-semibold text-slate-800">{item.item_name}</span><span className="text-xs text-slate-500"> · {num(item.quantity)} {item.unit ?? 'gói'}{item.days > 1 && ` × ${item.days} ngày`}{item.description && ` · ${item.description}`}</span></span>
              </p>
              {tasks.length > 0 ? <TaskList no={no} tasks={tasks} /> : <p className="px-4 pb-3 pl-14 text-xs text-slate-500">Chưa soạn việc riêng – khi lập kế hoạch sẽ có một công việc mang tên hạng mục.</p>}
            </div>
          ))}
          {section.common.length > 0 && <TaskList no={section.no} tasks={section.common} />}
        </section>
      ))}
      {!sections.length && <p className="p-6 text-center text-sm text-slate-500">Gói chưa có hạng mục và công việc.</p>}
    </Card>
  )
}

function TaskList({ no, tasks }: { no: string; tasks: ApiPackageTask[] }) {
  return (
    <ul className="pb-1.5">
      {tasks.map((t, i) => (
        <li key={t.id ?? i} className={cn('grid grid-cols-2 items-start gap-x-3 gap-y-1 px-4 py-2 text-sm', COLS)}>
          <div className="col-span-2 flex min-w-0 gap-2 @2xl:col-span-1 @2xl:pl-10">
            <span className="w-10 shrink-0 text-slate-500 tabular-nums">{no}.{i + 1}</span>
            <div className="min-w-0"><p className="text-slate-900">{t.title}</p>{t.deliverable && <p className="text-xs text-slate-500">Bàn giao: {t.deliverable}</p>}</div>
          </div>
          <span className="text-slate-700 @max-2xl:pl-12"><span className="block text-xs text-slate-500 @2xl:hidden">Bắt đầu</span>{offsetLabel(t.start_offset_days)}</span>
          <span className="text-slate-700"><span className="block text-xs text-slate-500 @2xl:hidden">Kết thúc</span>{offsetLabel(t.due_offset_days)}</span>
          <span className="@max-2xl:pl-12"><Badge tone={PACKAGE_PRIORITY[t.priority].tone} dot={false}>{PACKAGE_PRIORITY[t.priority].label}</Badge></span>
          <span className="text-xs text-slate-600 @2xl:hidden @4xl:block @4xl:pt-0.5">{t.planned_resources.map((r) => `${r.name} (${r.quantity} ${r.unit})`).join(', ') || '—'}</span>
          <span className="hidden text-right text-slate-600 tabular-nums @4xl:block">{t.estimated_hours ?? '—'}</span>
        </li>
      ))}
    </ul>
  )
}
