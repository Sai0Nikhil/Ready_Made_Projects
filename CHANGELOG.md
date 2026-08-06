# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] - 1.0.0

### Added

- JWT authentication with rotating refresh tokens, server-side session
  binding, and reuse detection that revokes the session on token theft.
- Role-based access control (customer / admin) across all protected endpoints.
- Order state machine for project requests: `requested → offered → approved →
  started → delivered`, with guarded admin/customer transitions including
  accept / reject / negotiate.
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

[Unreleased]: https://github.com/HEAD
