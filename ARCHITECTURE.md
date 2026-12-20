# DrivePortz Architecture

This document walks the platform through the standard 12-step high-level design process and records the decisions taken in the evaluation-driven refactor of November 2026 and the Free Beta (`No Payments`) transformation. File paths are relative to the repo root.

## 1. Requirements

**Functional (Free Beta — No Online Payments).** Centralised by `backend/src/config/betaConfig.js` (`BETA_MODE=true`, `PAYMENTS_ENABLED=false`). Three roles, normalised to `USER`, `GARAGE` and `ADMIN` (`backend/src/middleware/auth.js`):

- **Vehicle owners (`USER`)** manage vehicles, QR vehicle passports, service history, Vehicle IQ scores, free insurance/PUC reminders, free resale readiness reports, Premium Report waitlist signups, and ownership transfers. They book garages for free and pay garages directly at the physical garage (`DIRECT_AT_GARAGE`).
- **Garages (`GARAGE`)** manage their profile, service catalogue and availability, accept/complete bookings without commission or online payment collection, issue direct-at-garage service bills (`invoiceNumber`, parts + labour + total cost), and verify customer-submitted odometer readings (appending immutable `verificationHistory` entries).
- **Admins (`ADMIN`)** manage users, garages, Premium Report waitlist entries (`GET /api/admin/resale-waitlist`), pilot operations, and read-only historical financial inspection (historical payments, settlements, reconciliation, risk cases, audit logs). Payment/settlement/refund/dispute/webhook mutations remain locked with `403` during Free Beta.

**Non-functional targets for the pilot**

| Area | Target |
|---|---|
| Availability | 99.5% for the API; payments degrade gracefully when the gateway is down |
| Latency | p95 under 300 ms for reads and under 800 ms for checkout (gateway call excluded) |
| Integrity | No double charge, double refund or double payout. Amounts are always computed server-side |
| Security | OWASP API Top 10 covered; PII visible only to parties with a business relationship |
| Operability | Correlation ids, structured logs, readiness probes, graceful shutdown, CI gates |

## 2. Scale estimates

These are **planning assumptions, not measurements**. Revisit them with real pilot telemetry.

| Metric | Pilot | 12-month target |
|---|---|---|
| Registered users | 1,000 | 100,000 |
| Garages | 50 | 2,000 |
| Daily active users | 200 | 15,000 |
| Peak API requests per second | 5 | 150 (read-heavy, about 9:1) |
| Payments per day | 50 | 5,000 |
| Payments stored after a year | about 20 K | about 2 M documents (about 2 KB each, about 4 GB) |

At 150 requests per second a single MongoDB replica set primary and two to four small Node instances are enough. The design priority is **correctness under concurrency**, not raw throughput. This is why the refactor focused on atomic updates, idempotency and exactly-once side effects before sharding or microservices.

## 3. Major components

```
Browser SPA (React/Vite, Vercel CDN)
   │ HTTPS, JWT bearer
   ▼
Load balancer (Render) ──► N × Node/Express API instances (stateless)
                              │
   ┌──────────────────┼────────────────────┬──────────────────┐
   ▼                  ▼                    ▼                  ▼
   MongoDB replica set    Job worker           Cache provider     External services
   (data, idempotency,    (same process,       (in-memory LRU,    Cashfree (dormant/locked
    rate limits, jobs)     durable queue)       Redis-ready)       in Beta), Groq (AI),
                                                                  Cloudinary, SMTP, FCM
```

Backend layers (`backend/src`):

