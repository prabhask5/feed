# syntax=docker/dockerfile:1.7
# Feed: one Next.js standalone server. Starts with no environment variables; state lives in
# /data.

# The JavaScript is the same for every architecture, so it is built once, on the machine
# doing the build; only the runtime stage is made per architecture.
FROM --platform=$BUILDPLATFORM node:26-bookworm-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NEXT_TELEMETRY_DISABLED=1 \
    TURBO_TELEMETRY_DISABLED=1 \
    CI=1
# Node's image has no corepack any more. pnpm itself runs as the version package.json names.
RUN npm install --global pnpm@12
WORKDIR /repo

# ── dependencies (cached until a manifest or the lockfile changes) ───────────
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/db/package.json packages/db/
COPY packages/ink/package.json packages/ink/
COPY packages/local/package.json packages/local/
COPY packages/press/package.json packages/press/
COPY packages/shared/package.json packages/shared/
COPY packages/ui-tokens/package.json packages/ui-tokens/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm exec turbo run build --filter=@feed/web

# ── runtime ──────────────────────────────────────────────────────────────────
FROM node:26-bookworm-slim AS full
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app

# /data holds the encrypted configuration and generated secrets. Mount a volume here.
RUN mkdir -p /data && chown node:node /data

COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public

USER node
VOLUME /data
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/web/server.js"]
