# ReachInbox Full-Stack Email Job Scheduler

A production-grade, distributed Email Job Scheduler built with React, TypeScript, Tailwind CSS, Node.js, Express, PostgreSQL, Prisma, BullMQ, Redis, Ethereal SMTP, Elasticsearch, Google OAuth 2.0, Slack OAuth 2.0, Bull Board, and Docker.

---

## 1. Architecture Overview

```mermaid
flowchart LR
    U["User Browser (React + Tailwind)"] -->|"Google OAuth / Cookies"| API["Express API (apps/backend)"]
    U -->|"Protected Session"| BB["Bull Board (/admin/queues)"]
    API -->|"Transactions + Source of Truth"| PG[("PostgreSQL (Prisma)")]
    API -->|"Delayed Jobs (jobId=email_uuid)"| R[("Redis (AOF Persistent)")]
    API -->|"Search & Filters (with DB Fallback)"| ES[("Elasticsearch 8")]
    W["BullMQ Worker Process"] -->|"Consume Delayed Jobs"| R
    W -->|"Atomic Lua: Hourly Limit + Min Delay"| R
    W -->|"Update Status & Events"| PG
    W -->|"Index Docs / Retry Outbox"| ES
    W -->|"Send Mail + Preview URL"| SMTP["Ethereal SMTP (Nodemailer)"]
    W -->|"Rate-Limit Alert (Idempotent)"| SLACK["Slack Web API"]
```

---

## 2. Folder Structure

```text
reachinbox-email-scheduler/
├── apps/
│   ├── backend/
│   │   ├── prisma/
│   │   │   ├── migrations/
│   │   │   │   └── 20261210000000_init/migration.sql
│   │   │   └── schema.prisma
│   │   ├── src/
│   │   │   ├── bullboard/       # Protected Bull Board UI router
│   │   │   ├── config/          # Zod env validation, logger, Prisma, Redis, ES
│   │   │   ├── controllers/     # Auth, Sender, Email/Upload, Slack handlers
│   │   │   ├── middleware/      # JWT auth, Bull Board guard, rate limiter, errors
│   │   │   ├── queues/          # BullMQ queue & deterministic job IDs
│   │   │   ├── routes/          # Express API router
│   │   │   ├── services/        # Google OAuth, Slack, SMTP, ES, Rate Limit, Email
│   │   │   ├── utils/           # AES-256-GCM encryption, HMAC OAuth state, errors
│   │   │   ├── workers/         # BullMQ worker entry & testable job processor
│   │   │   ├── app.ts
│   │   │   └── server.ts
│   │   ├── tests/               # Unit & integration tests (Vitest + Supertest)
│   │   └── Dockerfile
│   └── frontend/
│       ├── src/
│       │   ├── api/             # Typed fetch client
│       │   └── components/      # Header, Login, Compose, Tables, Details, Senders
│       ├── nginx.conf
│       └── Dockerfile
├── packages/
│   └── shared/                  # Shared DTOs, Zod schemas, CSV/TXT parser, constants
├── .env.example
├── docker-compose.yml
├── package.json
└── tsconfig.base.json
```

---

## 3. Prerequisites

- **Node.js** >= 20 (tested on Node v24.18.0) and **npm** >= 10
- **Docker** & **Docker Compose** (for PostgreSQL 16, Redis 7, Elasticsearch 8, or full containerized stack)
- **Google Cloud OAuth 2.0 Client** (Client ID + Client Secret)
- **Ethereal Email Account** (`https://ethereal.email/create`)
- **Slack App** (`https://api.slack.com/apps`) with OAuth 2.0 Bot Token Scopes

---