| Layer | Responsibility | Examples |
|---|---|---|
| `routes/` | Thin HTTP adapters: parse, authorise, delegate, format (0 direct `getDb()` calls) | `routes/resale.js`, `routes/payments.js` |
| `services/` | Domain logic, state machines, and Free Beta flow guards | `services/resaleService.js`, `services/payments/*` |
| `repositories/` | MongoDB data access behind `createRepositories()` | `VehicleRepository.js`, `ResaleWaitlistRepository.js`, `FinancialGovernanceRepository.js` |
| `config/` | Environment validation and Free Beta flags/guards | `betaConfig.js`, `envValidator.js` |
| `security/` | Cross-cutting policy | `vehicleAccess.js`, `httpHardening.js`, `paymentAuthorization.js` |
| `infrastructure/` | Technical capabilities behind interfaces | cache, job queue, event bus, resilient HTTP, rate limiting |
| `core/` | Shared primitives | constants, typed errors, pagination, transactions, text |
| `models/` | Collection schemas, index definitions, and waitlist domain model | `CoreIndexes.js`, `ResaleWaitlist.js`, `Payment.js` |

## 4. Data flow: Free Beta service flow vs. dormant payment architecture

**Active Free Beta Flow (No Online Payments)**

1. **Free Garage Booking:** Customer submits booking request (`POST /api/bookings`); garage accepts/updates status via `bookingStateMachine` (`bookings` collection) with no checkout session, commission, or online payment status coupling.
2. **Service Completion & Direct Billing:** `serviceCompletionService` records parts/labour costs, generates `invoiceNumber`, stores service photos, updates `invoices` with `paymentMode: 'DIRECT_AT_GARAGE'`, and does not create `payments` or auto-mark invoices `PAID` / `UNPAID`.
3. **Garage Odometer Verification:** Verified garage confirms odometer reading (`POST /api/garage/verify/:service_id`), recording `submittedOdometerKm`, `verifiedOdometerKm`, `verificationStatus`, `verifiedGarageId`, `verifiedAt`, and an immutable `verificationHistory` entry while preventing cross-garage overwrite or customer self-verification.
4. **Vehicle IQ Score & Resale Waitlist:** `vehicleHealthService` computes trust scores from verified/recent/regular records and insurance status alongside a non-diagnosis disclaimer; `POST /api/resale/waitlist` validates/normalises payloads before touching the DB (returning `400` deterministically on invalid input), rate-limits submissions (`limiters.resaleWaitlist`), and deduplicates on `(email, vehicleId)` in `resale_waitlist`.

**Dormant Payment & Settlement Architecture (Disabled during Free Beta)**

All online payment (`POST /api/payments/create-order`, `verify`, `/:id/refund`, `cashfree-webhook`), settlement (`POST /api/garage/settlements/request`, admin `approve`/`second-approve`/`reject`/`hold`/`process`/`retry`), payout profile (`PUT /api/garage/payout-profile`), dispute creation (`POST /api/disputes`), and manual reconciliation (`POST /api/admin/reconciliation/run`) endpoints are fail-closed on the backend via `requirePaymentsEnabled` / `requireSettlementsEnabled` middleware and service assertions (`assertPaymentsEnabled` / `assertSettlementsEnabled`), returning `403` (`PAYMENTS_DISABLED_IN_BETA` or `SETTLEMENTS_DISABLED_IN_BETA`) without mutating state or calling Cashfree. When monetisation is enabled (`BETA_MODE=false`, `PAYMENTS_ENABLED=true`):

1. `POST /api/payments/create-order` passes through rate limiting and idempotency reservation to `paymentOrderService`, computes totals server-side, creates a gateway order via `PaymentGateway`, and stores a payment attempt.
2. `POST /api/payments/verify` and the HMAC-signed `cashfree-webhook` both invoke `paymentCaptureService.capturePayment` with atomic compare-and-swap transitions (`CAPTURED`), transactional service/invoice updates, unique-indexed `paymentId` earnings writes, and durable `payment.captured` notifications.
3. Refunds reserve `pendingRefundAmount` atomically before gateway dispatch, and settlements claim `APPROVED → PROCESSING` via `settlementStateMachine` compare-and-swap.

## 5. Database

**Choice.** MongoDB with the native driver, Atlas or a replica set in production.

