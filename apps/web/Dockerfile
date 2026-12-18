FROM oven/bun:1.4.5 AS bun-source

FROM node:22-bookworm-slim AS deps

COPY --from=bun-source /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app

COPY package.json bun.lock ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/schemas/package.json ./packages/schemas/package.json
COPY packages/embeddings/package.json ./packages/embeddings/package.json
COPY packages/engine/package.json ./packages/engine/package.json
COPY packages/ingestion/package.json ./packages/ingestion/package.json

RUN bun install --frozen-lockfile

FROM node:22-bookworm-slim AS builder

COPY --from=bun-source /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app

COPY --from=deps /app ./
COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
RUN bun run --filter @semantic-books/web build

FROM node:22-bookworm-slim AS runner

WORKDIR /app
ENV NODE_ENV=production \
  NEXT_TELEMETRY_DISABLED=1 \
  PORT=3000 \
  HOSTNAME=0.0.0.0

COPY --from=builder --chown=node:node /app/apps/web/public ./apps/web/public
COPY --from=builder --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=builder --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static

USER node

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then((res) => process.exit(res.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/web/server.js"]
