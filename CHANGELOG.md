# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] - 1.0.0

### Added

- JWT authentication with rotating refresh tokens, server-side session
  binding, and reuse detection that revokes the session on token theft.
- Role-based access control (customer / admin) across all protected endpoints.
- Order state machine for project requests: `requested → started → delivered`,
  with `payment_status: unverified → verified` recorded by an admin-only manual
  action. Orders are placed from the customer portal and continue on WhatsApp
  (click-to-chat); there is no online payment gateway.
- Strict security headers and Content Security Policy on API responses and at
  the nginx proxy.
- Per-IP rate limiting in the application (30/min, 10/min on `/auth/*`) plus
  nginx limit zones in production.
- Persistent audit logging of security-relevant events (actor, action,
  outcome, IP, request/trace id).
- Prometheus metrics endpoint (`/api/metrics`) and structured JSON logging.
- Docker images and Docker Compose deployment for backend, both frontends,
  MongoDB, and the nginx reverse proxy, with healthchecks for every service.
- Project README with architecture, quickstart, API overview, and production
  checklist, plus a CI pipeline (backend tests, frontend lint + build,
  compose validation and image builds).
- Excel project-list uploads (`POST /projects/upload`, admin): bulk-import
  `.xlsx`/`.csv` project templates grouped by course, with automatic course
  creation for names that do not yet exist.
- Admin portal can delete a customer request (`DELETE /requests/{id}`) with an
  inline confirmation dialog.

### Changed

- Admin portal: the single "Float Project" form is replaced by "Upload Projects
  List (Excel)"; the template list is renamed to "Projects" and shows each
  project's course.
- Customer portal: project templates are now filtered by the selected course —
  pick a course, then choose a project from a dropdown populated from the Excel
  upload.

### Removed

- The in-app price offer / accept / reject / negotiate flow
  (`POST /requests/{id}/estimate`, `POST /requests/{id}/respond`) and the
  customer-facing UPI QR payment display (`qrcode.react`). Pricing and payment
  are negotiated manually on WhatsApp; payment verification is an admin-only
  manual action (`POST /requests/{id}/verify-payment`).

### Fixed

- Admin portal on Render: the Vite base path is now env-driven
  (`ADMIN_BASE_PATH`, default `/admin/` for the self-hosted nginx deployment),
  so the static site can serve the portal from its domain root with stock
  asset URLs. As a zero-config fallback the build also mirrors `index.html`
  and `assets/` under `dist/admin/` (npm `postbuild` hook), so
  `/admin/`-prefixed URLs resolve even when `ADMIN_BASE_PATH` is unset.
  Previously every `/admin/assets/*` request 404'd and the admin SPA never
  booted without manually configured rewrite rules.
- Backend boot now fails loudly when a unique MongoDB index cannot be created.
  A silently missing `users.email` unique index let raced gunicorn workers seed
  duplicate admin accounts, which later blocked the unique index from ever
  being built.

[Unreleased]: https://github.com/HEAD