- **Why:** documents fit the heterogeneous vehicle and service records; there is mature Atlas tooling; the team was already on it.
- **What we gave up:** SQL's relational constraints. They are compensated by unique and partial indexes, compare-and-swap updates and the integrity scanner.

**Indexes**

- Financial collections: `models/Payment.js`, `Earnings.js`, and historical ledgers are preserved read-only during Free Beta (zero destructive collection drops).
- Waitlist collection: `resale_waitlist` enforces unique `(email, vehicleId)`, `(userId, createdAt)`, and `(createdAt)` indexes via `ResaleWaitlist.ensureResaleWaitlistIndexes`.
- Core collections were previously unindexed; `models/CoreIndexes.js` now covers them:
  - unique `users.email`;
  - `garages.ownerUserId`;
  - per-owner and per-garage listings on `vehicles`, `bookings`, `services` and `notifications`.

**Transactions.** `core/transaction.js` runs multi-document units of work in a real transaction when the deployment supports it (replica set or Atlas). Standalone mongod, used in local development and CI, cannot run transactions. There, safety comes from the compare-and-swap filters and unique indexes, which are what the concurrency tests exercise.

**Read scaling.** `MONGO_READ_PREFERENCE` (default `primary`) can route reads to secondaries, for example `secondaryPreferred` for reporting. Money paths use `findOneAndUpdate` or transactions, which always run on the primary, so they are unaffected.

## 6. Cache

`infrastructure/cache/cache.js` defines a `CacheProvider` interface with get, set, delete, invalidatePrefix, clear and a read-through `wrap` helper. `MemoryCacheProvider` is an LRU+TTL implementation.

- **What is cached:** the public marketplace listing (garage profiles and service catalogues) for 2 minutes. Live fields (open/closed status, active booking counts) are computed per request.
- **Invalidation:** any successful write on the garage and admin routers invalidates the prefix (`invalidateCacheOnWrite`).
- **Values are plain data** (no `ObjectId` instances), so a Redis provider can replace the memory provider by implementing the same interface (Open/Closed).
- **Deliberately not cached:** anything financial or per-user authorisation-sensitive.

## 7. Load balancing and horizontal scale

API instances are **stateless**, so any instance can serve any request:

- Sessions are JWTs, re-validated against the user document on every request, which allows instant revocation through `tokenVersion`.
- **Rate limits** use `MongoRateLimitStore`, shared by all instances. The default in-memory store would multiply every limit by the instance count.
- **Idempotency keys, job leases and job-registry locks** live in MongoDB.
- Uploads go to Cloudinary in production; local disk is a development fallback only.

Other settings:

- `trust proxy` is set to one hop in production, so per-client limits see the real client IP rather than the load balancer's.
- Render health checks use `/api/health/ready`, and `/api/status` reports the database state and each dependency's circuit-breaker state.

## 8. Messaging

`infrastructure/messaging` provides two pieces:

- **`eventBus`** (Observer pattern). Domain events (`payment.captured`, `refund.initiated`, and so on) decouple producers from side effects. A failing subscriber is isolated and cannot fail the producer.
- **`jobQueue`**, a durable MongoDB-backed queue.
  - **Delivery:** at-least-once, with jobs claimed through an atomic `findOneAndUpdate` lease.
  - **Retries:** exponential backoff, with a dead-letter state after 6 attempts.
  - **Deduplication:** `dedupeKey` makes enqueueing idempotent, so verify and the webhook for the same capture produce one notification.
  - **Worker:** each instance runs a worker; set `JOB_WORKER_ENABLED=false` to dedicate instances.

**Why MongoDB and not Kafka, RabbitMQ or SQS:** this volume needs no new infrastructure, and the queue has the same durability as the system of record. The `enqueue`/`JobWorker` interface can be re-implemented on SQS without changing producers.

## 9. Failure handling

