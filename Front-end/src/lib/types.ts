export type Role = 'admin' | 'sales' | 'cskh' | 'event_manager' | 'event_staff' | 'customer'
export type RequestStatus = 'new' | 'received' | 'consulting' | 'qualified' | 'assigned_to_manager' | 'quoted' | 'awaiting_customer' | 'accepted' | 'event_created' | 'revision_requested' | 'rejected' | 'closed'
export type EventStatus = 'new' | 'planning' | 'assigned' | 'in_progress' | 'completed' | 'cancelled'
export type TaskStatus = 'todo' | 'assigned' | 'in_progress' | 'issue' | 'done'

export interface EventRequest {
  id: string
  requester_name: string
  requester_email: string
  requester_phone: string
  event_type: string
  expected_start_time: string | null
  expected_location: string | null
  guest_count: number | null
  expected_budget: number | null
  special_requirements: string | null
  status: RequestStatus
  created_at: string
}

export interface EventRecord {
  id: string
  event_request_id?: string
  event_code: string
  name: string
  event_type: string
  location: string | null
  start_time: string | null
  guest_count: number | null
  budget: number | null
  event_manager_id: string
  status: EventStatus
  progress: number
  image: string
}

export interface TaskRecord {
  id: string
  event_id: string
  title: string
  phase: string
  priority: 'low' | 'medium' | 'high'
  due_date: string | null
  progress_percent: number
  status: TaskStatus
  assignee: string
}

export interface QuotationRecord {
  id: string
  quotation_code: string
  event_request_id: string
  customer: string
  event_type: string
  version: number
  total_amount: number
  valid_until: string | null
  status: 'draft' | 'sent' | 'accepted' | 'revision_requested' | 'rejected' | 'expired'
}

export interface NewRequest {
  requester_name: string
  requester_email: string
  requester_phone: string
  event_type: string
  expected_start_time: string
  expected_location: string
  guest_count: string
  expected_budget: string
  special_requirements: string
}

export interface Session {
  name: string
  email: string
  role: Role
  token?: string
}
