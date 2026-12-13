import type { ReactNode } from 'react'

export interface TaskProp { label: string; value: ReactNode }

/** Bố cục chi tiết công việc kiểu Jira / ClickUp: trái = nội dung & thao tác, phải = thuộc tính (dính khi cuộn) */
export function TaskLayout({ main, aside }: { main: ReactNode; aside: ReactNode }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="min-w-0 space-y-5">{main}</div>
      <aside className="space-y-4 max-lg:order-first lg:sticky lg:top-0 lg:self-start">{aside}</aside>
    </div>
  )
}

/** Danh sách thuộc tính gọn: nhãn trái – giá trị phải; bỏ dòng không có giá trị */
export function TaskProps({ title, items }: { title?: string; items: TaskProp[] }) {
  const rows = items.filter((i) => i.value !== null && i.value !== undefined && i.value !== false && i.value !== '')
  if (!rows.length) return null
  return (
    <section className="rounded-lg border border-slate-200">
      {title && <p className="border-b border-slate-100 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>}
      <dl className="divide-y divide-slate-100 text-sm">
        {rows.map((i) => (
          <div key={i.label} className="flex items-start justify-between gap-3 px-3 py-2">
            <dt className="shrink-0 text-xs leading-5 text-slate-500">{i.label}</dt>
            <dd className="min-w-0 text-right font-medium text-slate-800">{i.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
