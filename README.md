# ProjectSpark

Course/project marketplace with ML-assisted price estimation, WhatsApp-based
ordering, and delivery tracking. Three deployable units plus a reverse proxy:

- **Backend** — FastAPI + MongoDB (with a JSON-file mock fallback for dev/test)
- **Customer portal** — React 19 + Vite (students request and track projects)
- **Admin portal** — React 19 + Vite (pricing, curriculum, delivery operations)
- **nginx** — production reverse proxy tying all three together

## Architecture

```
                      ┌────────────────────────────┐
        browser  ───▶ │  nginx (nginx/nginx.conf)  │  :80
                      └───────┬───────────┬────────┘
                              │           │
                  /, /api/*   │           │  /admin/*
              ┌───────────────┘           └───────────────┐
              ▼                                           ▼
   ┌────────────────────┐                      ┌────────────────────┐
   │ frontend-customer  │                      │  frontend-admin    │
   │ (React SPA, nginx) │                      │ (React SPA, nginx) │
   └─────────┬──────────┘                      └─────────┬──────────┘
             │                 /api/*                     │
             └──────────────┬─────────────────────────────┘
                            ▼
                 ┌──────────────────────┐      ┌──────────────┐
                 │  backend (FastAPI)   │ ───▶ │   MongoDB    │
                 │  gunicorn + uvicorn  │      │  (or JSON    │
                 │  :8000               │      │   mock file) │
                 └──────────────────────┘      └──────────────┘
```

Backend layout (`backend/`):

- `app/main.py` — app factory, JSON logging, security headers, rate limiting, Prometheus metrics, lifespan startup/shutdown
- `app/api/routes.py` — HTTP endpoints (mounted at `/api` and `/api/v1`)
- `app/core/` — settings (`config.py`), password hashing (`security.py`), DI (`dependencies.py`), request context (`context.py`)
- `app/services/` — business logic split by domain: `auth.py` (signup/login/sessions/tokens lifecycle), `requests.py` (order state machine), `catalog.py`, `notifications.py`, `pricing.py`, `enterprise.py` (JWT/audit/system); `services.py` re-exports them for backwards compatibility
- `app/db/repositories.py` — repository layer over Mongo or the mock store
- `app/schemas.py` — pydantic request validation
- `database.py` — Mongo connection with automatic fallback to `mock_db.json`
- `ml_estimator.py` — pure-Python RandomForest price estimator (no native deps)

## Quickstart (local development)

Prerequisites: Python 3.12+, Node 20+. MongoDB optional (falls back to a JSON
file store automatically, or force it with `FORCE_MOCK_DB=true`).

```bash
# Backend  → http://localhost:8000/api/health  (docs at /docs)
cd backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env                                 # edit values as needed
python main.py

# Customer portal → http://localhost:5173
cd frontend-customer
npm ci && npm run dev

# Admin portal → http://localhost:5174/admin/  (note the base path)
cd frontend-admin
npm ci && npm run dev
```

A default admin is seeded on startup using `ADMIN_EMAIL` / `ADMIN_DEFAULT_PASSWORD`.
Without SMTP credentials, outgoing emails (including password-reset codes) are
written to `backend/simulated_emails.log`.

## Docker deployment

Prerequisites: Docker with Compose v2.

```bash
cp backend/.env.example backend/.env
# REQUIRED for the production profile: set JWT_SECRET (>= 32 chars) and
# ADMIN_DEFAULT_PASSWORD in backend/.env — startup validation fails without them.
docker compose up --build
```

| URL | Target |
|---|---|
| `http://localhost/` | Customer portal |
| `http://localhost/admin/` | Admin portal |
| `http://localhost/api/health` | Backend via proxy |
| `http://localhost:5173` / `:5174` | Direct container access (dev convenience) |
| `127.0.0.1:27017` | MongoDB (loopback-only by default) |

Compose sets `APP_ENV=production`, which enforces secret-strength validation at
startup (see `backend/app/core/config.py`).

## Environment variables

Backend (`backend/.env`):

