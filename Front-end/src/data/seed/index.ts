import type { AppData } from '../../types/models'
import { customers, users } from './people'
import { consultations, evaluations, quotationResponses, quotations, requests } from './pipeline'
import { activities, costs, events, issues, notifications, payments, tasks } from './operations'

export function createSeed(): AppData {
  return structuredClone({
    users, customers, requests, consultations, evaluations, quotations, quotationResponses,
    events, tasks, costs, payments, issues, activities, notifications,
  })
}
