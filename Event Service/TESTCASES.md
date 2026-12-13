# Event Service Test Cases

Run unit tests with `cargo test --offline`. These tests do not require PostgreSQL.

| Test ID | Test | Input | Expected |
|---|---|---|---|
| UT-DOM-01 | Request state machine | `new -> received`, `new -> accepted` | First allowed; illegal skipped state rejected |
| UT-AUTH-01 | Event role gate | `event_staff` against staff action; staff against Sales action | Correct role accepted; unrelated role forbidden |
| UT-QUOTE-01 | Quote total and overflow | 2 x 1,500,000 + 1 x 500,000 VND; also test `i32::MAX` quantity x `i64::MAX` price | Total `3,500,000` VND; overflow returns validation error |
| UT-TASK-01 | Completion progress rule | `done/80`, `in_progress/100`, `done/100` | First two conflict; last accepted |
| UT-EVENT-01 | Event completion transition | `in_progress -> completed`, `planning -> completed` | First valid; second rejected |
| UT-TASK-02 | Task state machine | `in_progress -> done`, `done -> in_progress`, `todo -> done` | Only first transition allowed |
| UT-SEC-01 | JWT validation | Correct Auth issuer/signing key and a different key | Correct token accepted; wrong signing key unauthorized |

## Manual/API test matrix

| Test ID | Scenario | Input/action | Expected result |
|---|---|---|---|
| API-01 | Submit public request | POST `/requests` with contact and event details | 201, status `new`; customer profile ID is not client-controlled |
| API-02 | Customer sees own requests | Customer GET `/requests` | Only rows whose `requester_user_id` is that account |
| API-03 | CSKH links profile and receives request | PUT status with `customer_id` | 200; `received_by`, profile ID and history updated |
| API-04 | Illegal request jump | New request directly set `accepted` | 403/409; no state change |
| API-05 | Consultation role | Event Staff POST consultation | 403 |
| API-06 | Create quotation | Empty items, zero quantity, negative price, valid items | Invalid inputs 422; valid quote gets computed total/version |
| API-07 | Customer responds to quote | Non-owner or response to draft quote | 403 or 409; no response record |
| API-08 | Expired quote response | Respond after valid_until | 409; quote marked expired |
| API-09 | Create event from quote | Draft/sent/rejected quote versus accepted quote | First three conflict; accepted creates exactly one event |
| API-10 | Event visibility | Staff outside event vs member/assignee | 403 for outside staff; 200 for member/assignee |
| API-11 | Task authorization | Event Staff not assigned attempts progress update | 403 |
| API-12 | Task completion data integrity | Mark done at 80%; mark done at 100% | 409; then 200 and progress history |
| API-13 | Event completion gate | Complete while any task is not done | 409; succeeds only when every task is done |
| API-14 | Cost validation | Negative amount or unknown cost_type | 422 |
| API-15 | Event summary | Manager requests report after costs/tasks exist | Totals, overdue counts, revenue and profit match source rows |
| API-16 | Customer review | Non-owner, incomplete event, invalid rating, duplicate review | Forbidden/conflict/422; one valid review after completion succeeds |

## Integration tests required before deployment

- Apply migration on a clean PostgreSQL database and verify every FK, index, unique constraint and check constraint.
- Run concurrent duplicate event creation for the same request/quotation; exactly one request should succeed.
- Run concurrent quotation response calls; only one response should move a sent quotation.
- Verify transactions roll back quote line items if any item insert fails.
- Verify `event_requests.customer_id` profile UUID and `requester_user_id` account UUID remain distinct through handoff, quote response, event creation and list filtering.
- Verify task update and status audit are committed atomically.
- Contract-test JWT validation (token issued by Identity Service, roles/perms read from the access token) and the Identity internal API used by `identity_client.rs` (`/internal/directory`, `/internal/notifications/email`).
- Add service-authenticated verification that task assignees have an active `event_staff` role.
- Add File Service and Notification Service integration tests when those adapters are implemented.

The test suite in this folder is not evidence that PostgreSQL, Identity Service, email or file-service integrations have been exercised; those require the integration tests above.
