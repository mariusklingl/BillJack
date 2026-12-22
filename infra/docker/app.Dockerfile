# syntax=docker/dockerfile:1
# Application image: API, worker and database migrations (one image, three commands).
# Build from the repository root:
#   docker build -f infra/docker/app.Dockerfile -t billjack-app:local .
# The API runs TypeScript directly (Node type stripping), so workspace packages stay in place
# as symlinked sources; only production dependencies are installed.

ARG NODE_VERSION=24.23.0
# TODO(pin): append the @sha256 digest of node:24.23.0-bookworm-slim (docker buildx imagetools inspect node:24.23.0-bookworm-slim);
# it could not be resolved offline. Dependabot then keeps tag and digest up to date.

FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm \
    CI=true
RUN corepack enable
WORKDIR /app

# --- production dependencies (cached while the manifests do not change) -------------------
FROM base AS deps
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
    pnpm install --frozen-lockfile --prod --ignore-scripts \
      --store-dir /pnpm/store --filter "@billjack/api..."

# --- sources ----------------------------------------------------------------------------
FROM deps AS build
COPY apps/api apps/api
COPY packages/contracts packages/contracts
COPY packages/db packages/db
COPY packages/domain packages/domain
COPY packages/pdf packages/pdf
# Tests and local fixtures have no place in the runtime image.
RUN find apps/api packages -type f \( -name '*.test.ts' -o -name '*.test.tsx' \) \
      -not -path '*/node_modules/*' -delete

# --- runtime ----------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production \
    FILE_STORAGE_DIR=/var/lib/billjack/files \
    NODE_OPTIONS=--disable-warning=ExperimentalWarning
RUN groupadd --gid 10001 billjack \
 && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin billjack \
 && install -d -o 10001 -g 10001 -m 0750 /var/lib/billjack/files
COPY --from=build /app /app
COPY infra/docker/secrets.sh /opt/billjack/secrets.sh
COPY infra/docker/app-entrypoint.sh /opt/billjack/entrypoint.sh
USER 10001:10001
WORKDIR /app/apps/api
ENTRYPOINT ["/opt/billjack/entrypoint.sh"]
CMD ["node", "src/main.ts"]