## 4. Environment Configuration & External Setup

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
# Windows PowerShell
Copy-Item .env.example .env
   ```
2. Generate strong secrets for `JWT_SECRET` and `ENCRYPTION_KEY` (at least 32 characters; 64 hex characters recommended):
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. **Google OAuth Setup**:
   - Open [Google Cloud Console](https://console.cloud.google.com/apis/credentials).
   - Create an **OAuth 2.0 Client ID** (Web application).
   - Add Authorized Redirect URI: `http://localhost:4000/api/auth/google/callback` (or `http://localhost:5173/api/auth/google/callback` if proxying through Vite/Nginx).
   - Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` in `.env`.
4. **Ethereal Email Setup**:
   - Visit [Ethereal Email](https://ethereal.email/create) to generate test SMTP credentials.
   - Set `ETHEREAL_SMTP_HOST=smtp.ethereal.email`, `ETHEREAL_SMTP_PORT=587`, `ETHEREAL_SMTP_USER`, and `ETHEREAL_SMTP_PASS` in `.env`.
   - Additional senders with custom SMTP credentials can also be added from the **Senders** modal in the dashboard.
5. **Slack OAuth Setup**:
   - Create an app at [Slack API Apps](https://api.slack.com/apps).
   - Under **OAuth & Permissions**, add Redirect URL: `http://localhost:4000/api/slack/callback` (or your proxied URL).
   - Add Bot Token Scopes: `chat:write`, `channels:read`, `groups:read`, `incoming-webhook`.
   - Set `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_REDIRECT_URI`, and `SLACK_DEFAULT_CHANNEL` in `.env`.
6. **Elasticsearch Setup**:
   - Handled automatically via Docker Compose (`elasticsearch:8.17.0` single-node).
   - On API/Worker startup, `ensureEmailIndex()` automatically creates the `reachinbox_emails` index mapping if missing.

---

## 5. Running the Application

### Option A: Full Docker Compose Stack (Recommended)
```bash
docker compose up --build -d
```
- Frontend Dashboard: `http://localhost:5173`
- Backend API: `http://localhost:4000/api/health`
- Bull Board (Authenticated): `http://localhost:5173/admin/queues` or `http://localhost:4000/admin/queues`

### Option B: Local Development (Infra in Docker, Apps in Node)
1. Start Postgres, Redis, and Elasticsearch:
   ```bash
   docker compose up -d postgres redis elasticsearch
   ```
2. Install dependencies and build shared package:
   ```bash
   npm install
   npm run build:shared
   ```
3. Generate Prisma Client & run database migrations:
   ```bash
   npm run prisma:generate
   npm run prisma:migrate
   ```
4. Start API server, BullMQ worker, and React frontend in separate terminals:
   ```bash
   npm run dev:backend
   npm run dev:worker
   npm run dev:frontend
   ```

---

## 6. Key API Endpoints

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Database, Redis, Elasticsearch health check |
| `GET` | `/api/auth/google` | Public | Initiates Google OAuth 2.0 with HMAC-signed state |
| `GET` | `/api/auth/google/callback` | Public | Exchanges code, upserts user & default sender, sets HTTP-only JWT cookie |
| `GET` | `/api/auth/me` | Protected | Current user profile & worker defaults |
| `POST` | `/api/auth/logout` | Public | Clears auth cookie |
| `GET` | `/api/senders` | Protected | Lists active senders for tenant |
| `POST` | `/api/senders` | Protected | Creates a sender (encrypts SMTP password via AES-256-GCM) |
| `DELETE` | `/api/senders/:id` | Protected | Deactivates a sender |
| `POST` | `/api/uploads/parse` | Protected | Parses `.csv`/`.txt` upload, validates syntax, deduplicates, returns preview |
| `POST` | `/api/emails/schedule` | Protected | Persists campaign/emails in DB transaction, enqueues BullMQ delayed jobs |
| `GET` | `/api/emails` | Protected | Searches/filters scheduled, sent, or failed emails via Elasticsearch (DB fallback) |
| `GET` | `/api/emails/stats` | Protected | Aggregate counts (`scheduled`, `rescheduled`, `sent`, `failed`) |
| `GET` | `/api/emails/:id` | Protected | Full email details, Ethereal preview URL, and `email_events` timeline |
| `GET` | `/api/campaigns` | Protected | Lists user's campaigns |
| `PATCH` | `/api/campaigns/:id/status` | Protected | Pauses, resumes, or cancels a campaign |
| `GET` | `/api/slack/status` | Protected | Checks Slack workspace connection status |
| `GET` | `/api/slack/connect` | Protected | Returns Slack OAuth v2 authorization URL |
| `GET` | `/api/slack/callback` | Public (Signed State) | Exchanges Slack code, encrypts bot token at rest |
| `POST` | `/api/slack/disconnect` | Protected | Revokes token via Slack API and marks disconnected |
| `GET` | `/admin/queues` | Protected | Bull Board queue monitoring dashboard |

