import { Check, Minus, ShieldCheck } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Card, CardHeader } from '../../components/ui/Card'
import { PERMISSIONS, ROLE_ORDER, ROLES } from '../../constants/roles'
import { useStore } from '../../data/store'
import { PermissionMatrix } from './PermissionMatrix'

/** FR-06 / NFR-02: vai trò và ma trận phân quyền chức năng */
export function RolesPage() {
  const { data, apiMode } = useStore()
  // Chế độ API: chức danh và quyền thật từ Identity Service, chỉnh sửa trực tiếp
  if (apiMode) return <PermissionMatrix />
  return (
    <>
      <PageHeader title="Vai trò & phân quyền" description="Mỗi người dùng chỉ truy cập chức năng và dữ liệu phù hợp với vai trò được cấp." breadcrumbs={[{ label: 'Quản trị' }, { label: 'Vai trò & phân quyền' }]} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {ROLE_ORDER.map((code) => (
          <Card key={code} className="p-5">
            <div className="flex items-start justify-between gap-3">
              <span className="flex size-10 items-center justify-center rounded-lg bg-brand-50 text-brand-600"><ShieldCheck className="size-5" /></span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">{data.users.filter((u) => u.role === code).length} người dùng</span>
            </div>
            <p className="mt-4 font-semibold text-slate-900">{ROLES[code].label}</p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500">{code}</p>
            <p className="mt-2 text-sm text-slate-600">{ROLES[code].description}</p>
          </Card>
        ))}
      </div>

      <Card className="mt-6">
        <CardHeader title="Ma trận phân quyền" description="Quyền được kiểm soát ở cả giao diện và API (backend)" />
        <div className="scrollbar-thin overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="sticky left-0 bg-slate-50 px-5 py-3 text-left text-xs font-semibold tracking-wide text-slate-500 uppercase">Chức năng</th>
                {ROLE_ORDER.map((code) => <th key={code} className="px-3 py-3 text-center text-xs font-semibold text-slate-600">{ROLES[code].short}</th>)}
              </tr>
            </thead>
            {PERMISSIONS.map((group) => (
              <tbody key={group.group} className="divide-y divide-slate-100">
                <tr><td colSpan={ROLE_ORDER.length + 1} className="bg-slate-50/50 px-5 py-2 text-xs font-semibold text-brand-700">{group.group}</td></tr>
                {group.items.map((item) => (
                  <tr key={item.key} className="hover:bg-slate-50/60">
                    <td className="sticky left-0 bg-white px-5 py-3 text-slate-700">{item.label}</td>
                    {ROLE_ORDER.map((code) => (
                      <td key={code} className="px-3 py-3 text-center">
                        {item.roles.includes(code)
                          ? <span className="inline-flex size-6 items-center justify-center rounded-full bg-emerald-100 text-emerald-600"><Check className="size-3.5" /></span>
                          : <Minus className="mx-auto size-4 text-slate-300" />}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </Card>
    </>
  )
}
