# One container for Render: web app, API, worker and scheduler. Build from the repository root.
FROM node:22-alpine AS web
WORKDIR /src
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile --filter "@flowdocs/web..." \
  && VITE_API_URL= pnpm --filter @flowdocs/web build

FROM caddy:2 AS caddy

FROM python:3.13-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends tesseract-ocr \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY backend/ /srv/
RUN pip install --no-cache-dir -c requirements.lock -e . \
  && useradd --uid 10001 --create-home flowdocs
COPY --from=caddy /usr/bin/caddy /usr/local/bin/caddy
COPY --from=web /src/apps/web/dist /srv/web
COPY deploy/Caddyfile.render /etc/caddy/Caddyfile
COPY deploy/render-start.sh /usr/local/bin/render-start
RUN chmod +x /usr/local/bin/render-start
ENV PYTHONUNBUFFERED=1 FLOWDOCS_STORAGE_DIR=/data/files
# Starts as root only to give the application user the mounted disk; every program then runs as that user.
CMD ["/usr/local/bin/render-start"]
