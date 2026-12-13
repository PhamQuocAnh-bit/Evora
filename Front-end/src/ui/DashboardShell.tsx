import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Activity, ArrowLeft, Bell, CalendarDays, ChevronDown, CircleHelp, ClipboardList, FileText, LayoutDashboard, LogOut, Menu, Plus, Search, Settings2, X } from 'lucide-react'
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { useWorkspace } from '../lib/workspace'
import { initials, roleLabels } from '../lib/format'
import type { Role } from '../lib/types'
import { Brand } from './Brand'

const navigation = [
  { path: '/app', label: 'Tổng quan', icon: LayoutDashboard, roles: ['admin', 'sales', 'cskh', 'event_manager', 'event_staff', 'customer'] },
  { path: '/app/requests', label: 'Yêu cầu', icon: ClipboardList, roles: ['admin', 'sales', 'cskh', 'event_manager', 'customer'] },
  { path: '/app/events', label: 'Sự kiện', icon: CalendarDays, roles: ['admin', 'event_manager', 'event_staff', 'customer'] },
  { path: '/app/tasks', label: 'Công việc', icon: Activity, roles: ['admin', 'event_manager', 'event_staff'] },
  { path: '/app/quotations', label: 'Báo giá', icon: FileText, roles: ['admin', 'event_manager', 'customer'] },
]

export function DashboardShell() {
  const { session, mode, setRole, signOut, requests, tasks, error, loading, refresh } = useWorkspace()
  const navigate = useNavigate()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [query, setQuery] = useState('')
  useEffect(() => { setMenuOpen(false); setNotificationsOpen(false) }, [location.pathname])
  if (!session) return <Navigate to="/dang-nhap" replace />
  const active = navigation.find((item) => item.path === location.pathname)
  if (active && !active.roles.includes(session.role)) return <Navigate to="/app" replace />
  const pending = session.role === 'event_staff' ? 0 : requests.filter((item) => item.status === 'new' && (session.role !== 'customer' || item.requester_email.toLowerCase() === session.email.toLowerCase())).length
  const due = ['customer', 'sales', 'cskh'].includes(session.role) ? 0 : tasks.filter((item) => item.status !== 'done' && item.due_date && new Date(item.due_date).getTime() < Date.now() + 3 * 86400000 && (session.role !== 'event_staff' || mode === 'api' || item.assignee === session.name)).length
  const search = (event: FormEvent) => { event.preventDefault(); navigate(`/app/requests?q=${encodeURIComponent(query)}`) }

  return <div className="dashboard-app">
    {menuOpen && <button className="dashboard-scrim" aria-label="Đóng menu" onClick={() => setMenuOpen(false)} />}
    <aside className={`dashboard-sidebar ${menuOpen ? 'is-open' : ''}`}>
      <div className="sidebar-brand"><Brand /><button className="icon-button sidebar-close" aria-label="Đóng menu" onClick={() => setMenuOpen(false)}><X size={20} /></button></div>
      <div className="sidebar-workspace"><span className="workspace-avatar">EF</span><div><strong>EventFlow Studio</strong><small>Không gian vận hành</small></div><ChevronDown size={16} /></div>
      <div className="nav-caption">KHÔNG GIAN LÀM VIỆC</div>
      <nav className="sidebar-nav" aria-label="Dashboard">{navigation.filter((item) => item.roles.includes(session.role)).map(({ path, label, icon: Icon }) => <NavLink end={path === '/app'} className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`} to={path} key={path}><Icon size={19} strokeWidth={1.9} /><span>{label}</span>{path === '/app/requests' && pending > 0 && <b>{pending}</b>}</NavLink>)}</nav>
      <div className="sidebar-bottom"><div className="nav-caption">KHÁC</div><Link to="/" className="sidebar-link"><ArrowLeft size={19} /> <span>Về website</span></Link><Link to="/yeu-cau" className="sidebar-link"><CircleHelp size={19} /> <span>Gửi yêu cầu</span></Link><div className="sidebar-note"><span className="sidebar-note-icon"><Settings2 size={17} /></span><strong>{mode === 'demo' ? 'Bản xem trước' : 'Kết nối dịch vụ'}</strong><p>{mode === 'demo' ? 'Dữ liệu mẫu được lưu trên trình duyệt.' : 'Dữ liệu lấy từ các service đang chạy.'}</p></div></div>
    </aside>
    <div className="dashboard-main">
      <header className="dashboard-topbar"><div className="topbar-left"><button className="icon-button dashboard-menu" aria-label="Mở menu" onClick={() => setMenuOpen(true)}><Menu size={21} /></button><span className="topbar-breadcrumb">Không gian làm việc <span>/</span> <strong>{active?.label || 'Dashboard'}</strong></span></div>
        <div className="topbar-actions"><form className="topbar-search" onSubmit={search}><Search size={17} /><input aria-label="Tìm kiếm yêu cầu" placeholder="Tìm yêu cầu, khách hàng..." value={query} onChange={(e) => setQuery(e.target.value)} /></form><div className="notification-wrap"><button className="icon-button notification-button" aria-label="Thông báo" aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen(!notificationsOpen)}><Bell size={20} />{pending + due > 0 && <span />}</button>{notificationsOpen && <div className="notification-popover"><div className="popover-title"><strong>Cần chú ý</strong><button className="icon-button" aria-label="Đóng" onClick={() => setNotificationsOpen(false)}><X size={17} /></button></div><Link to="/app/requests"><ClipboardList size={18} /><span><strong>{pending} yêu cầu mới</strong><small>Đang chờ tiếp nhận</small></span></Link><Link to="/app/tasks"><Activity size={18} /><span><strong>{due} công việc gần hạn</strong><small>Cần theo dõi tiến độ</small></span></Link></div>}</div><div className="topbar-divider" /><div className="account-menu"><span className="account-avatar">{initials(session.name)}</span><div className="account-copy"><strong>{session.name}</strong>{mode === 'demo' ? <select aria-label="Chọn vai trò xem trước" value={session.role} onChange={(e) => setRole(e.target.value as Role)}>{(Object.keys(roleLabels) as Role[]).map((role) => <option key={role} value={role}>{roleLabels[role]}</option>)}</select> : <small>{roleLabels[session.role]}</small>}</div><button className="icon-button logout-button" title="Đăng xuất" aria-label="Đăng xuất" onClick={() => { signOut(); navigate('/dang-nhap') }}><LogOut size={18} /></button></div></div>
      </header>
      {error && <div className="dashboard-error" role="alert"><span>{error}</span><button type="button" onClick={() => void refresh()}>Thử lại</button></div>}
      {loading && <div className="loading-line" role="status" aria-label="Đang tải dữ liệu" />}
      <div className="dashboard-content"><Outlet /></div>
      <Link className="mobile-create" to="/yeu-cau" aria-label="Gửi yêu cầu mới" title="Gửi yêu cầu mới"><Plus size={24} /></Link>
    </div>
  </div>
}