---

## 7. Distributed Algorithms, Persistence & Trade-offs

### Combined Atomic Rate-Limit & Minimum-Delay Algorithm (`acquireSendSlot`)
Every send executes a **single atomic Redis Lua script** (`apps/backend/src/services/rateLimitService.ts`) keyed per sender:
1. **Hourly Limit Check** (`ratelimit:hourly:sender:<senderId>:<utcHourStartMs>`):
   - Reads the current count for the UTC hour window.
   - If `currentCount >= hourlyLimit`, returns `HOURLY_LIMIT` without modifying any counters.
   - The worker computes an ordered slot in the next hour window via an atomic sequence counter (`ratelimit:reschedule_seq:sender:<senderId>:<nextHourMs>`), cascading across subsequent hours if overflow exceeds `hourlyLimit`, updates Postgres to `RESCHEDULED`, sends an idempotent Slack alert, and moves the job in BullMQ using `job.moveToDelayed(rescheduleAtMs, token)` + `throw new DelayedError()`.
2. **Minimum Send Delay Check** (`ratelimit:delay:sender:<senderId>`):
   - Stores `nextAllowedAtMs`. If `nowMs < nextAllowedAtMs`, returns `MIN_DELAY` without consuming an hourly slot. The worker defers the job via `moveToDelayed(nextAllowedAtMs + jitter)` so worker concurrency is never blocked by `sleep()`.
3. **Atomic Slot Claim**:
   - Only when both checks pass does the Lua script execute `INCR` on the hourly counter and set `nextAllowedAtMs = nowMs + minDelayMs`.

### Persistence, Restart Recovery & Idempotency
- **No Cron**: All future sends use BullMQ native delayed jobs stored in Redis (`appendonly yes` AOF persistence).
- **Restart Safety**: On worker startup, existing delayed/queued jobs in Redis are preserved untouched. Only orphaned `PENDING` DB rows (where a crash occurred between Postgres commit and `emailQueue.addBulk`) are safely recovered using deterministic job IDs (`email_<uuid>`).
- **Multi-Layer Idempotency**:
  - Campaign submission uses unique `(user_id, idempotency_key)` in PostgreSQL.
  - Each `ScheduledEmail` has a deterministic `bullmqJobId` (`email_<uuid>`), and `processEmailJob` verifies `status !== 'SENT'` and claims `PROCESSING` atomically before invoking SMTP.
  - Slack rate-limit alerts use both Redis `SET ... NX` and `rate_limit_records.slack_notified_at IS NULL` to guarantee at most one alert per sender per hour window.
- **Elasticsearch Resilience**: PostgreSQL remains the source of truth. Failed Elasticsearch writes are queued in `elastic_outbox` and retried automatically by the worker; search queries transparently fall back to PostgreSQL if Elasticsearch is temporarily unreachable.

