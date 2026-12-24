# syntax=docker/dockerfile:1.7
# Feed: one Next.js standalone server. Starts with no environment variables; state lives in
# /data. Two targets: `full` (the default) and `lite`, which leaves out the embedding model.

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
COPY packages/paper/package.json packages/paper/
COPY packages/press/package.json packages/press/
COPY packages/shared/package.json packages/shared/
COPY packages/ui-tokens/package.json packages/ui-tokens/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm exec turbo run build --filter=@feed/web
# The embedding runtime (spec 14) is a native library. Next's tracing brings its binding for
# the machine doing the build; it is taken out of the server here, so that the lite image has
# none, and set aside for each architecture, laid out as it sits under /app, for the full one.
RUN set -eu; \
    traced=$(dirname "$(find apps/web/.next/standalone/node_modules/.pnpm -path '*/onnxruntime-node/package.json' | head -1)"); \
    rm -rf "$traced/bin"; \
    source=$(dirname "$(find node_modules/.pnpm -path '*/onnxruntime-node/package.json' | head -1)"); \
    under=${traced#apps/web/.next/standalone/}; \
    for pair in amd64:x64 arm64:arm64; do \
      mkdir -p "/runtime/${pair%%:*}/$under/bin/napi-v6/linux"; \
      cp -R "$source/bin/napi-v6/linux/${pair##*:}" "/runtime/${pair%%:*}/$under/bin/napi-v6/linux/"; \
    done

# ── the embedding model, fetched and checked against the sums in its manifest ─
# A stage of its own: building the lite image fetches nothing.
FROM base AS model
COPY scripts/fetch-model.ts scripts/
COPY apps/web/model/model.json apps/web/model/
RUN node scripts/fetch-model.ts /model

# ── runtime without the embedding model ──────────────────────────────────────
FROM node:26-bookworm-slim AS lite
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

# ── the full image ───────────────────────────────────────────────────────────
FROM lite AS full
ARG TARGETARCH
# The runtime's library for this architecture, and the model it runs (about 70 MB together).
COPY --from=build --chown=node:node /runtime/${TARGETARCH}/ ./
COPY --from=model --chown=node:node /model ./model
# Where that is, for the server. Not FEED_MODEL_DIR itself: a compose file that passes that
# one through empty would take the model away.
ENV FEED_IMAGE_MODEL_DIR=/app/model
