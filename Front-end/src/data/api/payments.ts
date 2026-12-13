// T-402 / UC-14 (T-404): thanh toán của khách – kế hoạch đợt, ghi nhận kèm chứng từ, Kế toán xác nhận / từ chối.
import { http } from './http'
import type { ApiStatusHistory, PaymentMethod } from './operations'

export type InstallmentStatus = 'pending' | 'submitted' | 'confirmed' | 'rejected' | 'overdue'
export type PaymentRecordStatus = 'submitted' | 'confirmed' | 'rejected'

export const INSTALLMENT_STATUS: Record<InstallmentStatus, { label: string; tone: 'gray' | 'amber' | 'green' | 'red' | 'orange' }> = {
  pending: { label: 'Chưa thanh toán', tone: 'gray' },
  submitted: { label: 'Chờ xác nhận', tone: 'amber' },
  confirmed: { label: 'Đã thanh toán', tone: 'green' },
  rejected: { label: 'Cần kiểm tra', tone: 'orange' },
  overdue: { label: 'Quá hạn', tone: 'red' },
}
export const RECORD_STATUS: Record<PaymentRecordStatus, { label: string; tone: 'amber' | 'green' | 'red' }> = {
  submitted: { label: 'Chờ Kế toán xác nhận', tone: 'amber' },
  confirmed: { label: 'Đã xác nhận', tone: 'green' },
  rejected: { label: 'Bị từ chối', tone: 'red' },
}

export interface ApiPaymentRecord {
  id: string; installment_id: string; event_id: string; amount: number; paid_at: string; payment_method: PaymentMethod; note: string | null
  evidence_file_id: string; status: PaymentRecordStatus; received_amount: number | null; reject_reason: string | null
  recorded_by: string; confirmed_by: string | null; confirmed_at: string | null; created_at: string
}
export interface ApiInstallment {
  id: string; event_id: string; installment_no: number; name: string; amount: number; due_date: string; status: InstallmentStatus
  paid_amount: number; paid_at: string | null; confirmed_by: string | null; reject_reason: string | null; change_request_id: string | null
  customer_proof_at: string | null; customer_proof_file_id: string | null
  submitted_amount: number; remaining: number; records: ApiPaymentRecord[]; notes: ApiStatusHistory[]
}
export interface ApiPaymentView {
  event_id: string; event_name: string; quotation_total: number; change_total: number; required_total: number; scheduled_total: number
  paid_total: number; submitted_total: number; remaining: number; overdue_count: number; payment_schedule: string | null
  suggestion: { name: string; percent: number; amount: number }[]; installments: ApiInstallment[]
}
export interface ApiPendingPayment extends ApiPaymentRecord {
  event_name: string; event_code: string; installment_no: number; installment_name: string; installment_amount: number
}
export interface PlanLineInput { id?: string; name: string; amount: number; due_date: string; change_request_id?: string | null }
export interface PaymentInput { amount: number; paid_at: string; payment_method: PaymentMethod; note?: string; evidence_file_id: string; idempotency_key?: string }

export const paymentApi = {
  view: (eventId: string) => http.get<ApiPaymentView>('events', `/events/${eventId}/payments`),
  setPlan: (eventId: string, installments: PlanLineInput[]) => http.put<ApiPaymentView>('events', `/events/${eventId}/payment-plan`, { installments }),
  record: (installmentId: string, input: PaymentInput) => http.post<ApiPaymentRecord>('events', `/installments/${installmentId}/payments`, input),
  note: (installmentId: string, note: string) => http.post<ApiInstallment>('events', `/installments/${installmentId}/notes`, { note }),
  customerProof: (installmentId: string, fileId: string) => http.post<ApiInstallment>('events', `/installments/${installmentId}/customer-proof`, { file_id: fileId }),
  pending: () => http.get<ApiPendingPayment[]>('events', '/payments/pending'),
  confirm: (id: string) => http.post<ApiPaymentRecord>('events', `/payments/${id}/confirm`),
  reject: (id: string, reason: string, receivedAmount?: number) => http.post<ApiPaymentRecord>('events', `/payments/${id}/reject`, { reason, received_amount: receivedAmount }),
}
