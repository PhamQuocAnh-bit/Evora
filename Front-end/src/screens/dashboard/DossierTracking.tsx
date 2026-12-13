import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { StatusBadge } from '../../components/ui/Badge'
import { Card, CardHeader } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { Segmented } from '../../components/ui/Form'
import { EVENT_STATUS, REQUEST_STATUS } from '../../constants/status'
import { userName } from '../../data/selectors'
import type { AppData, EventRecord, EventRequest } from '../../types/models'
import { date } from '../../utils/format'

interface Row {
  id: string
  kind: 'request' | 'event'
  code: string
  title: string
  customer: string
  status: ReactNode
  receivedBy?: string
  closedBy?: string
  reason?: string
  cancelled: boolean
  at: string
  link: string
}

/**
 * Dashboard: theo dõi Hồ sơ sự kiện và sự kiện – ai tiếp nhận, ai hủy / từ chối, lý do.
 * Dữ liệu từ Event Service (người tiếp nhận = received_by, người hủy = closed_by, lý do = status_reason).
 */
export function DossierTracking({ data, requests, events }: { data: AppData; requests: EventRequest[]; events: EventRecord[] }) {
  const navigate = useNavigate()
  const [filter, setFilter] = useState<'all' | 'cancelled'>('all')

  const rows = useMemo<Row[]>(() => {
    const byRequest = new Map(requests.map((r) => [r.id, r]))
    const requestRows: Row[] = requests.map((r) => ({
      id: r.id, kind: 'request', code: r.code, title: r.event_type, customer: r.requester_name,
      status: <StatusBadge map={REQUEST_STATUS} value={r.status} />,
      receivedBy: r.received_by ? userName(data, r.received_by) : undefined,
      closedBy: r.closed_by ? userName(data, r.closed_by) : undefined,
      reason: r.status === 'CANCELLED' || r.status === 'REJECTED' ? r.status_reason : undefined,
      cancelled: r.status === 'CANCELLED' || r.status === 'REJECTED',
      at: r.updated_at, link: `/app/requests/${r.id}`,
    }))
    const eventRows: Row[] = events.map((e) => {
      const origin = byRequest.get(e.event_request_id)
      return {
        id: e.id, kind: 'event', code: e.event_code, title: e.name, customer: origin?.requester_name ?? '—',
        status: <StatusBadge map={EVENT_STATUS} value={e.status} />,
        receivedBy: origin?.received_by ? userName(data, origin.received_by) : undefined,
        closedBy: e.closed_by && (e.status === 'CANCELLED' || e.status === 'PAUSED') ? userName(data, e.closed_by) : undefined,
        reason: e.status === 'CANCELLED' || e.status === 'PAUSED' ? e.status_reason : undefined,
        cancelled: e.status === 'CANCELLED',
        at: e.start_time, link: `/app/events/${e.id}`,
      }
    })
    return [...eventRows, ...requestRows]
      .filter((row) => filter === 'all' || row.cancelled)
      .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
  }, [data, requests, events, filter])

  const cancelledCount = requests.filter((r) => r.status === 'CANCELLED' || r.status === 'REJECTED').length + events.filter((e) => e.status === 'CANCELLED').length

  return (
    <Card>
      <CardHeader
        title="Theo dõi hồ sơ & sự kiện"
        description="Người tiếp nhận, người hủy / từ chối và lý do"
        action={<Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: 'Tất cả' }, { value: 'cancelled', label: 'Đã hủy / từ chối', count: cancelledCount }]} />}
      />
      <DataTable
        rows={rows}
        rowKey={(r) => `${r.kind}-${r.id}`}
        onRowClick={(r) => navigate(r.link)}
        pageSize={8}
        empty={{ title: filter === 'cancelled' ? 'Chưa có hồ sơ / sự kiện bị hủy' : 'Chưa có dữ liệu' }}
        columns={[
          { key: 'title', header: 'Hồ sơ / sự kiện', cell: (r) => <div className="min-w-0 sm:min-w-48"><p className="line-clamp-2 font-medium text-slate-900">{r.title}</p><p className="mt-0.5 text-xs text-slate-500">{r.kind === 'event' ? 'Sự kiện' : 'Hồ sơ'} {r.code} · {r.customer}</p></div> },
          { key: 'status', header: 'Trạng thái', cell: (r) => r.status },
          { key: 'received', header: 'Người tiếp nhận', cell: (r) => <span className="text-xs text-slate-600">{r.receivedBy ?? <i className="text-slate-500">Chưa tiếp nhận</i>}</span>, hideOnMobile: true },
          { key: 'reason', header: 'Hủy / từ chối', cell: (r) => (r.reason || r.closedBy) && <div className="max-w-56 text-xs">{r.closedBy && <p className="text-slate-600">{r.closedBy}</p>}{r.reason && <p className="line-clamp-2 text-red-700" title={r.reason}>{r.reason}</p>}</div> },
          { key: 'at', header: 'Ngày', cell: (r) => <span className="text-xs text-slate-500">{date(r.at)}</span>, hideOnMobile: true },
        ]}
      />
    </Card>
  )
}
