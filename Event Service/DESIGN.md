# Event Service Design

## 1. Service responsibility

Event Service is the business core for the event company's operating workflow. It owns requests, consultation records, feasibility assessments, quotations and versions, official events, event membership, tasks, task assignments, progress history, costs and status history. It does not own credentials, user profiles, physical files or email delivery. Cross-service user/customer identifiers are UUID references without foreign keys.

The requirements match the project's MVP: customer request; Sales/CSKH intake, consultation and handoff; Event Manager analysis and quotation; customer response; event creation after acceptance; checklist and staff assignment; progress/issues; cost follow-up and event completion. Online payment, e-signature, ticketing, QR check-in and realtime chat are out of scope.

## 2. Hexagonal structure

`domain.rs` defines business entities, states, validation and state transitions. `application.rs` orchestrates use cases and enforces role and resource-scope rules. `ports.rs` defines `EventRepository` and `IdentityProvider`. `adapters/http.rs` is the Axum driving adapter; `adapters/postgres.rs` is the SQLx/PostgreSQL driven adapter; `adapters/security.rs` validates access tokens issued by Identity Service and reads user, roles and permissions from them; `adapters/identity_client.rs` calls Identity's internal API (staff directory, email delivery). `main.rs` wires these components.

The use cases do not depend on Axum or SQLx. Unit tests can exercise domain rules without a database. PostgreSQL migrations and transactions require separate integration testing against a real PostgreSQL instance.

## 3. ERD

