# Deployment runbook

Stack: FastAPI backend + MongoDB (auth + single-node replica set, required for
transactions), two React/Vite portals, nginx reverse proxy.
Domain: `localhost` (HTTP). TLS termination is external — see
`nginx/nginx.production.conf` for the self-termination option.

## Configuration files

| File | Purpose | Committed? |
|---|---|---|
| `backend/.env.example` | template (all backend vars) | yes |
| `backend/.env.development` | host-local dev values | no (gitignored) |
| `backend/.env.production` | **Render production** values (real secrets) — see `deploy/render.md` | no (gitignored) |
| `backend/.env` | the file compose actually reads (local deployment) | no (gitignored) |
| `frontend-*/.env.development` | vite dev (`VITE_API_BASE=http://localhost:8000/api`) | no |
| `frontend-*/.env.production` | prod build (`VITE_API_BASE=/api`) | no |
| `docker-compose.yml` | base stack (production-shaped) | yes |
| `docker-compose.dev.yml` | dev overrides (APP_ENV=development, backend on :8001) | yes |
| `docker-compose.verify.yml` | machine-specific port shifts (27018/9091) + throwaway verify secrets; temporary, not for the repo | local |
| `nginx/nginx.conf` | proxy config used by compose | yes |
| `nginx/nginx.production.conf` | domain/TLS-ready variant | yes |
| `deploy/validate_env.py` | env validation (run in CI or pre-deploy) | yes |
| `deploy/github-secrets.md` | GitHub Secrets manifest + `gh` commands | yes |

Validate any env file before use:

```bash
python deploy/validate_env.py backend/.env.production
python deploy/validate_env.py frontend-admin/.env.production --frontend
```

## Ports on this machine

Host port `27017` is held by a machine-level mongod, and `8000`/`8080`/`3000`/
`9090` belong to an unrelated "showcase" compose project. Therefore:

- the running stack's mongo is published on `127.0.0.1:27018`
  (`docker-compose.verify.yml`, `!override`)
- the dev override publishes the backend on `127.0.0.1:8001`
- host-process dev (`python main.py`) cannot bind :8000 while the showcase
  gateway holds it — use the Docker dev flow below, or stop that stack

## Development — host processes

```bash
# Backend (http://localhost:8000, docs at /docs) — requires port 8000 free
cd backend
python -m venv .venv && source .venv/Scripts/activate   # Git Bash on Windows
pip install -r requirements-dev.txt
set -a && source .env.development && set +a             # backend does NOT auto-load .env
python main.py

# Customer portal (http://localhost:5173) and admin portal (http://localhost:5174/admin/)
cd frontend-customer && npm ci && npm run dev
cd frontend-admin    && npm ci && npm run dev
```

MongoDB optional on host dev — unreachable/mongo-auth mismatch falls back to
the JSON mock store (`FORCE_MOCK_DB=true` forces it). Without SMTP, emails land
in `backend/simulated_emails.log` (dev only; in production the fallback is
disabled and undeliverable mail is dropped with an error log).

## Development — Docker

```bash
cp backend/.env.development backend/.env
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
# backend reachable directly on http://localhost:8001/api
```

## Production — Docker (localhost)

For the cloud production deployment (Render + Atlas) see `deploy/render.md`;
`backend/.env.production` holds those values and is **not** used by compose.

```bash
# backend/.env already holds the localhost compose values (kept separate
# from the Render-targeted backend/.env.production)
docker compose up --build -d                # add: -f docker-compose.local.yml
                                            # on this machine (port shifts)
docker compose ps                            # wait for all services healthy
```

| URL | Target |
|---|---|
| `http://localhost/` | customer portal |
| `http://localhost/admin/` | admin portal |
| `http://localhost/api/health` | backend via proxy |
| `127.0.0.1:27018` | MongoDB on this machine (`27017` when free) |

Compose sets `APP_ENV=production`; startup validation in
`backend/app/core/config.py` rejects weak/missing secrets. MongoDB runs with
auth and a single-node replica set (transactions need it); compose injects the
credentialed `MONGO_URI` from root `.env` `MONGO_ROOT_USER` /
`MONGO_ROOT_PASSWORD` (defaults are dev-only — set strong ones in root `.env`
for a real deployment, on first volume init).

Optional profiles: `--profile backup` (one-shot mongodump into the
`mongodb_backup` volume), `--profile monitoring` (cAdvisor + Prometheus on
loopback).

## Moving to a real domain

1. Set `server_name` in `nginx/nginx.production.conf` and use it as `nginx/nginx.conf`.
2. Update `backend/.env.production`: `CORS_ORIGINS`, `FRONTEND_CUSTOMER_URL`,
   `FRONTEND_ADMIN_URL`, `GOOGLE_REDIRECT_URI` to the `https://` domain URLs.
3. Pass the same values through the `environment:` substitutions in
   `docker-compose.yml` (root `.env`).
4. Terminate TLS (external LB/ingress, or the commented HTTPS block in
   `nginx/nginx.production.conf`); HSTS is already emitted.
5. Re-run `python deploy/validate_env.py backend/.env.production`.

## Verification checklist (post-deploy)

- `GET /api/health`, `/api/live`, `/api/ready` → 200; readiness reports
  `"database":"mongo"` (not the mock)
- `GET /` → customer SPA HTML; `GET /admin/` → admin SPA HTML
- `docker compose ps` → all services `healthy`
- Admin login works with `ADMIN_EMAIL` / `ADMIN_DEFAULT_PASSWORD`

## Notes

- No AI/LLM provider configuration exists or is required (audit: no provider
  SDKs, no AI env vars; the price estimator is a local pure-Python model).
- Redis is not used; README lists it only as a future scaling option.
- If a real deployment needs different Mongo credentials after the data volume
  was initialized, change the password via `mongosh` (`db.changePassword()`)
  or recreate the `mongodb_data` volume — `MONGO_INITDB_*` only applies on
  first init.
