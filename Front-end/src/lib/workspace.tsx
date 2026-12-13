import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { dataMode, loadWorkspace, login, respondToQuotation, setRequestStatus, setTaskProgress, submitRequest } from './api'
import { demoEvents, demoQuotations, demoRequests, demoTasks } from './demo'
import type { EventRecord, EventRequest, NewRequest, QuotationRecord, RequestStatus, Role, Session, TaskRecord, TaskStatus } from './types'

const demoKey = 'eventflow-demo-v2'
const sessionKey = 'eventflow-session-v1'

interface WorkspaceData {
  requests: EventRequest[]
  events: EventRecord[]
  tasks: TaskRecord[]
  quotations: QuotationRecord[]
}

interface WorkspaceContextValue extends WorkspaceData {
  mode: 'demo' | 'api'
  session: Session | null
  loading: boolean
  error: string | null
  setRole: (role: Role) => void
  signIn: (email: string, password: string, role?: Role) => Promise<void>
  signOut: () => void
  refresh: () => Promise<void>
  createRequest: (input: NewRequest) => Promise<EventRequest>
  advanceRequest: (id: string, status: RequestStatus) => Promise<void>
  updateTask: (id: string, status: TaskStatus, progress: number) => Promise<void>
  respondQuote: (id: string, response: 'accepted' | 'revision_requested' | 'rejected') => Promise<void>
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)

const initialData: WorkspaceData = { requests: demoRequests, events: demoEvents, tasks: demoTasks, quotations: demoQuotations }

function readData(): WorkspaceData {
  try {
    const saved = localStorage.getItem(demoKey)
    return saved ? JSON.parse(saved) as WorkspaceData : initialData
  } catch {
    return initialData
  }
}

function readSession(): Session | null {
  try {
    const saved = sessionStorage.getItem(sessionKey)
    if (saved) {
      const parsed = JSON.parse(saved) as Session
      return dataMode === 'api' && !parsed.token ? null : parsed
    }
    return dataMode === 'demo'
      ? { name: 'Quốc Anh', email: 'demo@eventflow.vn', role: 'event_manager' } : null
  } catch {
    return dataMode === 'demo' ? { name: 'Quốc Anh', email: 'demo@eventflow.vn', role: 'event_manager' } : null
  }
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<WorkspaceData>(() => dataMode === 'demo' ? readData() : { requests: [], events: [], tasks: [], quotations: [] })
  const [session, setSession] = useState<Session | null>(readSession)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (dataMode === 'demo') localStorage.setItem(demoKey, JSON.stringify(data))
  }, [data])

  useEffect(() => {
    if (session) sessionStorage.setItem(sessionKey, JSON.stringify(session))
    else sessionStorage.removeItem(sessionKey)
  }, [session])

  const refresh = useCallback(async () => {
    if (dataMode !== 'api' || !session?.token) return
    setLoading(true)
    setError(null)
    try { setData(await loadWorkspace(session.token)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không tải được dữ liệu.') }
    finally { setLoading(false) }
  }, [session?.token])

  useEffect(() => { void refresh() }, [refresh])

  const setRole = (role: Role) => {
    if (dataMode === 'demo') setSession(role === 'customer'
      ? { name: 'Công ty Sora', email: 'hello@sora.vn', role }
      : { name: role === 'event_staff' ? 'Đức Khánh' : 'Quốc Anh', email: 'demo@eventflow.vn', role })
  }

  const signIn = async (email: string, password: string, role?: Role) => {
    setError(null)
    if (dataMode === 'demo') { const chosen = role || 'event_manager'; setSession(chosen === 'customer' ? { name: 'Công ty Sora', email: 'hello@sora.vn', role: chosen } : { name: chosen === 'event_staff' ? 'Đức Khánh' : 'Quốc Anh', email: 'demo@eventflow.vn', role: chosen }); return }
    setSession(await login(email, password))
  }

  const signOut = () => setSession(null)

  const createRequest = async (input: NewRequest) => {
    if (dataMode === 'api') return submitRequest(input, session?.token)
    const item: EventRequest = {
      id: `RQ-${Date.now().toString().slice(-6)}`, requester_name: input.requester_name,
      requester_email: input.requester_email, requester_phone: input.requester_phone,
      event_type: input.event_type, expected_start_time: input.expected_start_time ? new Date(`${input.expected_start_time}T09:00:00`).toISOString() : null,
      expected_location: input.expected_location || null, guest_count: input.guest_count ? Number(input.guest_count) : null,
      expected_budget: input.expected_budget ? Number(input.expected_budget) : null,
      special_requirements: input.special_requirements || null, status: 'new', created_at: new Date().toISOString(),
    }
    setData((current) => ({ ...current, requests: [item, ...current.requests] }))
    return item
  }

  const advanceRequest = async (id: string, status: RequestStatus) => {
    if (dataMode === 'api') {
      if (!session?.token) throw new Error('Bạn cần đăng nhập để xử lý yêu cầu.')
      const updated = await setRequestStatus(id, status, session.token)
      setData((current) => ({ ...current, requests: current.requests.map((item) => item.id === id ? updated : item) }))
      return
    }
    setData((current) => ({ ...current, requests: current.requests.map((item) => item.id === id ? { ...item, status } : item) }))
  }

  const updateTask = async (id: string, status: TaskStatus, progress: number) => {
    if (dataMode === 'api') {
      if (!session?.token) throw new Error('Bạn cần đăng nhập để cập nhật công việc.')
      const updated = await setTaskProgress(id, status, progress, session.token)
      setData((current) => ({ ...current, tasks: current.tasks.map((item) => item.id === id ? { ...item, ...updated } : item) }))
      return
    }
    setData((current) => ({ ...current, tasks: current.tasks.map((item) => item.id === id ? { ...item, status, progress_percent: progress } : item) }))
  }

  const respondQuote = async (id: string, response: 'accepted' | 'revision_requested' | 'rejected') => {
    if (dataMode === 'api') {
      if (!session?.token) throw new Error('Bạn cần đăng nhập để phản hồi báo giá.')
      await respondToQuotation(id, response, session.token)
      await refresh()
      return
    }
    setData((current) => {
      const quotation = current.quotations.find((item) => item.id === id)
      return {
        ...current,
        quotations: current.quotations.map((item) => item.id === id ? { ...item, status: response } : item),
        requests: current.requests.map((item) => item.id === quotation?.event_request_id ? { ...item, status: response } : item),
      }
    })
  }

  const value = useMemo<WorkspaceContextValue>(() => ({ ...data, mode: dataMode, session, loading, error, setRole, signIn, signOut, refresh, createRequest, advanceRequest, updateTask, respondQuote }), [data, session, loading, error, refresh])
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}

export function useWorkspace() {
  const value = useContext(WorkspaceContext)
  if (!value) throw new Error('WorkspaceProvider is missing')
  return value
}