```mermaid
erDiagram
    EVENT_REQUESTS ||--o{ CONSULTATION_LOGS : has
    EVENT_REQUESTS ||--o{ REQUEST_EVALUATIONS : assessed_by
    EVENT_REQUESTS ||--o{ QUOTATIONS : receives_versions
    QUOTATIONS ||--|{ QUOTATION_ITEMS : contains
    QUOTATIONS ||--o{ QUOTATION_RESPONSES : receives
    EVENT_REQUESTS ||--o| EVENTS : becomes
    QUOTATIONS ||--o| EVENTS : confirms
    EVENTS ||--|| EVENT_CUSTOMER_SNAPSHOTS : snapshots
    EVENTS ||--o{ EVENT_MEMBERS : includes
    EVENTS ||--o{ EVENT_TASKS : plans
    EVENT_TASKS ||--o{ TASK_ASSIGNEES : assigned_to
    EVENT_TASKS ||--o{ TASK_PROGRESS_UPDATES : tracks
    EVENTS ||--o{ EVENT_COSTS : tracks
    EVENTS ||--o| EVENT_REVIEWS : receives
    EVENTS ||--o{ EVENT_CHANGE_LOGS : audit
    EVENT_REQUESTS ||--o{ STATUS_HISTORIES : status_audit
    EVENTS ||--o{ STATUS_HISTORIES : status_audit
    EVENT_TASKS ||--o{ STATUS_HISTORIES : status_audit

    EVENT_REQUESTS {
      uuid id PK
      uuid customer_id "Identity user UUID (customer), nullable"
      uuid requester_user_id "User account UUID, nullable"
      uuid received_by
      uuid assigned_manager_id
      varchar requester_name
      varchar requester_email
      varchar requester_phone
      varchar event_type
      timestamptz expected_start_time
      text expected_location
      int guest_count
      bigint expected_budget
      text special_requirements
      varchar source
      varchar status
      timestamptz created_at
      timestamptz updated_at
    }
    CONSULTATION_LOGS {
      uuid id PK
      uuid event_request_id FK
      uuid staff_id "Identity user UUID"
      text content
      text customer_feedback
      text next_action
      timestamptz next_follow_up_at
      varchar status_after
      timestamptz created_at
    }
    REQUEST_EVALUATIONS {
      uuid id PK
      uuid event_request_id FK
      uuid evaluated_by "Identity user UUID"
      varchar feasibility
      text scope_note
      text resource_note
      text risk_note
      bigint estimated_cost
      text conclusion
      timestamptz created_at
    }
    QUOTATIONS {
      uuid id PK
      uuid event_request_id FK
      uuid customer_id "Identity user UUID (customer)"
      uuid created_by "Identity user UUID"
      varchar quotation_code UK
      int version
      bigint total_amount
      date valid_until
      text payment_terms
      text note
      varchar status
      timestamptz sent_at
      timestamptz created_at
      timestamptz updated_at
    }
    QUOTATION_ITEMS {
      uuid id PK
      uuid quotation_id FK
      varchar item_name
      text description
      int quantity
      bigint unit_price
      bigint total_price
      text note
    }
    QUOTATION_RESPONSES {
      uuid id PK
      uuid quotation_id FK
      uuid customer_id "Identity user UUID (customer)"
      uuid responded_by "User account UUID"
      varchar response_type
      text message
      timestamptz created_at
    }
    EVENTS {
      uuid id PK
      uuid customer_id "Identity user UUID (customer)"
      uuid customer_user_id "Portal account UUID"
      uuid event_request_id FK_UK
      uuid quotation_id FK_UK
      uuid event_manager_id "Identity user UUID"
      varchar event_code UK
      varchar name
      varchar event_type
      timestamptz start_time
      timestamptz end_time
      text location
      int guest_count
      bigint budget
      varchar status
      timestamptz created_at
      timestamptz updated_at
    }
    EVENT_CUSTOMER_SNAPSHOTS {
      uuid id PK
      uuid event_id FK_UK
      varchar customer_name
      varchar contact_name
      varchar email
      varchar phone
      text address
      timestamptz created_at
    }
    EVENT_MEMBERS {
      uuid id PK
      uuid event_id FK
      uuid user_id "Identity user UUID"
      varchar role_in_event
      uuid added_by "Identity user UUID"
      timestamptz joined_at
    }
    EVENT_TASKS {
      uuid id PK
      uuid event_id FK
      varchar title
      text description
      varchar phase
      varchar priority
      timestamptz due_date
      smallint progress_percent
      varchar status
      boolean is_customer_visible
      uuid created_by "Identity user UUID"
      timestamptz created_at
      timestamptz updated_at
    }
    TASK_ASSIGNEES {
      uuid id PK
      uuid task_id FK
      uuid user_id "Identity user UUID"
      uuid assigned_by "Identity user UUID"
      text note
      timestamptz assigned_at
    }
    TASK_PROGRESS_UPDATES {
      uuid id PK
      uuid task_id FK
      uuid updated_by "Identity user UUID"
      varchar old_status
      varchar new_status
      smallint old_progress
      smallint new_progress
      text note
      timestamptz created_at
    }
    EVENT_COSTS {
      uuid id PK
      uuid event_id FK
      uuid recorded_by "Identity user UUID"
      varchar cost_name
      varchar cost_type
      bigint amount
      text note
      timestamptz created_at
    }
    EVENT_REVIEWS {
      uuid id PK
      uuid event_id FK_UK
      uuid customer_user_id "Portal account UUID"
      smallint rating
      text comment
      timestamptz created_at
    }
    EVENT_CHANGE_LOGS {
      uuid id PK
      uuid event_id FK
      uuid changed_by "Identity user UUID"
      jsonb changes
      timestamptz created_at
    }
    STATUS_HISTORIES {
      uuid id PK
      varchar entity_type
      uuid entity_id
      varchar old_status
      varchar new_status
      uuid actor_id "Identity user UUID"
      text note
      timestamptz created_at
    }
```

### Data dictionary summary

| Table | Purpose and main constraints |
|---|---|
| `event_requests` | Initial requirements; account owner and customer profile are distinct IDs; email/contact are retained as submitted; guest count positive, budget nonnegative. |
| `consultation_logs` | Append-only Sales/CSKH notes, feedback and follow-up schedule. |
| `request_evaluations` | Feasibility, scope, resources, risks and estimate recorded by Event Manager. |
| `quotations` | Versioned offer; unique code and `(event_request_id, version)`; integer VND total; controlled status. |
| `quotation_items` | Line item quantity, unit price and computed amount. Each quotation requires at least one item in the application layer. |
| `quotation_responses` | Customer decision and response message; `responded_by` is account UUID, `customer_id` is the optional customer-profile UUID. |
| `events` | Official event; request and accepted quotation each have at most one event; carries both profile and portal account IDs for correct access checks. |
| `event_customer_snapshots` | Immutable-at-creation copy of customer contact details for historical event records. |
| `event_members` | Explicit staff membership used to grant event visibility. `(event_id,user_id)` is unique. |
| `event_tasks` | Checklist item by phase; progress constrained to 0..100; customer visibility is explicit. |
| `task_assignees` | User-to-task assignment and note; `(task_id,user_id)` unique. Assignment also adds event membership. |
| `task_progress_updates` | Append-only history of task status/progress updates. |
| `event_costs` | Estimated, actual or extra cost, stored as integer VND and nonnegative. |
| `event_reviews` | One post-completion customer rating per event; rating constrained to 1..5. |
| `event_change_logs` | JSON snapshot of event fields submitted in each manager update. |
| `status_histories` | Audit trail for request, quotation, event and task state changes. `entity_id` is polymorphic and intentionally not an FK. |

