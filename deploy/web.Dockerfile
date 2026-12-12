# Builds the web app and serves it, with the API behind the same address.
FROM node:22-alpine AS build
WORKDIR /src
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile --filter "@flowdocs/web..." \
  && VITE_API_URL= pnpm --filter @flowdocs/web build

FROM caddy:2
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/apps/web/dist /srv/web
