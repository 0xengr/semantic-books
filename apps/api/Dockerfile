FROM oven/bun:1.4.5 AS deps

WORKDIR /app

COPY package.json bun.lock ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/schemas/package.json ./packages/schemas/package.json
COPY packages/embeddings/package.json ./packages/embeddings/package.json
COPY packages/engine/package.json ./packages/engine/package.json
COPY packages/ingestion/package.json ./packages/ingestion/package.json

RUN bun install --frozen-lockfile --production

FROM oven/bun:1.4.5 AS runtime

WORKDIR /app
ENV NODE_ENV=production

COPY --from=deps /app ./
COPY packages ./packages
COPY apps/api ./apps/api
COPY scripts/embed.ts scripts/docker-entrypoint.sh ./scripts/
COPY data/catalog ./data/catalog

RUN chmod +x scripts/docker-entrypoint.sh \
  && mkdir -p .data/lancedb \
  && chown -R bun:bun /app/.data /app/data/catalog

USER bun

EXPOSE 3001

HEALTHCHECK --interval=15s --timeout=5s --start-period=300s --retries=30 \
  CMD bun -e "fetch('http://127.0.0.1:3001/health').then((res) => process.exit(res.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["/app/scripts/docker-entrypoint.sh"]
