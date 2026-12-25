#!/bin/bash
# Runs on Render: prepares settings, updates the database, then keeps four programs running.
set -euo pipefail

# Render gives a postgres:// address; the application needs the psycopg driver name.
case "${FLOWDOCS_DATABASE_URL:?FLOWDOCS_DATABASE_URL is not set}" in
  postgres://*) FLOWDOCS_DATABASE_URL="postgresql+psycopg://${FLOWDOCS_DATABASE_URL#postgres://}" ;;
  postgresql://*) FLOWDOCS_DATABASE_URL="postgresql+psycopg://${FLOWDOCS_DATABASE_URL#postgresql://}" ;;
esac
export FLOWDOCS_DATABASE_URL

# Render's own address, unless a custom domain is set in FLOWDOCS_PUBLIC_WEB_URL.
FLOWDOCS_PUBLIC_WEB_URL="${FLOWDOCS_PUBLIC_WEB_URL:-${RENDER_EXTERNAL_URL:?RENDER_EXTERNAL_URL is not set}}"
export FLOWDOCS_PUBLIC_WEB_URL
export FLOWDOCS_PUBLIC_API_URL="${FLOWDOCS_PUBLIC_API_URL:-$FLOWDOCS_PUBLIC_WEB_URL}"
export FLOWDOCS_CORS_ORIGINS="${FLOWDOCS_CORS_ORIGINS:-[\"$FLOWDOCS_PUBLIC_WEB_URL\"]}"
export PORT="${PORT:-10000}"

mkdir -p "$FLOWDOCS_STORAGE_DIR"
chown flowdocs "$FLOWDOCS_STORAGE_DIR"
as_app() { setpriv --reuid=10001 --regid=10001 --clear-groups env HOME=/home/flowdocs "$@"; }

as_app alembic upgrade head

# The API listens only inside the container; Caddy is the one public door.
as_app uvicorn app.main:app --host 127.0.0.1 --port 8000 \
  --proxy-headers --forwarded-allow-ips 127.0.0.1 &
# One process for jobs and the schedule keeps memory low on a small plan.
as_app celery -A app.workers.celery_app worker --beat --pool=solo --loglevel=info \
  --schedule=/tmp/celerybeat-schedule &
as_app caddy run --config /etc/caddy/Caddyfile --adapter caddyfile &

trap 'kill $(jobs -p) 2>/dev/null || true' TERM INT
# If any one stops, stop all so that Render restarts the whole service.
wait -n
kill $(jobs -p) 2>/dev/null || true
exit 1
