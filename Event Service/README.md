# Event Service

Event Service owns the event-management workflow from initial request through consultation, evaluation, quotations, event execution, task assignments, progress and basic costs. It is a standalone Rust/Axum service, separate from Identity Service (accounts, login, roles/permissions – port 8081), and applies Hexagonal Architecture.

## Layout

```text
src/
  domain.rs                 # statuses, role rules and state machines
  domain/models.rs          # event request, quote, event and task models
  domain/tests.rs           # domain unit tests
  application.rs            # use-case composition and shared state
  application/{requests,quotations,events,tasks,reporting}.rs
  ports.rs                  # repository and identity provider contracts
  adapters/
    http.rs                 # Axum routes, DTOs and error mapping
    http/*.inc              # handlers grouped by business resource
    postgres.rs             # repository contract adapter and row mappings
    postgres/{requests,quotations,events,tasks,reporting,access}.rs
    security.rs             # JWT signature/issuer/audience/expiry validation; user, roles and permissions read from the access token
    identity_client.rs      # Identity internal API: staff directory (role check) and email delivery
    hardening.rs            # CORS, security headers, body/time limits, rate limiting
    realtime.rs             # request holds + live updates (Redis or in-memory)
  config.rs
  main.rs                   # composition root
migrations/                 # applied automatically on startup (YYYYMMDDhhmmss_<name>.sql)
```

## Business scope

1. Customer or staff submits an event request; the customer account ID is kept separately from the customer-profile ID.
2. Sales/CSKH receives and consults, records consultation history, links a customer profile and qualifies/transfers the request.
3. Event Manager evaluates feasibility and creates versioned quotations with line items and integer VND amounts.
4. Customer accepts, requests revision or rejects a sent quotation. Expired quotations cannot be accepted.
5. Only an accepted quotation can create one official event for its request. Customer contact details are snapshotted at creation.
6. Event Manager manages event members, checklist tasks, assignment, status, and estimated/actual/extra costs.
7. Assigned Event Staff updates task status/progress. Updates and status changes are recorded for audit.
8. Access is scoped: customers see their own requests/events; staff see events where they are a member, manager or assignee; only a task assignee can update that task.

File bytes and email delivery belong to File Service and Notification Service respectively. This service currently stores neither file metadata nor email delivery history. Integration/outbox delivery is a follow-up; see DESIGN.md.

## Run locally

Generate `.env` with `node scripts/setup-env.mjs --pg-password <password>` (or copy `.env.example`): `ACCESS_TOKEN_SECRET` must equal Identity Service's `AUTH_ACCESS_TOKEN_SECRET`; `IDENTITY_INTERNAL_URL` (default `http://127.0.0.1:8081`) and `INTERNAL_SERVICE_KEY` enable the staff-role check and emails. The database is created if missing and migrations run on startup. `scripts/start-backend.ps1` builds and starts Identity + Event together.

```powershell
Set-Location "D:\PTIT\DoAnTotNghiep\Code\Event Service"
Copy-Item .env.example .env
# Set database password and token secret in .env
cargo run
```

Default address is `http://127.0.0.1:8083`; `GET /health` is public. Protected endpoints need an access token issued by Identity Service. Event Service verifies signature, issuer, audience, expiry and `typ=access`, then takes the user ID, roles and permissions from the signed token – it does not call Identity on every request and never trusts role names supplied in the request body. Ownership of data (manager, member, assignee, customer) is always checked in Event Service.

Run the offline test suite with `cargo test --offline`; format/check with `cargo fmt --all -- --check` and `cargo check --offline`. Application use cases depend on the repository port, so the unit suite needs no PostgreSQL. To verify migrations and persisted workflow behavior, configure a real `DATABASE_URL`; that integration run is separate from the unit suite.

## API and design references

API paths, roles, sample JSON input/output and the ERD/data dictionary are in [DESIGN.md](DESIGN.md). Automated cases and the live PostgreSQL test checklist are in [TESTCASES.md](TESTCASES.md).

## Known integration boundary

User and customer IDs (`requester_user_id`, `customer_id`, `received_by`, `event_manager_id`…) are Identity Service user UUIDs stored as logical references without cross-database foreign keys. Identity exposes a service-authenticated directory (`GET /internal/directory`, header `x-internal-service-key`); Event uses it through `identity_client.rs` to verify that the assigned Event Manager holds the `event_manager` role (UC-07). Task assignment (UC-10) does not yet run the same check for `event_staff` – planned for the Phase 3 tasks.