## 4. State machines

Request: `new -> received -> consulting -> qualified -> assigned_to_manager -> quoted -> awaiting_customer`; customer response branches to `accepted -> event_created`, `revision_requested` (then a new quotation version), or `rejected -> closed`. Illegal jumps are rejected.

Quotation: `draft -> sent -> accepted | revision_requested | rejected`; response after `valid_until` is rejected and the quotation is marked `expired`.

Event: `new -> planning -> assigned -> in_progress -> completed`; `new` or `planning` may be cancelled. Completion requires all event tasks to be `done`.

Task: `todo -> assigned -> in_progress | issue -> done`; only assignees can update progress. `done` requires 100%, and other statuses cannot claim 100%.

## 5. Function catalogue and API contract

Base URL: `http://localhost:8083`. Protected routes require `Authorization: Bearer <Identity Service access token>`. The examples use illustrative IDs. List routes accept `limit` (1..100, default 50) and `offset` (default 0). All money values are integer VND.

| ID | Endpoint | Role / scope | Function and successful output |
|---|---|---|---|
| EV-01 | `GET /health` | Public | Liveness: `{"status":"ok","service":"event-service"}` |
| EV-02 | `POST /requests` | Public form or customer; staff may also create | Create a new request; `201 EventRequest`. |
| EV-03 | `GET /requests` | Sales, CSKH, Event Manager, Admin; customers own only | Search/list requests, `200 [EventRequest]`. |
| EV-04 | `GET /requests/{id}` | Staff roles or request owner | Read request, `200 EventRequest`. |
| EV-05 | `PUT /requests/{id}/status` | Sales/CSKH for intake/handoff states | Transition request, link profile or manager; `200 EventRequest`. |
| EV-06 | `POST /requests/{id}/consultations` | Sales/CSKH | Append consultation and follow-up, `201 Consultation`. |
| EV-07 | `GET /requests/{id}/consultations` | Sales, CSKH, Event Manager, Admin | Read consultation history, `200 [Consultation]`. |
| EV-08 | `POST /requests/{id}/evaluations` | Assigned Event Manager | Record feasibility analysis, `201 RequestEvaluation`. |
| EV-09 | `GET /requests/{id}/evaluations` | Sales, CSKH, Event Manager, Admin | Read analysis history, `200 [RequestEvaluation]`. |
| EV-10 | `POST /requests/{id}/quotations` | Assigned Event Manager | Create next quotation version and line items, `201 Quotation`. |
| EV-11 | `GET /requests/{id}/quotations` | Staff roles or owning customer | List all quotation versions and line items, `200 [Quotation]`. |
| EV-12 | `POST /quotations/{id}/send` | Manager assigned to request | Set sent, move request to awaiting customer, `200 Quotation`. |
| EV-13 | `POST /quotations/{id}/responses` | Owning customer | Accept/request revision/reject, `201 QuotationResponse`. |
| EV-14 | `POST /requests/{id}/events` | Manager assigned to request | Create once, only from accepted quotation, `201 Event`. |
| EV-15 | `GET /events` | Admin sees all; customer sees own; staff sees member/assigned/managed | List in scope, `200 [Event]`. |
| EV-16 | `GET /events/{id}` | Event manager, member, task assignee, owning customer, Admin | Read in scope, `200 Event`. |
| EV-17 | `PATCH /events/{id}` | Responsible Event Manager | Update event details; append `event_change_logs`; `200 Event`. |
| EV-18 | `PUT /events/{id}/status` | Event Manager responsible for event | Valid state transition; completion requires tasks done. |
| EV-19 | `POST /events/{id}/members` | Responsible Event Manager | Add an event member; `204`. |
| EV-20 | `POST /events/{id}/tasks` | Responsible Event Manager | Create checklist task; `201 EventTask`. |
| EV-21 | `GET /events/{id}/tasks` | Event visibility required | List tasks in scope; customer sees only customer-visible tasks. |
| EV-22 | `POST /tasks/{id}/assignees` | Responsible Event Manager | Assign employee and add event membership; `204`. |
| EV-23 | `PUT /tasks/{id}/progress` | Event Staff assigned to task | Update status/progress, append history; `200 EventTask`. |
| EV-24 | `POST /events/{id}/costs` | Responsible Event Manager | Record estimated/actual/extra cost; `201 EventCost`. |
| EV-25 | `GET /events/{id}/costs` | Responsible Event Manager or Admin | List event costs; `200 [EventCost]`. |
| EV-26 | `GET /events/{id}/summary` | Responsible Event Manager or Admin | Task/late/issue counts, costs, revenue and basic profit; `200 EventSummary`. |
| EV-27 | `POST /events/{id}/review` | Owning customer, event completed | Submit one rating/comment; `201 EventReview`. |
| EV-28 | `GET /events/{id}/review` | Event-visible user or Admin | Read customer review, `200 EventReview or null`. |