### Scaling Considerations & Trade-offs
- **Staggered Enqueuing**: Bulk scheduling staggers initial BullMQ delays (`startTime + i * delayBetweenEmailsMs`) and submits in chunks of 200 jobs via `emailQueue.addBulk`, avoiding memory spikes or Redis blocking.
- **Bottlenecks & Trade-offs**:
  - Choosing `moveToDelayed` over in-worker `sleep()` keeps BullMQ concurrency slots free for other senders, at the cost of small Redis sorted-set re-insertions when multiple campaigns contend on the same sender.
  - Ethereal SMTP enforces external connection/rate limits; pooling (`maxConnections: 5`) and `MIN_DELAY_BETWEEN_EMAILS_MS` mitigate SMTP throttling, while exponential backoff (`EMAIL_MAX_ATTEMPTS=3`) handles transient failures.
  - Note: Throughput benchmarks under live 1,000+ load depend on external Ethereal SMTP latency and configured `MIN_DELAY_BETWEEN_EMAILS_MS`.

---

## 8. Testing

The project has been verified successfully across all three workspaces.

### Verified Results

| Check | Result |
|---|---|
| Production build (`npm run build`) | Passed |
| TypeScript checks (`npm run typecheck`) | Passed |
| Shared package tests | 2 passed |
| Backend tests | 14 passed |
| Frontend tests | 2 passed |
| **Total automated tests** | **18 passed** |

### Run All Checks

```bash
npm run build
npm run typecheck
npm test
```

### Individual Package Tests

```bash
npm --workspace=packages/shared run test
npm --workspace=apps/backend run test
npm --workspace=apps/frontend run test
```
```

### Reproducible Server Restart Recovery Verification
Automated test: `apps/backend/tests/restartRecovery.test.ts`.
Manual verification with Docker:
1. Schedule 5 emails with `startTime` 2 minutes in the future.
2. Verify they appear in **Scheduled Emails** and in Bull Board (`Delayed` tab).
3. Stop backend and worker: `docker compose stop backend worker`.
4. Start them again: `docker compose start backend worker`.
5. Confirm all 5 jobs remain in Bull Board with original timestamps, execute once at `startTime`, and move to **Sent Emails** with Ethereal preview URLs.

---

## 9. Demo Video Plan (Max 5 Minutes)

1. **0:00 – 0:45 | Google Login & Workspace Overview**: Sign in with Google OAuth; highlight user name, email, avatar in header, Slack connection status, and Bull Board link.
2. **0:45 – 1:45 | CSV Upload & Compose Campaign**: Upload a sample `.csv` with duplicates and an invalid email; show detected count, duplicate/invalid breakdown, recipient preview, sender selection, delay, hourly limit (e.g., set to `3/hr` for demo), and schedule.
3. **1:45 – 2:30 | Scheduled Emails & Bull Board**: Inspect **Scheduled Emails** table and open Bull Board (`/admin/queues`) to show live `Delayed` / `Active` / `Completed` jobs.
4. **2:30 – 3:30 | Server Stop/Restart Recovery**: Stop the worker/backend (`docker compose stop backend worker`), restart them, and verify future jobs survive without duplicates or reset.
5. **3:30 – 4:15 | Ethereal SMTP Delivery & Sent Emails**: Switch to **Sent Emails** tab, open Email Details, and click the Ethereal preview URL to show the real rendered email.
6. **4:15 – 5:00 | **4:15 – 5:00 | Hourly Rate-Limit Rescheduling****: Schedule 5 emails with `hourlyLimit=2`, show 2 `SENT` and 3 `RESCHEDULED` to the next hour window, and display the real Slack notification posted to the connected channel.

---

## 10. GitHub Private Repository & Submission Instructions

1. Create a **private** GitHub repository (e.g. `reachinbox-email-scheduler`) and push this codebase:
   ```bash
   git init
   git add .
   git commit -m "Initial production implementation of ReachInbox Email Scheduler"
   git branch -M main
   git remote add origin <your-private-github-repo-url>
   git push -u origin main
   ```
   *(Verify `.env` is NOT committed — only `.env.example` should be tracked.)*
2. Grant repository read/collaborator access on GitHub (**Settings → Collaborators → Add people**) to:
   - `Mitrajit`
   - `Yadav036`
3. Record your <= 5-minute demo video following Section 9.
4. Submit your private GitHub repository URL and demo video link via the provided ClickUp assignment form.
