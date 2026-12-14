import { quotationGroups } from '../../data/selectors'

export const PACKAGE_PRIORITY = { high: { label: 'Cao', tone: 'red' }, medium: { label: 'Trung bình', tone: 'amber' }, low: { label: 'Thấp', tone: 'gray' } } as const
/** Giai đoạn mặc định của việc không thuộc hạng mục báo giá nào */
export const COMMON_PHASE = 'Điều phối chung'
/** Ngày lệch so với ngày tổ chức → chữ */
export const offsetLabel = (days: number) => (days === 0 ? 'Ngày tổ chức' : days < 0 ? `${-days} ngày trước` : `${days} ngày sau`)

interface Section<I, T> { no: string; name: string; items: { no: string; item: I; tasks: T[] }[]; common: T[] }

/** Công việc của gói theo đúng thứ tự báo giá: mục 1 → hạng mục 1.1 → việc 1.1.1; việc ngoài báo giá thành mục riêng ở cuối */
export function packageTaskSections<I extends { category?: string; quantity: number; days?: number; unit_price: number }, T extends { phase_name: string }>(items: I[], tasks: T[], itemOf: (task: T) => I | undefined): Section<I, T>[] {
  const sections: Section<I, T>[] = quotationGroups(items).map((group, i) => ({
    no: String(i + 1), name: group.name, common: [],
    items: group.items.map((item, j) => ({ no: `${i + 1}.${j + 1}`, item, tasks: tasks.filter((t) => itemOf(t) === item) })),
  }))
  for (const task of tasks.filter((t) => !itemOf(t))) {
    const name = task.phase_name.trim() || COMMON_PHASE
    let section = sections.find((s) => !s.items.length && s.name === name)
    if (!section) sections.push((section = { no: String(sections.length + 1), name, items: [], common: [] }))
    section.common.push(task)
  }
  return sections
}
