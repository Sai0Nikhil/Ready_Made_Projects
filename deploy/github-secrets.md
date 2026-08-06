# GitHub Secrets manifest

The CI workflow (`.github/workflows/ci.yml`) builds and tests with dummy values
only — it needs **no** real secrets. The secrets below are required the moment a
deploy/release workflow (or any environment protection rule) is added.

Set them with the [GitHub CLI](https://cli.github.com/) from the repo root —
each command pulls the value straight out of `backend/.env.production` so no
secret is ever pasted into a shell command line:

```bash
# ── Required for any deployment ──
grep '^JWT_SECRET='             backend/.env.production | cut -d= -f2- | gh secret set JWT_SECRET
grep '^ADMIN_DEFAULT_PASSWORD=' backend/.env.production | cut -d= -f2- | gh secret set ADMIN_DEFAULT_PASSWORD
grep '^ADMIN_EMAIL='            backend/.env.production | cut -d= -f2- | gh secret set ADMIN_EMAIL
grep '^MONGO_URI='              backend/.env.production | cut -d= -f2- | gh secret set MONGO_URI
grep '^MONGO_DB_NAME='          backend/.env.production | cut -d= -f2- | gh secret set MONGO_DB_NAME

# ── Optional integrations (currently disabled) ──
# grep '^SMTP_USER='            backend/.env.production | cut -d= -f2- | gh secret set SMTP_USER
# grep '^SMTP_PASSWORD='        backend/.env.production | cut -d= -f2- | gh secret set SMTP_PASSWORD
# gh secret set SMTP_HOST --body "smtp.gmail.com"
# gh secret set SMTP_PORT --body "587"
# gh secret set GOOGLE_CLIENT_ID --body "<from Google Cloud console>"
# gh secret set GOOGLE_CLIENT_SECRET --body "<from Google Cloud console>"

# ── Deploy-target secrets (only when a deploy workflow is added) ──
# gh secret set DEPLOY_SSH_KEY < ~/.ssh/id_ed25519        # private key for the target host
# gh secret set DEPLOY_HOST --body "<server IP or hostname>"
# gh secret set DEPLOY_USER --body "<ssh user>"
```

| Secret | Required | Source |
|---|---|---|
| `JWT_SECRET` | yes | `backend/.env.production` (generated, 64 chars) |
| `ADMIN_DEFAULT_PASSWORD` | yes | `backend/.env.production` (generated) |
| `ADMIN_EMAIL` | yes | `backend/.env.production` |
| `MONGO_URI` / `MONGO_DB_NAME` | yes | `backend/.env.production` |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` | no | empty = simulated email log |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | no | empty = OAuth disabled |
| `DEPLOY_SSH_KEY` / `DEPLOY_HOST` / `DEPLOY_USER` | no | only for an SSH-based deploy workflow |

No AI/LLM provider secrets exist — the audit confirmed no AI integration in
this codebase, so nothing of that kind belongs in the secret store.