### Example 1: customer submits request

`POST /requests` can be called without a token for a public web form. A customer token may be supplied; the service then binds ownership to the authenticated account and ignores a caller-supplied customer profile ID.

Input:
```json
{
  "requester_name": "Nguyen An",
  "requester_email": "an@example.com",
  "requester_phone": "0901234567",
  "event_type": "Company gala dinner",
  "expected_start_time": "2027-05-20T10:00:00Z",
  "expected_location": "Ha Noi",
  "guest_count": 250,
  "expected_budget": 180000000,
  "special_requirements": "Stage, sound and LED screen",
  "source": "website"
}
```

Output (`201`, fields abbreviated only here for readability):
```json
{
  "id": "d5325dbd-40a2-4b9b-9d61-ff1d8f7e32d1",
  "customer_id": null,
  "requester_user_id": "6eab69b0-2fe3-4c19-9e89-ea9a8d6a4f37",
  "requester_name": "Nguyen An",
  "requester_email": "an@example.com",
  "event_type": "Company gala dinner",
  "guest_count": 250,
  "expected_budget": 180000000,
  "source": "website",
  "status": "new",
  "created_at": "2026-10-23T10:00:00Z",
  "updated_at": "2026-10-23T10:00:00Z"
}
```

### Example 2: CSKH receives and links customer profile

`PUT /requests/{id}/status` with a Sales/CSKH token:
```json
{
  "status": "received",
  "note": "Da lien he va xac nhan nhu cau",
  "assigned_manager_id": null,
  "customer_id": "8cb50ab5-4e5d-4ca9-8ddf-dcf1c30f0c20"
}
```
Output: updated `EventRequest`, status `received`, `received_by` set to the current employee and `customer_id` linked to the customer's Identity Service user ID. The account owner remains in `requester_user_id`.

### Example 3: record consultation

`POST /requests/{id}/consultations`:
```json
{
  "content": "Khach uu tien dia diem trong nha va can man LED",
  "customer_feedback": "Dong y de xuat 2 phuong an dia diem",
  "next_action": "Gui phuong an dia diem",
  "next_follow_up_at": "2026-10-25T03:00:00Z",
  "status_after": "consulting"
}
```
Output (`201`): `Consultation` containing `id`, `event_request_id`, `staff_id`, submitted text, follow-up and `created_at`.

### Example 4: create and send quotation

`POST /requests/{id}/quotations`:
```json
{
  "valid_until": "2026-11-10",
  "payment_terms": "Thanh toan theo hop dong",
  "note": "Bao gia chua bao gom VAT",
  "items": [
    {"item_name":"San khau va man LED","description":"San khau 8m","quantity":1,"unit_price":65000000,"note":null},
    {"item_name":"Am thanh va anh sang","description":null,"quantity":1,"unit_price":42000000,"note":null}
  ]
}
```
Output (`201`): `Quotation` with status `draft`, version `1`, two items and `total_amount: 107000000`. Then `POST /quotations/{quotation_id}/send` has no body and returns the quotation with status `sent`; request becomes `awaiting_customer`.

