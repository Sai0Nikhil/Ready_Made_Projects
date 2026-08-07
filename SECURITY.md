# Security Policy

## Supported Versions

| Version | Supported |
|---|---|
| 1.0.x (main) | Yes |
| < 1.0 | No |

This project has a single actively maintained line. Security fixes are applied
to `main`; there are no long-term-support branches.

## Reporting a Vulnerability

**Do not open a public GitHub issue for security vulnerabilities.**

Report vulnerabilities privately by email to:

**reachsainikhil@gmail.com**

Please include:

- A description of the vulnerability and its potential impact.
- Steps to reproduce, or a proof of concept.
- The component affected (backend API, customer/admin frontend, nginx proxy,
  Docker deployment).
- Any suggested mitigation, if you have one.

We will acknowledge receipt within 72 hours and aim to provide an initial
assessment within 7 days. If the report is accepted, we will coordinate a fix
and disclosure timeline with you. If it is declined, we will explain why.

Please give us a reasonable opportunity to fix an issue before any public
disclosure.

## Security Model Notes

The measures below are implemented in this repository; they are not a
substitute for the operational hardening listed in the README's production
checklist.

- **Authentication** — Custom HS256 JWTs: 15-minute access tokens, 7-day
  refresh tokens. Refresh tokens rotate on every use and are bound to a
  server-side session; presenting a superseded refresh token is treated as
  token theft and revokes the whole session (reuse detection). Rotation is
  serialized so concurrent use of one refresh token has a single winner.
  Sessions are bound to the token subject (`sub`), access tokens must carry a
  valid `exp`, and a password reset revokes every session on the account.
  Logout is effective immediately. The legacy raw-session-id path only
  accepts sessions that never held a refresh token (pre-JWT era); a session
  id taken from inside a JWT is not a valid credential.
- **Password storage** — PBKDF2-SHA256 with 310,000 iterations
  (`PASSWORD_HASH_ITERATIONS`). Legacy hashes are upgraded transparently at
  login. Password-reset codes are stored hashed and are never logged.
- **Authorization** — Role-based access control (customer / admin) enforced
  server-side on every protected endpoint; customers can only access their
  own orders and notifications.
- **Rate limiting** — Per-IP, per-path limits in the application
  (30 req/min, 10 req/min on `/auth/*`), plus nginx limit zones in the
  production proxy. When running behind a proxy, `TRUSTED_PROXIES` controls
  which proxy IPs/CIDRs may supply the client address via `X-Forwarded-For`;
  unset, the header is never trusted (limits key on the direct peer).
- **Transport & headers** — Strict security headers and a Content Security
  Policy are set on API responses and at the nginx proxy. CORS is an explicit
  origin allowlist without credentials; wildcards are rejected in production.
  Tokens are kept in `sessionStorage` (no cookies), so there is no CSRF
  surface.
- **Auditability** — Security-relevant events (actor, action, outcome, IP,
  request/trace id) are persisted to the `audit_events` collection.
- **Mock database** — The JSON-file mock store (`backend/mock_db.json`,
  `FORCE_MOCK_DB=true`) is a development/test convenience only. It offers no
  access control or durability guarantees and must never be exposed in a
  production deployment.
- **TLS** — HTTPS is terminated outside this repository (in front of nginx).
  No certificates are shipped here; HSTS only becomes meaningful once TLS is
  in place. Do not expose the plain-HTTP stack directly to the internet.
- **Secrets** — No secrets are committed. `JWT_SECRET` (min 32 chars) and
  `ADMIN_DEFAULT_PASSWORD` are validated at startup when
  `APP_ENV=production`; supply all secrets via a secret manager. Outside
  production an unset `JWT_SECRET` falls back to an ephemeral per-process
  random secret (never a committed constant), so development tokens cannot
  be forged from source code and die on restart. The backend image defaults
  to `APP_ENV=production` so bare container runs fail closed. Password-reset
  emails are never written to the plaintext simulated-mailbox file in
  production.

## Scope Notes for Reporters

The following are considered known, accepted design decisions rather than
vulnerabilities:

- The seeded default admin credentials in development
  (`admin@platform.com` / `change-me-in-production`) — startup validation
  forces a change in production.
- In-app rate limiting and metrics being per-process (single replica); the
  README documents moving to Redis or nginx limits before scaling out.
- The in-repo nginx configuration listening on plain HTTP — TLS termination
  is an external deployment requirement by design.
