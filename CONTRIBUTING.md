# Contributing

Thanks for your interest in contributing. This document covers the dev setup,
branch/PR workflow, and the checks every pull request must pass.

> **License:** The open-source license for this project is **to be determined**
> by the project owner. Until a `LICENSE` file is added, contributions are
> accepted under the assumption that they will be covered by whatever license
> the owner ultimately chooses. If that matters to you, please ask before
> contributing.

## Dev Setup

Prerequisites: Python 3.12+, Node 20+. MongoDB is optional — the backend falls
back to a JSON-file store automatically (or force it with `FORCE_MOCK_DB=true`).

```bash
# Backend → http://localhost:8000/api/health (docs at /docs)
cd backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env
python main.py

# Customer portal → http://localhost:5173
cd frontend-customer
npm ci && npm run dev

# Admin portal → http://localhost:5174/admin/ (note the base path)
cd frontend-admin
npm ci && npm run dev
```

See `README.md` for the full architecture overview, environment variables,
and Docker deployment instructions.

## Branch & PR Workflow

1. Fork the repository (or branch off `main` if you have write access).
2. Create a short-lived feature branch, e.g. `fix/refresh-token-race` or
   `feat/order-export`.
3. Keep changes focused — one concern per PR. Avoid drive-by refactors and
   reformatting of unrelated code.
4. Commit with conventional-commit messages (see below).
5. Run the required checks locally (see below) before pushing.
6. Open a pull request against `main` and fill in the PR template. Link the
   issue it addresses, if any.
7. CI (`.github/workflows/ci.yml`) runs the backend test suite, frontend
   lint + build for both apps, and a full `docker compose build`. All jobs
   must be green before merge.
8. At least one approving review is expected; address feedback with follow-up
   commits on the same branch.

## Required Checks Before Opening a PR

Run all of these locally and make sure they pass:

```bash
# 1. Backend tests (16 tests)
cd backend
FORCE_MOCK_DB=true python -m pytest -q

# 2. Frontend lint + build (repeat in frontend-customer/ and frontend-admin/)
cd frontend-customer   # and frontend-admin
npm ci
npx oxlint
npm run build
```

If your change touches Docker or compose configuration, also validate:

```bash
cp backend/.env.example backend/.env   # if backend/.env does not exist
docker compose config -q
```

## Commit Messages

Use [Conventional Commits](https://www.conventionalcommits.org/):

- `feat: add order export endpoint`
- `fix: reject refresh token reuse across sessions`
- `docs: document rate-limit headers`
- `refactor: extract audit writer from services`
- `test: cover order state-machine edge cases`
- `chore: bump vite to 6.x`

Keep the subject line imperative, lowercase, and under ~72 characters. Use the
body for the "why" when it isn't obvious.

## Code Style

- **Python** — follow the existing style in `backend/app/` (type hints,
  pydantic schemas for request validation, repository layer for persistence).
  Keep line endings LF.
- **JavaScript/React** — the two frontends are linted with oxlint; match the
  surrounding component style. No new production dependencies without prior
  discussion in an issue.
- **Tests** — the backend suite lives in `backend/` (`pytest`). Add tests for
  behavior changes; the suite runs against the mock JSON store, so tests must
  not require a live MongoDB.

## Reporting Security Issues

Do **not** open public issues for vulnerabilities — see `SECURITY.md` for the
private reporting process.