### Example 5: customer responds to quotation

`POST /quotations/{quotation_id}/responses`:
```json
{"response_type":"revision_requested","message":"Vui long bo hang muc man hinh phu"}
```
Output (`201`): response object with `response_type: "revision_requested"`; quotation and request move to revision state. The manager creates the next version instead of overwriting the sent version.

### Example 6: create event after acceptance

`POST /requests/{request_id}/events`:
```json
{
  "quotation_id":"7c30bb33-a4f5-45b3-b9d4-d48aac344907",
  "name":"ABC Gala 2027",
  "event_manager_id":null,
  "start_time":"2027-05-20T10:00:00Z",
  "end_time":"2027-05-20T16:00:00Z",
  "location":"Ha Noi Convention Center",
  "guest_count":250,
  "budget":107000000
}
```
Output (`201`): new `Event` with generated `event_code`; request and accepted quotation are linked uniquely; customer contact snapshot and manager membership are created transactionally. A draft/sent/rejected quote cannot create an event.

### Example 7: create/assign/update task

`POST /events/{event_id}/tasks`:
```json
{"title":"Khao sat dia diem","description":"Kiem tra dien, san khau va luong di","phase":"before_event","priority":"high","due_date":"2027-04-15T09:00:00Z","is_customer_visible":false}
```
Output (`201`): task status `todo`, progress `0`.

`POST /tasks/{task_id}/assignees`:
```json
{"user_id":"4c5a766a-cad4-4dd1-8f60-a83eac1a0167","note":"Lien he truoc khi den khao sat"}
```
Output: `204 No Content`; creates event membership, task assignment and audit history.

`PUT /tasks/{task_id}/progress` (only the assigned employee):
```json
{"status":"in_progress","progress_percent":40,"note":"Da xac nhan mat bang, dang kiem tra he thong dien"}
```
Output (`200`): updated `EventTask`; a progress history record is appended. `done` must use progress `100`.

### Example 8: costs and errors

`POST /events/{event_id}/costs`:
```json
{"cost_name":"Thue am thanh phat sinh","cost_type":"extra","amount":3500000,"note":"Them loa monitor theo yeu cau khach"}
```
Output (`201`): `EventCost` with event, actor, integer amount and timestamp.

`GET /events/{event_id}/summary` returns, for example:
```json
{
  "event_id":"95e12d22-434c-45a1-97c2-cad44f51413a",
  "task_total":12,"task_done":8,"task_in_progress":2,"task_overdue":1,"task_issue":1,
  "estimated_cost":90000000,"actual_cost":82000000,"extra_cost":3500000,
  "revenue":107000000,"profit":21500000
}
```

After event completion, the owning customer can submit `POST /events/{event_id}/review` with `{"rating":5,"comment":"To chuc dung ke hoach"}`. The output includes the review ID, event ID, account ID, rating, comment and timestamp. A second review conflicts with the unique event constraint.

Errors use `{ "code": "...", "message": "..." }`: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 CONFLICT` for invalid state/expired quotation and `422 VALIDATION_ERROR` for invalid data.

## 6. Cross-service boundaries and production follow-ups

- Identity Service (port 8081, merged from the former Auth + User services in architecture v2.0) owns credentials, token lifecycle, user profiles, roles and permissions. Event Service validates the shared HS256 token (issuer, audience, expiry, `typ`) and reads roles/permissions from the token itself; it calls Identity only through `identity_client.rs` for the staff directory and email delivery. Production should move to asymmetric signing and JWKS.
- User IDs from Identity are logical references, not cross-database foreign keys.
- File Service should own file upload/storage and metadata for task evidence and event documents. This Event Service build does not yet expose file/evidence/document endpoints.
- Notification Service should own in-app notifications/email logs. This build does not send email. Add a transactional outbox and delivery adapter before claiming email notifications are implemented.
- Event creation verifies the assigned Event Manager's `event_manager` role through Identity's `/internal/directory`. Task assignment still stores the target UUID without checking `event_staff`; add the same directory check in the Phase 3 assignment work (UC-10) before public deployment.
- No live PostgreSQL migration/integration run has been performed in this environment. Back up the target database and test migrations/transactions before deployment.
