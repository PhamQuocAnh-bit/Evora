// Góp ý GVHD 17/12/2026: khách xem được gói có sẵn và bảng giá chi tiết trước khi gửi yêu cầu.
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeft, ArrowRight, Clock, Users } from 'lucide-react'
import { ButtonLink } from '../../components/ui/Button'
import { SearchInput, Select } from '../../components/ui/Form'
import { DETAIL_KIND, packageApi, type ApiPackage } from '../../data/api/operations'
import { quotationGroups } from '../../data/selectors'
import { PdfButton } from '../../pdf/PdfButton'
import { packageItems, packagePdf } from '../../pdf/quotationPdf'
import { money, normalize, num } from '../../utils/format'
import { durationLabel } from '../packages/packageUtils'
import { staffingTotal, visibleDetails } from '../quotations/staffing'

const requestLink = (pkg: ApiPackage) => `/khach-hang/yeu-cau/moi?goi=${pkg.id}`

export function PortalPackagesPage() {
  const [packages, setPackages] = useState<ApiPackage[] | null>(null)
  const [error, setError] = useState('')
  const [type, setType] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => { packageApi.list().then(setPackages).catch((e: Error) => setError(e.message)) }, [])
  const types = useMemo(() => [...new Set((packages ?? []).map((p) => p.event_type))], [packages])
  const shown = (packages ?? []).filter((p) => (!type || p.event_type === type) && normalize(`${p.name} ${p.description ?? ''}`).includes(normalize(query)))
  return (
    <div>
      <div className="mb-6">
        <h1 className="font-display text-3xl font-semibold tracking-[-0.01em] text-slate-900 sm:text-4xl">Gói sự kiện có sẵn</h1>
        <p className="mt-2 max-w-2xl text-slate-600">Giá trọn gói đã gồm VAT. Mở từng gói để xem chi tiết hạng mục và đơn giá; quy mô khác vẫn điều chỉnh được khi lập báo giá.</p>
      </div>
      <div className="mb-5 flex flex-col gap-2 sm:flex-row">
        <div className="sm:w-60"><Select value={type} onChange={(e) => setType(e.target.value)} placeholder="Mọi loại sự kiện" aria-label="Loại sự kiện" options={types.map((t) => ({ value: t, label: t }))} /></div>
        <SearchInput value={query} onChange={setQuery} placeholder="Tìm gói…" className="sm:w-72" />
      </div>
      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">Không tải được danh sách gói: {error}</p>}
      {!packages && !error && <p className="py-16 text-center text-sm text-slate-500">Đang tải…</p>}
      {packages && !shown.length && <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-sm text-slate-600">Không có gói phù hợp. <Link to="/khach-hang/yeu-cau/moi" className="font-semibold text-brand-700 hover:underline">Gửi yêu cầu riêng</Link> để được tư vấn.</p>}
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
        {shown.map((p) => (
          <li key={p.id}>
            <Link to={`/khach-hang/goi/${p.id}`} className="group flex flex-col gap-4 p-5 transition hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between sm:p-6">
              <div className="min-w-0">
                <p className="text-xs font-medium text-brand-700">{p.event_type}</p>
                <h2 className="mt-0.5 text-lg font-semibold text-slate-900 group-hover:text-brand-700">{p.name}</h2>
                {p.description && <p className="mt-1 line-clamp-2 max-w-2xl text-sm text-slate-600">{p.description}</p>}
                <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600"><span className="inline-flex items-center gap-1.5"><Users className="size-4 text-slate-400" />{p.guest_count} khách</span><span className="inline-flex items-center gap-1.5"><Clock className="size-4 text-slate-400" />{durationLabel(p.duration_hours)}</span><span>{p.items.length} hạng mục</span></p>
              </div>
              <div className="shrink-0 sm:text-right"><p className="text-2xl font-bold text-slate-900 tabular-nums">{money(p.price_total)}</p><span className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-brand-700">Xem bảng giá <ArrowRight className="size-4" /></span></div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function PortalPackagePage() {
  const { id } = useParams()
  const [pkg, setPkg] = useState<ApiPackage | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { if (id) packageApi.get(id).then(setPkg).catch((e: Error) => setError(e.message)) }, [id])
  const back = <Link to="/khach-hang/goi" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4" /> Gói sự kiện</Link>
  if (error) return <div className="space-y-4">{back}<p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">Không mở được gói này: {error}</p></div>
  if (!pkg) return <p className="py-16 text-center text-sm text-slate-500">Đang tải…</p>
  const items = packageItems(pkg)
  const groups = quotationGroups(items)
  const subtotal = groups.reduce((sum, g) => sum + g.total, 0)
  const staff = staffingTotal(items)
  return (
    <div className="space-y-6">
      {back}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-brand-700">{pkg.event_type}</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-[-0.01em] text-slate-900">{pkg.name}</h1>
          {pkg.description && <p className="mt-2 text-slate-600">{pkg.description}</p>}
          <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-700"><span className="inline-flex items-center gap-1.5"><Users className="size-4 text-slate-400" />{pkg.guest_count} khách</span><span className="inline-flex items-center gap-1.5"><Clock className="size-4 text-slate-400" />{durationLabel(pkg.duration_hours)}</span></p>
        </div>
        <div className="flex flex-wrap gap-2"><PdfButton make={() => packagePdf(pkg)}>Tải bảng giá PDF</PdfButton><ButtonLink to={requestLink(pkg)}>Yêu cầu theo gói này</ButtonLink></div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
        <div className="scrollbar-thin overflow-x-auto">
          <table className="stack-table w-full min-w-[640px] text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500"><tr>
              <th className="px-5 py-3 text-left">Hạng mục</th><th className="px-3 py-3 text-right">Số lượng</th><th className="px-3 py-3 text-right">Đơn giá</th><th className="px-5 py-3 text-right">Thành tiền</th>
            </tr></thead>
            {groups.map((g) => (
              <tbody key={g.name} className="divide-y divide-slate-100 border-t border-slate-200">
                <tr className="bg-brand-50/40"><td colSpan={3} className="px-5 py-2 text-sm font-semibold text-slate-800">{g.name}</td><td className="px-5 py-2 text-right font-semibold text-slate-800 tabular-nums">{money(g.total)}</td></tr>
                {g.items.map((i) => (
                  <tr key={i.id} className="align-top">
                    <td className="stack-main px-5 py-3"><p className="font-medium text-slate-900">{i.name}</p>{i.description && <p className="mt-0.5 text-xs text-slate-500">{i.description}</p>}
                      {visibleDetails(i).length > 0 && <ul className="mt-1 space-y-0.5 text-xs text-slate-600">{visibleDetails(i).map((d, k) => <li key={k}>{DETAIL_KIND[d.kind]}: {d.name}{d.quantity ? ` – ${d.quantity} ${d.unit ?? ''}` : ''}</li>)}</ul>}</td>
                    <td data-label="Số lượng" className="px-3 py-3 text-right tabular-nums">{num(i.quantity)} {i.unit}{(i.days ?? 1) > 1 && ` × ${i.days} ngày`}</td>
                    <td data-label="Đơn giá" className="px-3 py-3 text-right tabular-nums">{money(i.unit_price)}</td>
                    <td data-label="Thành tiền" className="px-5 py-3 text-right font-medium tabular-nums">{money(i.quantity * (i.days ?? 1) * i.unit_price)}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
        <dl className="ml-auto w-full max-w-sm space-y-2 p-5 text-sm">
          <div className="flex justify-between"><dt className="text-slate-600">Tổng các hạng mục</dt><dd className="tabular-nums">{money(subtotal)}</dd></div>
          {staff > 0 && <div className="flex justify-between text-xs"><dt className="pl-3 text-slate-500">Trong đó chi phí nhân sự</dt><dd className="text-slate-600 tabular-nums">{money(staff)}</dd></div>}
          <div className="flex justify-between"><dt className="text-slate-600">VAT {pkg.vat_rate}%</dt><dd className="tabular-nums">{money(pkg.price_total - subtotal)}</dd></div>
          <div className="flex items-end justify-between border-t border-slate-200 pt-3"><dt className="font-semibold text-slate-900">Giá trọn gói</dt><dd className="text-xl font-bold text-brand-700 tabular-nums">{money(pkg.price_total)}</dd></div>
        </dl>
      </section>
    </div>
  )
}