| Failure | Handling |
|---|---|
| Gateway slow or down | Every outbound call has a timeout (`resilientHttp`); a per-dependency circuit breaker fails fast; only GETs are auto-retried |
| Duplicate request or double click | Idempotency key reserved atomically; replay returns the stored response; concurrent duplicates get a 409 |
| Verify and webhook race | Compare-and-swap capture; webhook event deduplication with a deterministic event id |
| Concurrent refunds or payouts | Atomic reservation and state-machine compare-and-swap; the loser gets a 409 |
| Side-effect failure (push or email) | Durable job with retries and dead-letter; never blocks or fails the payment |
| Instance crash mid-job | Lease expires and another instance retries the job |
| Deploy or SIGTERM | Graceful shutdown: stop accepting connections, drain in-flight requests and the job batch, close Mongo, force-exit after 15 s |
| Database unreachable at boot | Fail fast in every environment; the local fallback is opt-in for development only (`MONGO_ALLOW_LOCAL_FALLBACK=true`) |
| Unexpected exception | Central error middleware returns a JSON error with a `requestId`, no stack traces, and logs the details |

## 10. Security

- **Authentication**
  - Algorithm-pinned HS256 JWTs carrying a `tokenVersion`; a password reset or "log out everywhere" revokes every session.
  - The long-lived session lives in an **httpOnly cookie** (`dp_session`, Path `/api`) that scripts cannot read. The SPA keeps only a 15-minute access token in memory, refreshed via `GET /api/auth/session`; an access token cannot refresh itself. No credential is stored in localStorage.
  - CSRF: cookie-authenticated mutations must send `X-Requested-With` (a custom header forces a CORS preflight, which the origin allowlist rejects for foreign sites), plus SameSite cookies. See `PRODUCTION_DEPLOYMENT.md` → "Session cookies" for the same-site API domain.
  - bcrypt password hashing and a password policy.
  - OTPs come from `crypto.randomInt`, are stored as HMAC hashes, and the attempt limit applies on every OTP-checking path.
  - Login, signup, OTP and Google sign-in responses do not reveal whether an account exists.
  - Google sign-in requires `email_verified` and a trusted issuer.
- **Authorisation**
  - Role checks combine with resource policies: `security/vehicleAccess.js` and `paymentAuthorization.js`.
  - A garage cannot complete another garage's booking.
  - Settlement mutations require granular permissions and idempotency keys.
- **Input handling**
  - Global MongoDB operator stripping.
  - Escaped and bounded search regexes.
  - A 1 MB default body limit (12 MB only on AI and media routes).
  - Uploads must pass a type allowlist and a **magic-byte check**, with the file extension derived from the validated type.
- **Transport and headers:** a strict CORS allowlist, nosniff, `frame-ancestors 'none'`, CSP, HSTS in production, and `/uploads` served with `sandbox`.
- **Abuse protection:** distributed rate limits on authentication, payments, refunds, disputes, settlements, AI, feedback, payment verification, and `resale-waitlist` (`limiters.resaleWaitlist`).
- **Beta payment enforcement:** backend-enforced `403` locks on all payment, webhook, refund, settlement, payout-profile, dispute, and reconciliation mutations (`config/betaConfig.js`), never relying on frontend hiding alone.
- **Supply chain:** `scripts/supply-chain-guard.mjs` runs before `npm ci` in every CI job. It fails on the injected-loader signatures found in October 2026, on whitespace-padded overlong lines, and on npm scripts that execute unreviewed files.

## 11. Bottlenecks

**Fixed in this refactor**

- Unindexed core collections.
- Admin KPI endpoints that loaded whole collections into memory: payments, earnings and settlements are now aggregations.
- Unbounded lists, now paginated: vehicles, payment history, bookings and the marketplace.
- Notifications sent synchronously on the request path.
- Missing gateway timeouts.
- Rate limiting that was per-instance only.

**Fixed in the third pass**

