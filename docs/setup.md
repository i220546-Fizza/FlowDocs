# Set up and run

## Requirements

- Python 3.12 or newer
- Node 22.13 or newer, with pnpm 10 (`corepack enable`)
- PostgreSQL 16 and Redis 7. On Windows, run Redis through WSL or Docker, and run the Celery
  worker inside WSL (Celery does not support native Windows).

## First run

```bash
cp .env.example .env

psql -U postgres -c "CREATE ROLE flowdocs LOGIN PASSWORD 'flowdocs'"
psql -U postgres -c "CREATE DATABASE flowdocs OWNER flowdocs"
psql -U postgres -c "CREATE DATABASE flowdocs_test OWNER flowdocs"

python -m venv backend/.venv
source backend/.venv/bin/activate        # Windows: backend\.venv\Scripts\activate
pip install -c backend/requirements.lock -e "backend[dev]"
pnpm install
(cd backend && alembic upgrade head)
```

The `flowdocs` password is for local development only.

## Run

| What | Command |
| --- | --- |
| API | `cd backend && uvicorn app.main:app --reload --host 0.0.0.0` |
| Worker | `cd backend && celery -A app.workers.celery_app worker --loglevel=info` |
| Web | `pnpm dev:web`, then open http://localhost:5173 |
| Mobile | `pnpm dev:mobile` |

API documentation is at http://localhost:8000/api/v1/docs.

## Phone testing

1. Create `apps/mobile/.env.local` with `EXPO_PUBLIC_API_URL=http://<your computer's IP>:8000`.
2. Connect the phone and computer to the same Wi-Fi.
3. Run `pnpm dev:mobile` and open the project in Expo Go, or in a development build if Expo Go
   does not support this SDK version on your phone.

`--host 0.0.0.0` exposes the development API to your local network. Use it only on a trusted one.

## Checks

```bash
pnpm generate     # after any API or design token change (backend venv must be active)
pnpm typecheck && pnpm test && pnpm build
cd backend && ruff check . && pytest
```