| Variable | Default | Notes |
|---|---|---|
| `APP_ENV` / `ENVIRONMENT` | `development` | `production` enables strict validation |
| `JWT_SECRET` | *(empty)* | **Required in production, min 32 chars** |
| `ADMIN_EMAIL` / `ADMIN_DEFAULT_PASSWORD` | `admin@platform.com` / `change-me-in-production` | Seed admin; password must be changed in production |
| `MONGO_URI` / `MONGO_DB_NAME` | `mongodb://mongodb:27017` | Falls back to JSON mock if unreachable |
| `FORCE_MOCK_DB` | `false` | Skip Mongo entirely (tests) |
| `MONGO_MAX_POOL_SIZE` / `MONGO_MIN_POOL_SIZE` / `MONGO_SERVER_SELECTION_TIMEOUT_MS` | `50` / `0` / `2000` | Pool tuning |
| `CORS_ORIGINS` | localhost list | Comma-separated; wildcards rejected in production |
| `TRUSTED_PROXIES` | *(empty)* | Proxy IPs/CIDRs whose `X-Forwarded-For` is trusted for client-IP resolution (rate limiting, audit). Compose sets it to the Docker-internal range |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | *(empty)* | Leave empty to disable OAuth |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` | gmail / 587 / *(empty)* | Empty → emails logged to file |
| `EMAIL_LOG_FILE` | `./simulated_emails.log` | Simulated mailbox |
| `PASSWORD_HASH_ITERATIONS` | `310000` | PBKDF2 cost |
| `LOG_LEVEL` | `INFO` | Root logger level |

Frontends: `VITE_API_BASE` (build arg; `/api` under the proxy, `http://localhost:8000/api` for dev).
The customer portal also takes `VITE_WHATSAPP_NUMBER` (business WhatsApp number,
digits only, international format) for the order click-to-chat link. It is
public configuration, not a secret — set the real number in the deployment env.

## Order flow (no online payments)

There is no payment gateway anywhere in the platform. The customer flow is:

1. Customer logs in, browses projects, enters requirements, and clicks
   **Place Order & Continue to WhatsApp**.
2. The backend authenticates the customer, validates the payload, and persists
   the request in MongoDB (`requests` collection, status `requested`,
   `payment_status: unverified`).
3. Only after the backend returns the new request ID does the customer portal
   open a WhatsApp click-to-chat link (`https://wa.me/<VITE_WHATSAPP_NUMBER>`)
   with a pre-filled order message (order ID, project, requirements, customer
   name/email — never tokens or credentials). If order creation fails, no
   WhatsApp redirect happens.
4. Price, payment, and delivery are negotiated manually in WhatsApp. The admin
   marks payment as verified (`POST /requests/{id}/verify-payment`, optionally
   recording the agreed price) only after the money actually arrives, then
   starts and delivers the project.

## API overview

Base: `/api` (alias `/api/v1`). Responses use an envelope: `{success, message, data, ...}`.

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /health` `/live` `/ready` | public | Probes |
| `GET /metrics` | public | Prometheus text format |
| `POST /auth/signup` `/auth/login` | public | Email/password auth |
| `POST /auth/refresh` | refresh token | Rotating token pair (reuse ⇒ session revoked) |
| `POST /auth/forgot-password` `/auth/reset-password` | public | 6-digit code flow (15 min, 5 attempts) |
| `GET /auth/oauth/login` `GET /auth/callback` | public | Google OAuth with single-use state |
| `GET /auth/session` `/auth/me` `POST /auth/logout` | user | Session management |
| `GET/POST /courses` `DELETE /courses/{id}` | GET public / write admin | Catalog |
| `GET/POST /projects` `DELETE /projects/{id}` | GET public / write admin | Project templates (optionally grouped under a course) |
| `POST /projects/upload` | admin | Upload a `.xlsx`/`.csv` project list (multipart `file`); auto-creates missing courses, returns `{imported, skipped, skipped_rows, courses_created}` |
| `POST /estimate` | user | ML price estimate |
| `GET/POST /requests` `GET /requests/{id}` | user (own only) | Orders; state machine `requested → started → delivered` with `payment_status: unverified → verified` |
| `POST /requests/{id}/verify-payment` | admin | Manual payment verification (optionally records the agreed price) |
| `POST /requests/{id}/start` `/deliver` | admin | Begin work (requires verified payment), deliver |
| `DELETE /requests/{id}` | admin | Permanently remove a customer request (e.g. spam/duplicates) |
| `GET /notifications` `POST /notifications/{id}/read` | user (own) / admin | In-app notifications |

Interactive schema: `http://localhost:8000/docs`.

### Uploading a project list (Excel)