- All nine large route files (`admin`, `garages`, `services`, `invoices`, `earnings`, `bookings`, `disputes`, `ownership`, `passport`) are thin adapters over services and repositories, with zero direct collection calls.
- Explicit state machines now cover bookings (`services/bookings/bookingStateMachine.js`) and ownership transfers (`services/ownership/transferStateMachine.js`), alongside settlements and disputes. All of them use compare-and-swap transitions.
- Settlement requests lock exact earnings rows atomically (no double payout or over-locking), and booking capacity is enforced under a per-garage lease.
- The public vehicle passport (JSON and PDF) exposes only an allow-list of fields.
- A browser end-to-end journey (`frontend/tests/e2e`) runs in CI against a real backend, using the mock payment gateway.

**Fixed in the second pass**

- Every admin KPI summary is now an aggregation (`core/aggregation.js`).
- Garage ratings are an aggregation, and review lists are paginated.
- The financial integrity scan streams through a cursor with batched invoice lookups (it was N+1) and writes issues with a single `bulkWrite`.
- The SPA entry chunk is 193 kB, down from 2,119 kB.
- `requireAuth` reads the user through a 30-second read-through cache, removing the hottest query. Code paths that change a user's role, `tokenVersion` or disabled flag call `invalidateAuthUser`; other instances converge within the TTL.

**Fixed in the fourth pass (November 2026)**

- `settlementEligibilityService` and `settlementForecastService` now route all queries through `SettlementRepository` and `EarningsRepository` with zero direct collection calls.
- Vehicle service history (`GET /api/services/:vehicle_id`) now enforces cursor and header-based pagination using the standard `X-Total-Count`, `X-Page`, `X-Limit`, and `X-Total-Pages` response headers.
- `RedisCacheProvider` implements the `CacheProvider` interface in `infrastructure/cache/cache.js`, enabling distributed multi-instance cache invalidation and graceful fallback.

**Fixed in the fifth pass (Free Beta Transformation & Full Route DIP Migration)**

- All 39 route modules in `backend/src/routes/*.js` now delegate to injected domain services and repositories (`ResaleWaitlistRepository`, `FinancialGovernanceRepository`, `VehicleRepository`, etc.), eliminating all direct `getDb()` calls from HTTP adapters (`0 / 39` routes call `getDb()`).
- Free Beta enforcement (`BETA_MODE=true`, `PAYMENTS_ENABLED=false`) disables online collection/settlements backend-first while preserving historical `GET` ledgers, introducing `POST /api/resale/waitlist` pre-DB validation + rate limiting, hardening garage odometer verification history, and cleaning payment UI/SDK paths from the SPA.

**Known and next**

1. The `vendor-three` chunk (688 kB) loads only with the landing-page hero.
2. Per-user admin detail listing can receive cursor pagination as account volumes reach 100k+.

## 12. Trade-offs

| Decision | Benefit | Cost or risk |
|---|---|---|
| Modular monolith instead of microservices | One deploy, simple transactions, low operational load for a small team | Must keep module boundaries disciplined (`core`/`infrastructure`/`services`) |
| MongoDB queue instead of a broker | Zero new infrastructure; durability matches the database | Polling latency (2 s); throughput capped around hundreds of jobs per second |
| In-memory cache instead of Redis | No new dependency | Per-instance staleness up to the TTL; mitigated by caching only public listings |
| Compare-and-swap plus unique indexes as the baseline, transactions where available | Correct on standalone and replica-set deployments | Multi-collection updates are not atomic on standalone (development and CI only) |
| Headers-based pagination | Backward-compatible response bodies | Clients must read `X-Total-Count` to page |
| Garage vehicle visibility limited to business relationships | Closes a PII leak | Walk-in customers need an exact-plate lookup and owner confirmation before records are verified |
| Settlement mutations require idempotency keys | Exactly-once payouts | Clients must generate keys; old clients get a 400 |
| Lock payments/settlements in `betaConfig` while preserving ledgers | Zero accidental collections during Free Beta; zero loss of historical financial data | Requires toggling `BETA_MODE=false` + `PAYMENTS_ENABLED=true` and Cashfree keys when exiting beta |
