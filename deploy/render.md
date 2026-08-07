# Render production configuration

Repository: `github.com/rushmanthnalluri/Easy_Work`

| Component | Render type | URL |
|---|---|---|
| Backend | Web Service | `https://easy-work-api-ya9t.onrender.com` |
| Customer portal | Static Site | `https://frontend-customer-wry8.onrender.com` |
| Admin portal | Static Site | `https://easy-work-admin.onrender.com` |
| Database | MongoDB Atlas | `cluster0.pfgrs4t.mongodb.net` (MongoDB only — no Postgres/Neon anywhere) |

No AI provider configuration exists or is required.

**Secret handling:** this file is committed, so it never contains live
secrets. `JWT_SECRET`, `ADMIN_DEFAULT_PASSWORD` and `SMTP_PASSWORD` are set and
stored only in the gitignored `backend/.env.production` — copy them from there
into Render.

## 4. Backend Web Service — environment variables

Paste into **Render Dashboard → Web Service → Environment** (non-secret values
shown; the three secrets live only in the gitignored `backend/.env.production`):

```
APP_ENV=production
ENVIRONMENT=production
JWT_SECRET=<copy from backend/.env.production>
ADMIN_EMAIL=rushmanth21@gmail.com
ADMIN_DEFAULT_PASSWORD=<copy from backend/.env.production>
PASSWORD_HASH_ITERATIONS=310000
MONGO_URI=mongodb uri
MONGO_DB_NAME=course_project_platform
MONGO_MAX_POOL_SIZE=50
MONGO_MIN_POOL_SIZE=0
MONGO_SERVER_SELECTION_TIMEOUT_MS=10000
FORCE_MOCK_DB=false
CORS_ORIGINS=https://frontend-customer-wry8.onrender.com,https://easy-work-admin.onrender.com
FRONTEND_CUSTOMER_URL=https://frontend-customer-wry8.onrender.com
FRONTEND_ADMIN_URL=https://easy-work-admin.onrender.com
GOOGLE_CLIENT_ID=<copy from backend/.env.production>
GOOGLE_CLIENT_SECRET=<copy from backend/.env.production>
GOOGLE_REDIRECT_URI=https://easy-work-api-ya9t.onrender.com/api/auth/callback
TRUSTED_PROXIES=0.0.0.0/0
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=rushmanth21@gmail.com
SMTP_PASSWORD=<copy from backend/.env.production>
LOG_LEVEL=INFO
OTEL_SERVICE_NAME=readymade-projects-api
```

Service settings (dashboard, not env vars):

- **Root Directory:** `backend`
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `gunicorn -k uvicorn.workers.UvicornWorker app.main:app --bind 0.0.0.0:$PORT --workers 2 --timeout 30`
- **Health Check Path:** `/api/health`
- **Python:** 3.12 (matches CI and `backend/Dockerfile`)

`TRUSTED_PROXIES=0.0.0.0/0` is deliberate on Render: all traffic arrives via
Render's proxy and the app reads the *right-most* `X-Forwarded-For` entry
(`backend/app/main.py`), so client-forged entries are ignored while per-client
rate limiting keeps working. Narrow it if Render publishes stable proxy ranges.

## 5. Customer Static Site — environment variables

Build-time only (Vite inlines them):

```
VITE_API_BASE=https://easy-work-api-ya9t.onrender.com/api
VITE_WHATSAPP_NUMBER=<business WhatsApp number, digits only, e.g. 919876543210>
```

`VITE_WHATSAPP_NUMBER` powers the order click-to-chat link
(`frontend-customer/src/lib/whatsapp.js`). It is public configuration, not a
secret — it ends up in the built bundle either way — but keep the real number
in the Render env rather than committing it.

Service settings: Root Directory `frontend-customer`, Build Command
`npm ci && npm run build`, Publish Directory `dist`, plus the SPA rewrite
`/* → /index.html`.

## 6. Admin Static Site — environment variables

