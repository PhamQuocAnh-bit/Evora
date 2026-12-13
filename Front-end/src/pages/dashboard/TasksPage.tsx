import { useState } from 'react'
import { CalendarDays, Check, Search, SlidersHorizontal, X } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { formatDate, taskLabels } from '../../lib/format'
import { useWorkspace } from '../../lib/workspace'
import type { TaskStatus } from '../../lib/types'
import { StatusPill } from '../../ui/StatusPill'

const nextStatuses: Record<TaskStatus, TaskStatus[]> = {
  todo: ['assigned'], assigned: ['in_progress', 'issue', 'done'],
  in_progress: ['issue', 'done'], issue: ['in_progress', 'done'], done: [],
}

export function TasksPage() {
  const { tasks, events, session, mode, updateTask } = useWorkspace()
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState<string | null>(null)
  const [progress, setProgress] = useState(0)
  const [status, setStatus] = useState<TaskStatus>('todo')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const filter = params.get('filter') || 'all'
  const eventFilter = params.get('event') || 'all'
  const query = (params.get('q') || '').toLocaleLowerCase('vi')
  const visible = tasks.filter((item) => mode === 'api' || session?.role !== 'event_staff' || item.assignee === session.name)
    .filter((item) => filter === 'all' || item.status === filter)
    .filter((item) => eventFilter === 'all' || item.event_id === eventFilter)
    .filter((item) => !query || `${item.title} ${item.assignee} ${events.find((event) => event.id === item.event_id)?.name}`.toLocaleLowerCase('vi').includes(query))
  const selected = tasks.find((item) => item.id === editing)
  const canUpdate = session?.role === 'event_staff' && (mode === 'api' || selected?.assignee === session.name)
  const setParam = (key: string, value: string) => { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next) }
  const openEdit = (id: string) => { const item = tasks.find((task) => task.id === id); if (!item) return; setEditing(id); setStatus(item.status); setProgress(item.progress_percent); setError('') }
  const save = async () => {
    if (!selected || !canUpdate) return
    if (status === selected.status && progress === selected.progress_percent) { setEditing(null); return }
    if (status !== selected.status && !nextStatuses[selected.status].includes(status)) { setError('Chuyển trạng thái không hợp lệ.'); return }
    if (status !== 'done' && progress === 100) { setError('Tiến độ 100% chỉ dành cho công việc hoàn thành.'); return }
    setBusy(true); setError('')
    try { await updateTask(selected.id, status, status === 'done' ? 100 : progress); setEditing(null) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không cập nhật được công việc.') }
    finally { setBusy(false) }
  }

  return <div className="records-page animate-rise"><div className="dashboard-page-header"><div><p className="dashboard-eyebrow">PHÂN CÔNG & TIẾN ĐỘ</p><h1>Công việc</h1><p>Mỗi đầu việc có người phụ trách, thời hạn và trạng thái rõ ràng.</p></div></div>
    <div className="task-summary"><div><span>Cần thực hiện</span><strong>{visible.filter((item) => item.status !== 'done').length.toString().padStart(2, '0')}</strong></div><div><span>Đang tiến hành</span><strong>{visible.filter((item) => item.status === 'in_progress').length.toString().padStart(2, '0')}</strong></div><div><span>Hoàn thành</span><strong>{visible.filter((item) => item.status === 'done').length.toString().padStart(2, '0')}</strong></div></div>
    <div className="records-toolbar"><div className="segmented" role="group" aria-label="Lọc công việc">{[{ value: 'all', label: 'Tất cả' }, { value: 'in_progress', label: 'Đang làm' }, { value: 'assigned', label: 'Đã giao' }, { value: 'done', label: 'Hoàn thành' }].map((item) => <button key={item.value} className={filter === item.value ? 'active' : ''} onClick={() => setParam('filter', item.value === 'all' ? '' : item.value)}>{item.label}</button>)}</div><div className="toolbar-right"><label className="event-select"><SlidersHorizontal size={16} /><select aria-label="Lọc theo sự kiện" value={eventFilter} onChange={(event) => setParam('event', event.target.value === 'all' ? '' : event.target.value)}><option value="all">Mọi sự kiện</option>{events.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="record-search"><Search size={17} /><input value={params.get('q') || ''} onChange={(event) => setParam('q', event.target.value)} placeholder="Tìm công việc..." /></label></div></div>
    <div className="table-wrap"><table className="data-table task-table"><thead><tr><th>CÔNG VIỆC</th><th>SỰ KIỆN</th><th>NGƯỜI THỰC HIỆN</th><th>HẠN HOÀN THÀNH</th><th>TIẾN ĐỘ</th><th>TRẠNG THÁI</th><th><span className="sr-only">Cập nhật</span></th></tr></thead><tbody>{visible.map((item) => <tr key={item.id}><td><span className={`priority-marker ${item.priority}`} /><strong>{item.title}</strong><small>{item.phase}</small></td><td>{events.find((event) => event.id === item.event_id)?.name || item.event_id}</td><td><span className="assignee"><span>{item.assignee.slice(-1)}</span>{item.assignee}</span></td><td><span className="date-cell"><CalendarDays size={15} />{formatDate(item.due_date)}</span></td><td><div className="table-progress"><span style={{ width: `${item.progress_percent}%` }} /></div><small>{item.progress_percent}%</small></td><td><StatusPill label={taskLabels[item.status]} status={item.status} /></td><td><button className="icon-button row-arrow" title="Cập nhật tiến độ" aria-label={`Cập nhật ${item.title}`} onClick={() => openEdit(item.id)}><SlidersHorizontal size={17} /></button></td></tr>)}</tbody></table>{visible.length === 0 && <div className="table-empty">Chưa có công việc phù hợp.</div>}</div>
    {selected && <><button className="drawer-scrim" aria-label="Đóng cập nhật" onClick={() => setEditing(null)} /><aside className="detail-drawer" aria-label="Cập nhật công việc"><div className="drawer-head"><div><span className="record-code">{selected.id}</span><h2>{selected.title}</h2></div><button className="icon-button" aria-label="Đóng" onClick={() => setEditing(null)}><X size={20} /></button></div><div className="drawer-section"><h3>Phân công</h3><div className="detail-row"><span className="detail-label">Sự kiện</span><span>{events.find((event) => event.id === selected.event_id)?.name || selected.event_id}</span></div><div className="detail-row"><span className="detail-label">Nhân sự</span><span>{selected.assignee}</span></div><div className="detail-row"><span className="detail-label">Thời hạn</span><span>{formatDate(selected.due_date)}</span></div></div><div className="drawer-section"><h3>{canUpdate ? 'Cập nhật tiến độ' : 'Tiến độ hiện tại'}</h3><label className="drawer-field">Trạng thái<select value={status} disabled={!canUpdate || selected.status === 'done'} onChange={(event) => { const value = event.target.value as TaskStatus; setStatus(value); if (value === 'done') setProgress(100) }}>{[selected.status, ...nextStatuses[selected.status]].map((value) => <option value={value} key={value}>{taskLabels[value]}</option>)}</select></label><label className="drawer-field progress-field"><span>Hoàn thành <strong>{progress}%</strong></span><input type="range" min="0" max="100" step="5" value={progress} disabled={!canUpdate || status === 'done' || selected.status === 'done'} onChange={(event) => setProgress(Number(event.target.value))} /></label><div className="progress-track"><span style={{ width: `${progress}%` }} /></div></div>{error && <p className="form-error" role="alert">{error}</p>}{canUpdate && selected.status !== 'done' && <div className="drawer-actions"><button className="button button-teal" disabled={busy} onClick={() => void save()}><Check size={17} /> {busy ? 'Đang lưu...' : 'Lưu tiến độ'}</button></div>}</aside></>}
  </div>
}
