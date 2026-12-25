#!/bin/bash
# Builds the Render image and starts it the way Render does, with throwaway data. Run from the repository root.
set -euo pipefail
net=flowdocs-smoke
cleanup() { docker rm -f smoke-app smoke-db smoke-redis >/dev/null 2>&1 || true; docker network rm $net >/dev/null 2>&1 || true; docker volume rm smoke-files >/dev/null 2>&1 || true; }
trap 'code=$?; [ $code -eq 0 ] || docker logs --tail 150 smoke-app 2>&1; cleanup; exit $code' EXIT
cleanup
docker network create $net >/dev/null
password=$(openssl rand -hex 16)

docker build -f deploy/render.Dockerfile -t flowdocs-render .
docker run -d --name smoke-db --network $net --network-alias db -e POSTGRES_PASSWORD="$(openssl rand -hex 16)" postgres:16 >/dev/null
docker run -d --name smoke-redis --network $net --network-alias redis redis:7 >/dev/null
for _ in $(seq 30); do docker exec smoke-db pg_isready -U postgres >/dev/null 2>&1 && break; sleep 2; done
# An ordinary role that owns its database, as on Render.
docker exec smoke-db psql -v ON_ERROR_STOP=1 -U postgres \
  -c "CREATE ROLE flowdocs LOGIN PASSWORD '$password'" -c "CREATE DATABASE flowdocs OWNER flowdocs"

docker volume create smoke-files >/dev/null
docker run -d --name smoke-app --network $net -p 10000:10000 -v smoke-files:/data/files \
  -e PORT=10000 -e RENDER_EXTERNAL_URL=https://flowdocs.example.com \
  -e FLOWDOCS_ENVIRONMENT=production \
  -e "FLOWDOCS_DATABASE_URL=postgres://flowdocs:$password@db:5432/flowdocs" \
  -e FLOWDOCS_REDIS_URL=redis://redis:6379/0 \
  -e FLOWDOCS_SECRET_KEY="$(openssl rand -hex 32)" -e FLOWDOCS_ENCRYPTION_KEY="$(openssl rand -hex 32)" \
  -e FLOWDOCS_SMTP_HOST=smtp.invalid \
  flowdocs-render >/dev/null

for _ in $(seq 60); do
  curl -sf http://localhost:10000/api/v1/health/ready >/dev/null && break
  sleep 3
done
curl -sf http://localhost:10000/api/v1/health/ready
curl -sf http://localhost:10000/api/v1/health
home=$(curl -sf http://localhost:10000/)
grep -q 'id="root"' <<<"$home"
page=$(curl -sf http://localhost:10000/invoices)   # a page address opens the app
grep -q 'id="root"' <<<"$page"
docker top smoke-app -eo pid,user,args | grep -E 'uvicorn|celery|caddy'
# The programs run as the application user, not as root, and the disk is writable by the application user.
test "$(docker top smoke-app -eo pid,user,args | grep -E 'uvicorn|celery|caddy' | grep -Evc '^ *[0-9]+ +(flowdocs|10001) ')" = "0"
docker exec smoke-app setpriv --reuid=10001 --regid=10001 --clear-groups touch /data/files/probe
docker stats --no-stream --format 'memory used: {{.MemUsage}}' smoke-app