Admins can bulk-import project templates with `POST /projects/upload`. The file
must be `.xlsx`, `.xlsm`, or `.csv` with a header row. Column names are matched
flexibly (case-insensitive, underscores/aliases allowed):

| Column (aliases) | Required | Notes |
|---|---|---|
| `Course` (`course name`, `program`) | yes | Matches an existing course by title, or the course is auto-created |
| `Title` (`project`, `project name`, `project title`) | yes | |
| `Description` (`desc`, `details`) | no | Falls back to a short default |
| `Category` | no | Defaults to `General` |
| `Complexity` (`base complexity`) | no | `low` / `medium` / `high`; defaults to `medium` |

Each row becomes a project template grouped under its course. The customer
portal shows these projects in a dropdown after the student selects a course.

## Testing

```bash
cd backend
FORCE_MOCK_DB=true python -m pytest -q     # unit/integration/security suite
python test_api.py                          # live smoke test (needs a running server)
```

The suite covers auth lifecycle, refresh-token rotation/reuse, RBAC, order
state-machine guards, legacy-session compatibility, security headers, metrics,
and rate limiting. Frontend: `npm run lint` + `npm run build` in each app.
CI runs all of the above plus `docker compose build` (`.github/workflows/ci.yml`).

## Security notes

- PBKDF2-SHA256 (310k) password hashing; legacy hashes upgraded transparently at login.
- Custom HS256 JWTs (15-min access, 7-day refresh, server-side session binding,
  rotation with reuse detection). Sessions are revocable; logout is effective immediately.
  A password reset revokes all existing sessions for the account. Sessions are bound
  to the token subject, and access tokens must carry a valid `exp`. When `JWT_SECRET`
  is unset outside production, an ephemeral per-process signing secret is generated
  (never a committed constant), so tokens cannot be forged from source code.
- Strict security headers + CSP on API responses and at the proxy; CORS is an
  allowlist without credentials; tokens live in `sessionStorage` (no cookies ⇒ no CSRF surface).
- Rate limiting: per-IP/path in-app (30/min, 10/min on `/auth/*`) plus nginx zones in production.
  Behind a proxy, set `TRUSTED_PROXIES` so per-IP limits and audit IPs use the real
  client address from `X-Forwarded-For` (trusted only from configured proxy ranges).
- Audit events (actor, action, outcome, IP, request/trace id) are persisted to `audit_events`.
- Reset codes are stored hashed and never logged; in dev they appear only in the gitignored `simulated_emails.log`. In production the plaintext email fallback is disabled — undeliverable mail is dropped with an error instead.
- Regression harness: `backend/test_security_attacks.py` re-runs the exploitation attempts from the security audit (JWT forgery, session fixation, refresh races, IDOR, state-machine bypasses, injection); all must pass.

## Production checklist (external requirements)

1. **TLS** — terminate HTTPS in front of nginx (certificates are not part of this repo); only then is HSTS meaningful.
2. **Secrets** — strong `JWT_SECRET`, changed `ADMIN_DEFAULT_PASSWORD`, SMTP and Google credentials via a secret manager.
3. **MongoDB authentication** — enable `MONGO_INITDB_ROOT_*` and use a credentialed `MONGO_URI`; keep the port loopback-only or private.
4. **CORS_ORIGINS / FRONTEND_*_URL / GOOGLE_REDIRECT_URI** — set to real domains.
5. **Scaling** — move rate limiting/metrics to Redis (or rely on nginx limits) before running multiple backend replicas.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `docker compose config` fails: `backend/.env not found` | Copy `backend/.env.example` → `backend/.env` |
| Backend exits with "JWT_SECRET must be at least 32 characters" | `APP_ENV=production` validation — set real secrets in `backend/.env` |
| Admin portal 404s assets under `/admin/` | Stale build — rebuild (`base: '/admin/'` is set in `frontend-admin/vite.config.js`) |
| A frontend container is unhealthy | Healthchecks probe `:8080/healthz` (both frontends); do not remap the container port without updating compose + root nginx upstream |
| No reset code email | SMTP unset → read `backend/simulated_emails.log` |
| 429 errors in dev | In-app rate limits (30/min, 10/min auth) — wait one minute |
| Data vanished after restart | You are on the JSON mock (`FORCE_MOCK_DB` or unreachable Mongo); check startup logs for "Falling back to mock JSON database" |
