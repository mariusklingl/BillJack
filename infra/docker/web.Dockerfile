# syntax=docker/dockerfile:1
# Web server image: Caddy (automatic TLS) with the built single-page app baked in.
# Build from the repository root:
#   docker build -f infra/docker/web.Dockerfile -t billjack-web:local .

ARG NODE_VERSION=24.24.0
ARG CADDY_VERSION=2.11.9
# TODO(pin): append the @sha256 digests of node:24.24.0-bookworm-slim and caddy:2.11.9-alpine
# (docker buildx imagetools inspect <image>); they could not be resolved offline. Dependabot then
# keeps tag and digest up to date.

FROM node:${NODE_VERSION}-bookworm-slim AS build
ENV PNPM_HOME=/pnpm \
    CI=true
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/config/package.json packages/config/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/domain/package.json packages/domain/package.json
COPY packages/pdf/package.json packages/pdf/package.json
COPY e2e/package.json e2e/package.json
COPY website/package.json website/package.json
RUN --mount=type=cache,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts \
      --store-dir /pnpm/store --filter "@billjack/web..."
COPY apps/api apps/api
COPY apps/web apps/web
COPY packages packages
RUN pnpm --filter @billjack/web build \
 && find apps/web/dist -name '*.map' -type f -delete

FROM caddy:${CADDY_VERSION}-alpine AS runtime
# The stock binary carries the file capability cap_net_bind_service. With every capability
# dropped and no-new-privileges set, Linux refuses to start such a binary, so remove it; the
# compose file lets the unprivileged user bind ports 80/443 through a sysctl instead.
# Also: security updates of the system packages that are newer than the base image.
RUN apk upgrade --no-cache \
 && setcap -r /usr/bin/caddy
COPY --from=build /app/apps/web/dist /srv
COPY infra/caddy/ /etc/caddy/
# Caddy runs as an unprivileged user (see infra/compose.production.yml); /data (certificates)
# and /config are volumes.
EXPOSE 80 443 8080
CMD ["/etc/caddy/start.sh", "tls"]