```
VITE_API_BASE=https://easy-work-api-ya9t.onrender.com/api
ADMIN_BASE_PATH=/
```

Service settings: Root Directory `frontend-admin`, Build Command
`npm ci && npm run build`, Publish Directory `dist`.

`ADMIN_BASE_PATH=/` makes the Vite build emit asset URLs at the domain root
(`/assets/...`) instead of the `/admin/` prefix used by the self-hosted nginx
deployment (`frontend-admin/vite.config.js`). The admin portal is then served
at `https://easy-work-admin.onrender.com/` directly, and
`FRONTEND_ADMIN_URL=https://easy-work-admin.onrender.com` (no `/admin` suffix).

Fallback: `npm run build` also runs `scripts/postbuild.js` (npm `postbuild`
hook), which mirrors `dist/index.html` and `dist/assets/` under `dist/admin/`.
If `ADMIN_BASE_PATH` is ever unset, the `/admin/`-prefixed URLs still resolve
as real files and the portal keeps working; the mirror is harmless extra
files when the env var is set.

**Required rewrite rules** — one rule, the standard Render SPA fallback:

1. Rewrite `/*` → `/index.html`  (**Rewrite** preferred; a **Redirect** also
   works because browsers preserve the `#token` fragment across the 301)

Render serves real files (`/assets/*.js`, `/assets/*.css`, the favicon) before
evaluating rules, so this single rule cannot break asset loading, and the OAuth
callback (`/auth-callback#token=...`) always boots the SPA, which parses the
token fragment from the URL on any path.

## 7. Google OAuth — Authorized redirect URIs

Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client ID:

- `https://easy-work-api-ya9t.onrender.com/api/auth/callback` — **production,
  must match `GOOGLE_REDIRECT_URI` exactly**
- `http://localhost:8000/api/auth/callback` — keep for local development

Credentials are **configured** — stored in `backend/.env.production`
(`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`); copy both into the Render backend
env. Both redirect URIs above were probe-verified against Google's authorization
endpoint: it serves the sign-in page for each (no `redirect_uri_mismatch`), so
the client is live and the URIs are registered.

## 8. Gmail SMTP configuration — CONFIGURED

The code uses `smtplib.SMTP(host, port)` + `starttls()`
(`backend/app/services/notifications.py`) → port **587 (STARTTLS)**:

| Setting | Value |
|---|---|
| Host | `smtp.gmail.com` |
| Port | `587` (STARTTLS) |
| Username / From | `rushmanth21@gmail.com` |
| Password | Gmail App Password — **set**, stored in `backend/.env.production` (`SMTP_PASSWORD`, gitignored) |

The app password is stored without spaces (Gmail displays it as
`xxxx xxxx xxxx xxxx`; SMTP authentication uses the 16 letters only). If it is
ever rotated, update `backend/.env.production` and the Render env together.
Without SMTP credentials, production drops outbound email — including
password-reset codes — with an error log (the plaintext file fallback is
disabled when `APP_ENV=production`).

## One-time manual steps (outside env vars)

1. **MongoDB Atlas → Network Access:** allow Render's outbound IPs (static
   outbound IPs need a paid Render instance; otherwise allow `0.0.0.0/0`).
   Without this the backend cannot reach Atlas and falls back to the mock store.
2. **Atlas → Database Access:** user `rushmanth21_db_user` already exists per
   the provided URI; ensure it has read/write on `course_project_platform`.
3. Seed admin logs in with `ADMIN_EMAIL` / `ADMIN_DEFAULT_PASSWORD` on first
   startup — change the password after first login.
4. `ADMIN_DEFAULT_PASSWORD` is applied only when the seed CREATES the admin
   account. Rotating it in the Render env afterwards does **not** change an
   existing admin's password — use the forgot-password flow, or update the
   password hash directly in Atlas. (`users.email` carries a unique index;
   the seed is create-only, so exactly one admin row per email exists.)
