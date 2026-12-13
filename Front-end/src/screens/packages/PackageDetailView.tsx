import { useState, type ReactNode } from 'react'
import { CalendarClock, Clock, ListChecks, Pencil, Receipt, Users, Wallet } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Tabs } from '../../components/ui/Tabs'
import { DETAIL_KIND, type ApiPackage } from '../../data/api/operations'
import { quotationGroups } from '../../data/selectors'
import { money, num } from '../../utils/format'
import { durationLabel } from './packageUtils'

type Tab = 'quote' | 'tasks'
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']
const PRIORITY: Record<string, { label: string; tone: 'red' | 'amber' | 'gray' }> = { high: { label: 'Cao', tone: 'red' }, medium: { label: 'Trung bình', tone: 'amber' }, low: { label: 'Thấp', tone: 'gray' } }
const RESOURCE: Record<string, string> = { personnel: 'Nhân sự', equipment: 'Thiết bị', vendor: 'Nhà cung cấp', venue: 'Địa điểm', other: 'Khác' }
const when = (d: number) => (d === 0 ? 'Ngày tổ chức' : d < 0 ? `${-d} ngày trước` : `${d} ngày sau`)

/** Xem gói: thông tin gói + báo giá chi tiết + công việc. Quản lý bấm "Chỉnh sửa" để mở form soạn. */
export function PackageDetailView({ pkg, onEdit }: { pkg: ApiPackage; onEdit?: () => void }) {
  const [tab, setTab] = useState<Tab>('quote')
  const items = pkg.items.map((i) => ({ ...i, category: i.category ?? undefined }))
  const groups = quotationGroups(items)
  const subtotal = groups.reduce((sum, g) => sum + g.total, 0)
  const showCost = items.some((i) => i.unit_cost !== undefined)
  const cost = items.reduce((sum, i) => sum + i.quantity * i.days * (i.unit_cost ?? 0), 0)
  const phases = [...new Set(pkg.tasks.map((t) => t.phase_name))]

  return (
    <>
      <PageHeader title={pkg.name} breadcrumbs={[{ label: 'Gói sự kiện', to: '/app/packages' }, { label: pkg.code }]}
        actions={onEdit && <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={onEdit}>Chỉnh sửa gói</Button>} />

      {/* Thông tin gói */}
      <Card className="mb-6 overflow-hidden">
        <div className="h-1.5 bg-brand-gradient" />
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="indigo" dot={false}>{pkg.event_type}</Badge>
            <Badge tone={pkg.is_active ? 'green' : 'gray'} dot={false}>{pkg.is_active ? 'Đang bán' : 'Ngừng bán'}</Badge>
            <span className="text-xs text-slate-500">Mã gói {pkg.code}</span>
          </div>
          {pkg.description && <p className="mt-3 max-w-3xl text-sm text-slate-600">{pkg.description}</p>}
          <div className="stat-grid mt-5 sm:grid-cols-2 lg:grid-cols-5">
            <Tile icon={<Users className="size-5" />} label="Số khách" value={`${pkg.guest_count} khách`} />
            <Tile icon={<Clock className="size-5" />} label="Thời lượng" value={durationLabel(pkg.duration_hours)} />
            <Tile icon={<Receipt className="size-5" />} label="Hạng mục báo giá" value={`${pkg.items.length} hạng mục`} />
            <Tile icon={<ListChecks className="size-5" />} label="Công việc soạn sẵn" value={`${pkg.tasks.length} công việc`} />
            <Tile icon={<Wallet className="size-5" />} label={`Giá trọn gói (VAT ${pkg.vat_rate}%)`} value={money(pkg.price_total)} strong />
          </div>
          {pkg.service_groups.length > 0 && (
            <div className="mt-5">
              <p className="mb-1.5 text-xs font-semibold text-slate-500 uppercase">Dịch vụ trong gói</p>
              <div className="flex flex-wrap gap-1.5">{pkg.service_groups.map((g) => <span key={g} className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 ring-1 ring-brand-200">{g}</span>)}</div>
            </div>
          )}
        </div>
      </Card>

      <Tabs value={tab} onChange={setTab} items={[
        { value: 'quote', label: 'Báo giá chi tiết', count: pkg.items.length },
        { value: 'tasks', label: 'Công việc cần làm', count: pkg.tasks.length },
      ]} />

      {tab === 'quote' && (
        <Card className="mt-4 overflow-hidden">
          <div className="scrollbar-thin overflow-x-auto">
            <table className="stack-table w-full min-w-[720px] text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="w-12 px-4 py-3 text-left">#</th><th className="py-3 text-left">Hạng mục</th><th className="py-3 text-left">ĐVT</th>
                  <th className="py-3 text-right">SL</th><th className="py-3 text-right">Ngày</th><th className="py-3 text-right">Đơn giá</th>
                  {showCost && <th className="py-3 text-right" title="Nội bộ – không gửi khách">Giá vốn</th>}
                  <th className="px-4 py-3 text-right">Thành tiền</th>
                </tr>
              </thead>
              {groups.map((g, gi) => (
                <tbody key={g.name} className="divide-y divide-slate-100">
                  <tr className="bg-brand-50/40">
                    <td className="px-4 py-2 text-xs font-bold text-brand-700">{ROMAN[gi] ?? gi + 1}</td>
                    <td colSpan={showCost ? 6 : 5} className="py-2 text-xs font-semibold tracking-wide text-slate-700 uppercase">{g.name}</td>
                    <td className="px-4 py-2 text-right text-xs font-semibold text-slate-800 tabular-nums">{num(g.total)}</td>
                  </tr>
                  {g.items.map((i, index) => (
                    <tr key={`${g.name}-${index}`} className="align-top">
                      <td className="self-start py-3 pr-2 pl-8 text-slate-500">{index + 1}</td>
                      <td className="stack-main py-3 pr-3 pl-5">
                        <p className="font-medium text-slate-900">{i.item_name}</p>
                        {i.description && <p className="mt-0.5 text-xs text-slate-500">{i.description}</p>}
                        {!!i.details?.length && <ul className="mt-1 space-y-0.5 text-xs text-slate-600">{i.details.map((d, k) => <li key={k}>+ <span className="text-slate-500">{DETAIL_KIND[d.kind]}:</span> {d.name}{d.quantity ? ` – ${d.quantity} ${d.unit ?? ''}` : ''}</li>)}</ul>}
                      </td>
                      <td className="stack-hide py-3 text-slate-600">{i.unit}</td>
                      <td data-label="Số lượng" className="py-3 text-right tabular-nums"><span>{num(i.quantity)}<span className="stack-only"> {i.unit}{i.days > 1 && ` × ${i.days} ngày`}</span></span></td>
                      <td className="stack-hide py-3 text-right tabular-nums">{num(i.days)}</td>
                      <td data-label="Đơn giá" className="py-3 text-right tabular-nums">{num(i.unit_price)}</td>
                      {showCost && <td data-label="Giá vốn" className="py-3 text-right text-slate-500 tabular-nums">{num(i.unit_cost ?? 0)}</td>}
                      <td data-label="Thành tiền" className="px-4 py-3 text-right font-medium tabular-nums">{num(i.quantity * i.days * i.unit_price)}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          <div className="flex flex-col gap-4 border-t border-slate-100 p-5 sm:flex-row sm:justify-between">
            {showCost ? (
              <p className="text-xs text-slate-500">Giá vốn nội bộ {money(cost)} · lãi gộp {money(subtotal - cost)}{subtotal > 0 ? ` (${(((subtotal - cost) / subtotal) * 100).toFixed(1)}%)` : ''} – khách hàng không thấy.</p>
            ) : <span />}
            <dl className="w-full max-w-xs space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">Tổng các nhóm</dt><dd className="tabular-nums">{money(subtotal)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">VAT {pkg.vat_rate}%</dt><dd className="tabular-nums">{money(pkg.price_total - subtotal)}</dd></div>
              <div className="flex items-end justify-between border-t border-slate-200 pt-2"><dt className="font-semibold">Giá trọn gói</dt><dd className="text-xl font-bold text-brand-700 tabular-nums">{money(pkg.price_total)}</dd></div>
            </dl>
          </div>
        </Card>
      )}

      {tab === 'tasks' && (
        <div className="mt-4 space-y-4">
          {phases.map((phase, pi) => {
            const tasks = pkg.tasks.filter((t) => t.phase_name === phase)
            return (
              <Card key={phase} className="overflow-hidden">
                <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3">
                  <span className="flex size-6 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">{pi + 1}</span>
                  <p className="font-semibold text-slate-900">{phase}</p>
                  <span className="text-xs text-slate-500">· {tasks.length} công việc</span>
                </div>
                <ul className="divide-y divide-slate-100">
                  {tasks.map((t, ti) => (
                    <li key={t.id ?? ti} className="grid gap-2 px-5 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_200px]">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium text-slate-900">{t.title}</p>
                          <Badge tone={PRIORITY[t.priority]?.tone ?? 'gray'} dot={false}>{PRIORITY[t.priority]?.label ?? t.priority}</Badge>
                        </div>
                        {t.deliverable && <p className="mt-1 text-xs text-slate-600">Bàn giao: {t.deliverable}</p>}
                        {t.planned_resources.length > 0 && <p className="mt-0.5 text-xs text-slate-500">Nguồn lực: {t.planned_resources.map((r) => `${RESOURCE[r.type] ?? r.type} – ${r.name} (${r.quantity} ${r.unit})`).join(' · ')}</p>}
                      </div>
                      <div className="flex items-start gap-1.5 text-xs text-slate-600 sm:justify-end">
                        <CalendarClock className="mt-0.5 size-3.5 shrink-0 text-slate-400" />
                        <span>{t.start_offset_days === t.due_offset_days ? when(t.start_offset_days) : `${when(t.start_offset_days)} → ${when(t.due_offset_days)}`}{t.estimated_hours ? ` · ~${t.estimated_hours} giờ` : ''}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            )
          })}
          {!phases.length && <Card className="p-6 text-center text-sm text-slate-500">Gói chưa có công việc soạn sẵn.</Card>}
          <p className="text-xs text-slate-500">Mốc thời gian tính theo ngày tổ chức; khi lập kế hoạch cho sự kiện, hệ thống quy đổi thành ngày cụ thể.</p>
        </div>
      )}
    </>
  )
}

function Tile({ icon, label, value, strong }: { icon: ReactNode; label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-center gap-3 rounded-xl p-3 ${strong ? 'bg-brand-50 ring-1 ring-brand-200' : 'bg-slate-50'}`}>
      <span className={strong ? 'text-brand-700' : 'text-slate-500'}>{icon}</span>
      <div className="min-w-0"><p className="text-xs text-slate-500">{label}</p><p className={`truncate font-semibold tabular-nums ${strong ? 'text-lg text-brand-700' : 'text-slate-900'}`}>{value}</p></div>
    </div>
  )
}
