import type { EventRecord, EventRequest, NewRequest, QuotationRecord, Session, TaskRecord } from './types'

export const dataMode = import.meta.env.VITE_DATA_MODE === 'api' ? 'api' : 'demo'

async function request<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string } | null
    throw new Error(body?.message || `Không thể kết nối dịch vụ (${response.status}).`)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export async function login(email: string, password: string): Promise<Session> {
  const tokens = await request<{ access_token: string }>('/api/auth/login', {
    method: 'POST', body: JSON.stringify({ email, password }),
  })
  const identity = await request<{ sub: string }>('/api/auth/introspect', {
    method: 'POST', body: JSON.stringify({ access_token: tokens.access_token }),
  })
  const profile = await request<{ full_name: string; email: string; roles: string[] }>(`/api/users/${identity.sub}`, {}, tokens.access_token)
  const role = profile.roles.find((value) => ['admin', 'sales', 'cskh', 'event_manager', 'event_staff', 'customer'].includes(value))
  return { name: profile.full_name, email: profile.email, role: (role || 'customer') as Session['role'], token: tokens.access_token }
}

export async function submitRequest(input: NewRequest, token?: string): Promise<EventRequest> {
  return request<EventRequest>('/api/events/requests', {
    method: 'POST',
    body: JSON.stringify({
      requester_name: input.requester_name,
      requester_email: input.requester_email,
      requester_phone: input.requester_phone,
      event_type: input.event_type,
      expected_start_time: input.expected_start_time ? new Date(`${input.expected_start_time}T09:00:00`).toISOString() : null,
      expected_location: input.expected_location || null,
      guest_count: input.guest_count ? Number(input.guest_count) : null,
      expected_budget: input.expected_budget ? Number(input.expected_budget) : null,
      special_requirements: input.special_requirements || null,
      source: 'website',
    }),
  }, token)
}

export async function loadWorkspace(token: string) {
  const [requests, events] = await Promise.all([
    request<EventRequest[]>('/api/events/requests?limit=100', {}, token),
    request<EventRecord[]>('/api/events/events?limit=100', {}, token),
  ])
  const taskGroups = await Promise.all(events.map((event) => request<TaskRecord[]>(`/api/events/events/${event.id}/tasks`, {}, token).catch(() => [])))
  const quoteGroups = await Promise.all(requests.map((item) => request<QuotationRecord[]>(`/api/events/requests/${item.id}/quotations`, {}, token).catch(() => [])))
  const tasks = taskGroups.flat().map((item) => ({ ...item, assignee: item.assignee || 'Chưa phân công' }))
  const quotations = quoteGroups.flat().map((item) => {
    const source = requests.find((request) => request.id === item.event_request_id)
    return { ...item, customer: source?.requester_name || 'Khách hàng', event_type: source?.event_type || 'Sự kiện' }
  })
  return { requests, events: events.map((event) => {
    const eventTasks = tasks.filter((task) => task.event_id === event.id)
    const progress = eventTasks.length ? Math.round(eventTasks.reduce((sum, task) => sum + task.progress_percent, 0) / eventTasks.length) : 0
    return { ...event, image: '/images/venue-hero.jpg', progress }
  }), tasks, quotations }
}

export async function setRequestStatus(id: string, status: string, token: string) {
  return request<EventRequest>(`/api/events/requests/${id}/status`, { method: 'PUT', body: JSON.stringify({ status }) }, token)
}

export async function setTaskProgress(id: string, status: string, progress: number, token: string) {
  return request<TaskRecord>(`/api/events/tasks/${id}/progress`, {
    method: 'PUT', body: JSON.stringify({ status, progress_percent: progress }),
  }, token)
}

export async function respondToQuotation(id: string, responseType: string, token: string) {
  return request<unknown>(`/api/events/quotations/${id}/responses`, {
    method: 'POST', body: JSON.stringify({ response_type: responseType }),
  }, token)
}
